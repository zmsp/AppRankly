const { db } = require('../db');
const { getPlaySuggest, getPlayListing } = require('./scraper');

const STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'your', 'you', 'that', 'this', 'from', 'are', 'was',
  'have', 'has', 'not', 'but', 'all', 'can', 'our', 'more', 'app', 'apps', 'free',
  'new', 'best', 'use', 'using', 'into', 'will', 'out', 'one', 'get', 'make'
]);

function extractNgrams(text, maxN = 3) {
  if (!text) return [];
  const words = String(text)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .split(/\s+/)
    .filter(w => w.length >= 3 && !/^\d+$/.test(w));

  const grams = [];
  for (let i = 0; i < words.length; i++) {
    if (!STOPWORDS.has(words[i])) {
      grams.push(words[i]);
    }
    for (let n = 2; n <= maxN && i + n <= words.length; n++) {
      const slice = words.slice(i, i + n);
      if (STOPWORDS.has(slice[0]) || STOPWORDS.has(slice[slice.length - 1])) continue;
      grams.push(slice.join(' '));
    }
  }
  return grams;
}

function addCandidate(map, term, weight, source) {
  const normalized = term.trim().toLowerCase();
  if (!normalized || normalized.length < 3) return;
  if (!map.has(normalized)) {
    map.set(normalized, { term: normalized, score: 0, sources: new Set() });
  }
  const entry = map.get(normalized);
  entry.score += weight;
  entry.sources.add(source);
}

async function getLocalKeywordSuggestions({ packageName, country = 'us', lang = 'en', limit = 40, includeAutocomplete = true } = {}) {
  if (!packageName) return [];

  const trackedSet = new Set();
  const candidates = new Map();

  if (db) {
    const trackedRows = db.prepare(
      'SELECT normalized FROM aso_keyword WHERE package_name = ?'
    ).all(packageName);
    for (const r of trackedRows) trackedSet.add(String(r.normalized).toLowerCase());

    const snapshot = db.prepare(`
      SELECT title, short_desc, description FROM aso_listing_snapshot
      WHERE package_name = ? ORDER BY fetched_at DESC LIMIT 1
    `).get(packageName);

    if (snapshot) {
      extractNgrams(snapshot.title, 3).forEach(t => addCandidate(candidates, t, 5, 'app_title'));
      extractNgrams(snapshot.short_desc, 3).forEach(t => addCandidate(candidates, t, 4, 'app_short_desc'));
      extractNgrams(snapshot.description, 2).forEach(t => addCandidate(candidates, t, 1, 'app_description'));
    }

    const competitors = db.prepare(`
      SELECT title, short_desc FROM aso_competitor
      WHERE package_name = ? LIMIT 15
    `).all(packageName);

    for (const comp of competitors) {
      extractNgrams(comp.title, 3).forEach(t => addCandidate(candidates, t, 3, 'competitor_title'));
      extractNgrams(comp.short_desc, 2).forEach(t => addCandidate(candidates, t, 2, 'competitor_short_desc'));
    }
  }

  // Fallback: fetch live Play listing if no snapshot exists yet
  if (candidates.size === 0) {
    const listing = await getPlayListing(packageName);
    if (listing) {
      extractNgrams(listing.title, 3).forEach(t => addCandidate(candidates, t, 5, 'app_title'));
      extractNgrams(listing.summary, 3).forEach(t => addCandidate(candidates, t, 4, 'app_short_desc'));
      extractNgrams(listing.description, 2).forEach(t => addCandidate(candidates, t, 1, 'app_description'));
    }
  }

  // Enrich top 3 single-word seeds via Play Store autocomplete
  if (includeAutocomplete && candidates.size > 0) {
    const seeds = Array.from(candidates.values())
      .filter(c => !c.term.includes(' '))
      .sort((a, b) => b.score - a.score)
      .slice(0, 3)
      .map(c => c.term);

    for (const seed of seeds) {
      const suggestions = await getPlaySuggest(seed, country, lang);
      for (const s of suggestions) {
        addCandidate(candidates, s, 4, 'play_autocomplete');
      }
    }
  }

  return Array.from(candidates.values())
    .filter(c => !trackedSet.has(c.term))
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(c => ({
      term: c.term,
      score: c.score,
      sources: Array.from(c.sources)
    }));
}

module.exports = {
  getLocalKeywordSuggestions,
  extractNgrams
};
