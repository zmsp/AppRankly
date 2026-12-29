const crypto = require('crypto');
const { db } = require('../db');
const { getPlayListing, getAppleLookup } = require('./scraper');
const { STOPWORDS, tokenize } = require('./competitorGap');

const TRACKED_FIELDS = [
  { key: 'title', listingKey: 'title' },
  { key: 'short_desc', listingKey: 'summary' },
  { key: 'price', listingKey: 'priceText' },
  { key: 'version', listingKey: 'version' },
  { key: 'icon_url', listingKey: 'iconUrl' },
  { key: 'screenshots_hash', listingKey: 'screenshotsHash' }
];

function hashScreenshots(screenshots) {
  if (!Array.isArray(screenshots) || screenshots.length === 0) return '';
  return crypto.createHash('sha256').update(JSON.stringify(screenshots)).digest('hex').slice(0, 16);
}

function extractTermSet(text) {
  return new Set(tokenize(text).filter(t => t.length >= 3 && !STOPWORDS.has(t)));
}

/**
 * Extracts added and removed meaningful terms between old and new title/subtitle text.
 */
function extractKeywordDiff(oldValue, newValue) {
  const before = extractTermSet(oldValue);
  const after = extractTermSet(newValue);
  const added = [...after].filter(t => !before.has(t));
  const removed = [...before].filter(t => !after.has(t));
  return { added, removed };
}

/**
 * Summarizes release cadence and pricing changes per competitor from changelog rows.
 */
function summarizeCompetitorCadence(events = []) {
  const byComp = new Map();
  for (const ev of Array.isArray(events) ? events : []) {
    const key = ev.competitor_key || ev.competitorKey;
    if (!key) continue;
    if (!byComp.has(key)) byComp.set(key, { versions: [], prices: [] });
    const entry = byComp.get(key);
    const ts = ev.detected_at ? Date.parse(ev.detected_at) : NaN;
    if (ev.field === 'version') {
      entry.versions.push({ value: ev.new_value ?? ev.newValue ?? '', at: ev.detected_at || null, ts });
    } else if (ev.field === 'price') {
      entry.prices.push({
        from: ev.old_value ?? ev.oldValue ?? '',
        to: ev.new_value ?? ev.newValue ?? '',
        at: ev.detected_at || null,
        ts
      });
    }
  }

  const out = {};
  for (const [key, { versions, prices }] of byComp.entries()) {
    versions.sort((a, b) => (b.ts || 0) - (a.ts || 0));
    prices.sort((a, b) => (b.ts || 0) - (a.ts || 0));

    let avgDaysBetweenReleases = null;
    const validTs = versions.map(v => v.ts).filter(t => Number.isFinite(t));
    if (validTs.length >= 2) {
      let gapSum = 0;
      for (let i = 0; i < validTs.length - 1; i++) {
        gapSum += Math.abs(validTs[i] - validTs[i + 1]) / 86400000;
      }
      avgDaysBetweenReleases = Number((gapSum / (validTs.length - 1)).toFixed(1));
    }

    const latestVersion = versions[0] || null;
    const latestPrice = prices[0] || null;
    out[key] = {
      versionUpdates: versions.length,
      avgDaysBetweenReleases,
      lastVersion: latestVersion?.value || null,
      lastVersionAt: latestVersion?.at || null,
      priceChanges: prices.length,
      lastPrice: latestPrice?.to || null,
      lastPriceChange: latestPrice ? { from: latestPrice.from, to: latestPrice.to, at: latestPrice.at } : null
    };
  }
  return out;
}

function diffCompetitorSnapshots(prevRow, nextListing) {
  const nextNormalized = {
    title: nextListing.title || '',
    summary: nextListing.summary || nextListing.short_desc || '',
    priceText: nextListing.priceText || '',
    version: nextListing.version || '',
    iconUrl: nextListing.iconUrl || nextListing.icon || '',
    screenshotsHash: hashScreenshots(nextListing.screenshots)
  };

  const changes = [];
  for (const f of TRACKED_FIELDS) {
    const oldVal = prevRow[f.key] ?? '';
    const newVal = nextNormalized[f.listingKey] ?? '';
    // Only log a change if we had a prior baseline for that field (or non-empty transition after initial scrape)
    if (prevRow.fetched_at && oldVal !== newVal && (oldVal !== '' || newVal !== '')) {
      const change = { field: f.key, oldValue: String(oldVal), newValue: String(newVal) };
      if (f.key === 'title' || f.key === 'short_desc') {
        change.keywordDiff = extractKeywordDiff(oldVal, newVal);
      }
      changes.push(change);
    }
  }
  return { changes, nextNormalized };
}

async function checkCompetitorChangelogs({ packageName = null, fetchFn = null } = {}) {
  if (!db) return { checked: 0, changesLogged: 0, events: [] };

  let sql = `SELECT * FROM aso_competitor WHERE store IN ('play', 'apple')`;
  const params = [];
  if (packageName) {
    sql += ' AND package_name = ?';
    params.push(packageName);
  }
  const competitors = db.prepare(sql).all(...params);

  const insertChangeStmt = db.prepare(`
    INSERT INTO aso_competitor_changelog (package_name, competitor_key, store, field, old_value, new_value)
    VALUES (?, ?, ?, ?, ?, ?)
  `);

  const updateCompStmt = db.prepare(`
    UPDATE aso_competitor
    SET title = ?, short_desc = ?, description = ?, rating = ?, installs_text = ?,
        icon_url = ?, price = ?, version = ?, screenshots_hash = ?, fetched_at = ?
    WHERE package_name = ? AND platform = ? AND store = ? AND competitor_key = ?
  `);

  const events = [];
  let checked = 0;

  for (const comp of competitors) {
    try {
      const store = comp.store || 'play';
      const listing = fetchFn
        ? await fetchFn(comp.competitor_key, store)
        : (store === 'apple'
          ? await getAppleLookup(comp.competitor_key, { force: true })
          : await getPlayListing(comp.competitor_key, { force: true }));
      if (!listing || !listing.title) continue;
      checked++;

      const { changes, nextNormalized } = diffCompetitorSnapshots(comp, listing);
      for (const ch of changes) {
        insertChangeStmt.run(
          comp.package_name,
          comp.competitor_key,
          store,
          ch.field,
          ch.oldValue,
          ch.newValue
        );
        events.push({
          packageName: comp.package_name,
          competitorKey: comp.competitor_key,
          competitorTitle: nextNormalized.title || comp.title || comp.competitor_key,
          store,
          field: ch.field,
          oldValue: ch.oldValue,
          newValue: ch.newValue
        });
      }

      updateCompStmt.run(
        nextNormalized.title,
        nextNormalized.summary,
        listing.description || comp.description || '',
        listing.score ?? comp.rating ?? 0,
        listing.installs || comp.installs_text || '',
        nextNormalized.iconUrl,
        nextNormalized.priceText,
        nextNormalized.version,
        nextNormalized.screenshotsHash,
        new Date().toISOString(),
        comp.package_name,
        comp.platform,
        comp.store,
        comp.competitor_key
      );
    } catch (err) {
      console.warn(`[CompetitorChangelog] Failed for ${comp.competitor_key}:`, err.message);
    }
  }

  return { checked, changesLogged: events.length, events };
}

function getCompetitorChangelog({ packageName, competitorKey = null, limit = 100 } = {}) {
  if (!db || !packageName) return [];
  let sql = `
    SELECT id, package_name, competitor_key, store, field, old_value, new_value, detected_at
    FROM aso_competitor_changelog
    WHERE package_name = ?
  `;
  const params = [packageName];
  if (competitorKey) {
    sql += ' AND competitor_key = ?';
    params.push(competitorKey);
  }
  sql += ' ORDER BY detected_at DESC, id DESC LIMIT ?';
  params.push(Number(limit) || 100);
  const rows = db.prepare(sql).all(...params);
  return rows.map(row => {
    if (row.field === 'title' || row.field === 'short_desc') {
      return { ...row, keywordDiff: extractKeywordDiff(row.old_value, row.new_value) };
    }
    return row;
  });
}

module.exports = {
  checkCompetitorChangelogs,
  getCompetitorChangelog,
  diffCompetitorSnapshots,
  extractKeywordDiff,
  summarizeCompetitorCadence,
  hashScreenshots
};
