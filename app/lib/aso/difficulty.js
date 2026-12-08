const { getPlaySearch } = require('./scraper');

const ALGORITHM_ID = 'local_play_difficulty_v1';

function tokenize(text) {
  if (!text) return [];
  return String(text)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

function parseInstallEstimate(raw) {
  if (typeof raw.minInstalls === 'number' && raw.minInstalls > 0) return raw.minInstalls;
  if (typeof raw.installs === 'string') {
    const digits = raw.installs.replace(/[^\d]/g, '');
    if (digits) return parseInt(digits, 10) || 0;
  }
  return 0;
}

function computeAuthorityScore(item) {
  const ratings = typeof item.ratings === 'number' && item.ratings > 0 ? item.ratings : 0;
  const installs = parseInstallEstimate(item);
  const effectiveSignal = ratings > 0 ? ratings : Math.round(installs * 0.02);
  if (effectiveSignal <= 0) return null;
  // log10(1_000_000) = 6 -> ~100
  return Math.min(100, Math.round(Math.log10(effectiveSignal + 1) * 16.7));
}

function scoreDifficultyFromResults(keyword, results = []) {
  const normalized = String(keyword || '').trim().toLowerCase();
  if (!normalized) {
    return { status: 'unavailable', reason: 'emptyKeyword', algorithm: ALGORITHM_ID };
  }
  if (!Array.isArray(results) || results.length === 0) {
    return { status: 'unavailable', reason: 'insufficientResults', algorithm: ALGORITHM_ID };
  }

  const kwTokens = tokenize(normalized);
  const topResults = results.slice(0, 15);

  let authorityWeightSum = 0;
  let authorityWeightedTotal = 0;
  let ratedCount = 0;

  let saturationWeightSum = 0;
  let saturationWeightedTotal = 0;
  let exactTitleMatches = 0;

  const evidence = topResults.map((item, idx) => {
    const pos = item.position || idx + 1;
    const weight = 1 / Math.sqrt(pos);
    const title = String(item.title || '');
    const summary = String(item.summary || item.shortDescription || '');

    const titleLower = title.toLowerCase();
    const summaryLower = summary.toLowerCase();
    const titleTokens = new Set(tokenize(titleLower));
    const combinedTokens = new Set([...titleTokens, ...tokenize(summaryLower)]);

    const titleCov = kwTokens.length
      ? Math.round((kwTokens.filter(t => titleTokens.has(t)).length / kwTokens.length) * 100)
      : 0;
    const combinedCov = kwTokens.length
      ? Math.round((kwTokens.filter(t => combinedTokens.has(t)).length / kwTokens.length) * 100)
      : 0;

    const exactTitle = titleLower.includes(normalized);
    const exactSummary = summaryLower.includes(normalized);
    if (exactTitle) exactTitleMatches++;

    const metadataMatchScore = Math.min(
      100,
      Math.round(titleCov * 0.6 + combinedCov * 0.25 + (exactTitle ? 15 : 0) + (exactSummary ? 5 : 0))
    );

    saturationWeightSum += weight;
    saturationWeightedTotal += metadataMatchScore * weight;

    const authority = computeAuthorityScore(item);
    if (authority !== null) {
      ratedCount++;
      authorityWeightSum += weight;
      authorityWeightedTotal += authority * weight;
    }

    return {
      position: pos,
      appId: item.appId || '',
      title,
      score: item.score || 0,
      ratings: item.ratings || null,
      installs: item.installs || null,
      authorityScore: authority,
      metadataMatchScore,
      exactTitleMatch: exactTitle
    };
  });

  const metadataSaturationScore = saturationWeightSum > 0
    ? Math.round(saturationWeightedTotal / saturationWeightSum)
    : 0;

  const ratingAuthorityScore = authorityWeightSum > 0
    ? Math.round(authorityWeightedTotal / authorityWeightSum)
    : null;

  const score = ratingAuthorityScore !== null
    ? Math.min(100, Math.max(1, Math.round(ratingAuthorityScore * 0.65 + metadataSaturationScore * 0.35)))
    : Math.min(100, Math.max(1, metadataSaturationScore));

  let confidence = 'low';
  if (ratedCount >= 8) confidence = 'high';
  else if (ratedCount >= 4) confidence = 'medium';

  return {
    status: 'estimated',
    keyword: normalized,
    algorithm: ALGORITHM_ID,
    score,
    confidence,
    ratingAuthorityScore,
    metadataSaturationScore,
    consideredResultCount: topResults.length,
    ratedResultCount: ratedCount,
    exactTitleMatches,
    evidence
  };
}

async function estimateKeywordDifficulty({ keyword, country = 'us', lang = 'en', results = null, limit = 20 }) {
  const searchResults = results || await getPlaySearch(keyword, limit, country, lang);
  const res = scoreDifficultyFromResults(keyword, searchResults);
  return { ...res, country, lang };
}

module.exports = {
  estimateKeywordDifficulty,
  scoreDifficultyFromResults,
  ALGORITHM_ID
};
