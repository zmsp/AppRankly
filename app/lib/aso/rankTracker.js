const { db } = require('../db');
const { getPlaySearch, getAppleSearch } = require('./scraper');
const { broadcastAlert } = require('../notifier');

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

function computeRankSwing(prevRank, newRank, swingThreshold = 5) {
  if (prevRank !== null && newRank !== null) {
    const delta = prevRank - newRank; // + means climbed up
    if (Math.abs(delta) >= swingThreshold) {
      return { triggered: true, delta, direction: delta > 0 ? 'up' : 'down' };
    }
    return { triggered: false, delta, direction: 'flat' };
  }
  if (prevRank === null && newRank !== null && newRank <= 20) {
    return { triggered: true, delta: 100 - newRank, direction: 'entered' };
  }
  if (prevRank !== null && prevRank <= 20 && newRank === null) {
    return { triggered: true, delta: -(100 - prevRank), direction: 'dropped_out' };
  }
  return { triggered: false, delta: 0, direction: 'flat' };
}

async function runScheduledRankCheck({
  countries = ['us'],
  topN = 50,
  swingThreshold = 5,
  baseConfig = {},
  searchFn = null,
  delayMs = 200
} = {}) {
  if (!db) return { checked: 0, alerts: [] };

  const effectiveSwingThreshold = Math.max(1, Number(baseConfig?.notifications?.minRankSwing ?? swingThreshold) || swingThreshold);

  const keywords = db.prepare(`
    SELECT id, package_name, platform, term
    FROM aso_keyword
    WHERE tracked = 1
  `).all();

  const prevRankStmt = db.prepare(`
    SELECT rank FROM aso_rank_history
    WHERE keyword_id = ? AND store = ? AND country = ?
    ORDER BY checked_at DESC LIMIT 1
  `);

  const insertRankStmt = db.prepare(`
    INSERT INTO aso_rank_history (package_name, platform, keyword_id, store, country, rank, top_n, checked_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insertAlertStmt = db.prepare(`
    INSERT INTO aso_rank_alert (package_name, platform, keyword_id, term, country, prev_rank, new_rank, delta)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const alerts = [];
  let checked = 0;

  for (const kw of keywords) {
    const p = String(kw.platform || 'google').toLowerCase();
    const isApple = p === 'apple' || p === 'ios';
    const store = isApple ? 'apple' : 'play';
    const activeSearch = searchFn || (isApple
      ? (term, limit, country) => getAppleSearch(term, country, limit)
      : (term, limit, country) => getPlaySearch(term, limit, country));

    for (const rawCountry of countries) {
      const country = String(rawCountry || 'us').toLowerCase();
      try {
        const prevRow = prevRankStmt.get(kw.id, store, country);
        const prevRank = prevRow ? prevRow.rank : null;

        const results = await activeSearch(kw.term, topN, country);
        const idx = Array.isArray(results)
          ? results.findIndex(r => r && (r.appId === kw.package_name || r.bundleId === kw.package_name || String(r.trackId) === String(kw.package_name)))
          : -1;
        const newRank = idx >= 0 ? idx + 1 : null;

        const nowIso = new Date().toISOString();
        insertRankStmt.run(kw.package_name, kw.platform || 'google', kw.id, store, country, newRank, topN, nowIso);
        checked++;

        const swing = computeRankSwing(prevRank, newRank, effectiveSwingThreshold);
        if (swing.triggered) {
          insertAlertStmt.run(
            kw.package_name,
            kw.platform || 'google',
            kw.id,
            kw.term,
            country,
            prevRank,
            newRank,
            swing.delta
          );

          const alertObj = {
            packageName: kw.package_name,
            keywordId: kw.id,
            term: kw.term,
            country,
            prevRank,
            newRank,
            delta: swing.delta,
            direction: swing.direction
          };
          alerts.push(alertObj);

          const arrow = swing.delta > 0 ? '▲' : '▼';
          const prevLabel = prevRank === null ? 'Unranked' : `#${prevRank}`;
          const newLabel = newRank === null ? 'Unranked' : `#${newRank}`;
          await broadcastAlert({
            title: `${arrow} Rank Swing (${kw.country || country.toUpperCase()}): "${kw.term}"`,
            message: `${kw.package_name}: ${prevLabel} -> ${newLabel} (${swing.delta > 0 ? '+' : ''}${swing.delta})`,
            topic: baseConfig.ntfyTopic || process.env.NTFY_TOPIC,
            webhookUrl: baseConfig.webhookUrl || process.env.WEBHOOK_URL,
            slackWebhookUrl: baseConfig.slackWebhookUrl || process.env.SLACK_WEBHOOK_URL,
            telegram: baseConfig.telegram,
            baseConfig,
            eventType: 'rankSwings'
          }).catch(() => {});
        }
      } catch (err) {
        console.warn(`[RankTracker] Check failed for "${kw.term}" (${country}):`, err.message);
      }
      if (delayMs > 0) await sleep(delayMs);
    }
  }

  return { checked, alerts };
}

function getRankHistory({ packageName, country = null, keywordId = null, days = 30 } = {}) {
  if (!db || !packageName) return { series: [], alerts: [] };

  const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
  let sql = `
    SELECT h.keyword_id, k.term, h.country, h.rank, h.top_n, h.checked_at
    FROM aso_rank_history h
    JOIN aso_keyword k ON k.id = h.keyword_id
    WHERE h.package_name = ? AND h.checked_at >= ?
  `;
  const params = [packageName, cutoff];

  if (country) {
    sql += ' AND h.country = ?';
    params.push(country.toLowerCase());
  }
  if (keywordId) {
    sql += ' AND h.keyword_id = ?';
    params.push(Number(keywordId));
  }
  sql += ' ORDER BY h.checked_at ASC';

  const rows = db.prepare(sql).all(...params);
  const byKey = new Map();
  for (const r of rows) {
    const key = `${r.keyword_id}:${r.country}`;
    if (!byKey.has(key)) {
      byKey.set(key, { keywordId: r.keyword_id, term: r.term, country: r.country, points: [] });
    }
    byKey.get(key).points.push({ rank: r.rank, topN: r.top_n, checkedAt: r.checked_at });
  }

  let alertSql = `
    SELECT * FROM aso_rank_alert
    WHERE package_name = ?
  `;
  const alertParams = [packageName];
  if (country) {
    alertSql += ' AND country = ?';
    alertParams.push(country.toLowerCase());
  }
  alertSql += ' ORDER BY alerted_at DESC LIMIT 50';

  const alerts = db.prepare(alertSql).all(...alertParams);
  return { series: Array.from(byKey.values()), alerts };
}

module.exports = {
  runScheduledRankCheck,
  getRankHistory,
  computeRankSwing
};
