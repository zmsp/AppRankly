const crypto = require('crypto');
const { db } = require('../db');
const { getPlayListing, getAppleLookup } = require('./scraper');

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
      changes.push({ field: f.key, oldValue: String(oldVal), newValue: String(newVal) });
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
  return db.prepare(sql).all(...params);
}

module.exports = {
  checkCompetitorChangelogs,
  getCompetitorChangelog,
  diffCompetitorSnapshots,
  hashScreenshots
};
