const STOPWORDS = new Set([
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'been', 'being', 'but', 'by', 'can',
  'could', 'did', 'do', 'does', 'doing', 'done', 'down', 'during', 'each', 'etc',
  'for', 'from', 'get', 'gets', 'getting', 'got', 'had', 'has', 'have', 'having',
  'he', 'her', 'here', 'hers', 'herself', 'him', 'himself', 'his', 'how', 'if',
  'in', 'into', 'is', 'it', 'its', 'itself', 'just', 'like', 'make', 'makes',
  'may', 'me', 'more', 'most', 'must', 'my', 'myself', 'need', 'new', 'no', 'nor',
  'not', 'now', 'of', 'off', 'on', 'once', 'one', 'only', 'or', 'other', 'our',
  'ours', 'ourselves', 'out', 'over', 'own', 'same', 'see', 'she', 'should', 'so',
  'some', 'such', 'than', 'that', 'the', 'their', 'theirs', 'them', 'themselves',
  'then', 'there', 'these', 'they', 'this', 'those', 'through', 'to', 'too',
  'under', 'until', 'up', 'use', 'used', 'using', 'very', 'want', 'was', 'way',
  'we', 'well', 'were', 'what', 'when', 'where', 'which', 'while', 'who', 'whom',
  'why', 'will', 'with', 'without', 'would', 'you', 'your', 'yours', 'yourself',
  'app', 'apps', 'also', 'all', 'any', 'both', 'even', 'ever', 'every', 'first',
  'free', 'full', 'great', 'help', 'helps', 'high', 'just', 'keep', 'keeps',
  'know', 'let', 'made', 'many', 'much', 'next', 'now', 'often', 'part', 'plus',
  'read', 'real', 'right', 'run', 'says', 'set', 'show', 'since', 'start',
  'still', 'take', 'time', 'try', 'two', 'via', 'work', 'works', 'year', 'years',
  'https', 'http', 'www', 'com', 'org', 'net', 'html', 'br'
]);

const FIELD_WEIGHTS = {
  title: 3.0,
  shortDesc: 2.0,
  description: 1.0,
  releaseNotes: 0.5
};

function stripHtml(text) {
  return String(text || '').replace(/<[^>]+>/g, ' ');
}

function tokenize(text) {
  const cleaned = stripHtml(text)
    .toLowerCase()
    .replace(/['’]s\b/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  if (!cleaned) return [];
  return cleaned.split(/\s+/).filter(Boolean);
}

function isMeaningfulToken(tok) {
  if (!tok || tok.length < 3) return false;
  if (/^\d+$/.test(tok)) return false;
  return !STOPWORDS.has(tok);
}

/**
 * Extracts weighted unigrams, bigrams, and trigrams from listing fields.
 * Returns Map<phrase, { weight, count, fields: Set<string> }>.
 */
function extractListingPhrases(listing = {}, maxN = 3) {
  const fields = [
    { name: 'title', text: listing.title || '', weight: FIELD_WEIGHTS.title },
    { name: 'shortDesc', text: listing.short_desc || listing.summary || listing.subtitle || '', weight: FIELD_WEIGHTS.shortDesc },
    { name: 'description', text: listing.description || '', weight: FIELD_WEIGHTS.description },
    { name: 'releaseNotes', text: listing.releaseNotes || listing.recentChanges || listing.whats_new || '', weight: FIELD_WEIGHTS.releaseNotes }
  ];

  const phrases = new Map();

  const record = (phrase, weight, fieldName) => {
    const existing = phrases.get(phrase);
    if (existing) {
      existing.weight += weight;
      existing.count += 1;
      existing.fields.add(fieldName);
    } else {
      phrases.set(phrase, { weight, count: 1, fields: new Set([fieldName]) });
    }
  };

  for (const field of fields) {
    const tokens = tokenize(field.text);
    for (let i = 0; i < tokens.length; i++) {
      if (!isMeaningfulToken(tokens[i])) continue;
      record(tokens[i], field.weight, field.name);

      for (let n = 2; n <= maxN && i + n <= tokens.length; n++) {
        const slice = tokens.slice(i, i + n);
        // Require start and end tokens to be meaningful; allow inner stopwords only in trigrams.
        if (!isMeaningfulToken(slice[n - 1])) continue;
        if (n === 2 && !isMeaningfulToken(slice[1])) continue;
        if (n === 3 && STOPWORDS.has(slice[1]) && slice[1].length > 3) continue;
        const phrase = slice.join(' ');
        // Slight boost for multi-word ASO phrases
        const nBoost = n === 2 ? 1.15 : 1.25;
        record(phrase, field.weight * nBoost, field.name);
      }
    }
  }

  return phrases;
}

function getMetadataMetrics(listing = {}) {
  const title = String(listing.title || '').trim();
  const shortDesc = String(listing.short_desc || listing.summary || listing.subtitle || '').trim();
  const description = stripHtml(listing.description || '').trim();
  let screenshotsCount = 0;
  if (Array.isArray(listing.screenshots)) {
    screenshotsCount = listing.screenshots.length;
  } else if (typeof listing.screenshots_json === 'string') {
    try {
      const parsed = JSON.parse(listing.screenshots_json);
      if (Array.isArray(parsed)) screenshotsCount = parsed.length;
    } catch (_) {}
  }

  return {
    titleLength: title.length,
    shortDescLength: shortDesc.length,
    descriptionLength: description.length,
    screenshotsCount,
    rating: Number(listing.score || listing.rating || 0)
  };
}

/**
 * Pure deterministic ASO gap analyzer comparing own app metadata + tracked keywords
 * against selected competitor listings.
 */
function analyzeCompetitorGap({
  ownListing = {},
  trackedKeywords = [],
  competitors = [],
  limit = 60
} = {}) {
  const compList = Array.isArray(competitors) ? competitors.filter(Boolean) : [];
  if (compList.length === 0) {
    return {
      competitorCount: 0,
      benchmarks: { own: getMetadataMetrics(ownListing), competitorAvg: null },
      missing: [],
      underIndexed: [],
      covered: []
    };
  }

  const ownPhrases = extractListingPhrases(ownListing);
  const trackedSet = new Set(
    (Array.isArray(trackedKeywords) ? trackedKeywords : [])
      .map(k => (typeof k === 'string' ? k : k?.term || '').toLowerCase().trim())
      .filter(Boolean)
  );

  // Aggregate competitor phrases with cross-competitor consensus
  const aggregated = new Map();
  const metricsSum = { titleLength: 0, shortDescLength: 0, descriptionLength: 0, screenshotsCount: 0, rating: 0 };
  let ratingCount = 0;

  for (const comp of compList) {
    const compKey = comp.competitor_key || comp.appId || comp.bundleId || comp.title || 'competitor';
    const compLabel = comp.title || compKey;
    const phrases = extractListingPhrases(comp);
    const m = getMetadataMetrics(comp);

    metricsSum.titleLength += m.titleLength;
    metricsSum.shortDescLength += m.shortDescLength;
    metricsSum.descriptionLength += m.descriptionLength;
    metricsSum.screenshotsCount += m.screenshotsCount;
    if (m.rating > 0) {
      metricsSum.rating += m.rating;
      ratingCount++;
    }

    for (const [term, info] of phrases.entries()) {
      let entry = aggregated.get(term);
      if (!entry) {
        entry = {
          term,
          totalWeight: 0,
          totalCount: 0,
          competitorKeys: new Set(),
          competitorNames: new Set(),
          fields: new Set(),
          inHighWeightField: false
        };
        aggregated.set(term, entry);
      }
      // Cap per-competitor description frequency so one spammy app cannot dominate
      entry.totalWeight += Math.min(info.weight, 12);
      entry.totalCount += info.count;
      entry.competitorKeys.add(compKey);
      entry.competitorNames.add(compLabel);
      for (const f of info.fields) {
        entry.fields.add(f);
        if (f === 'title' || f === 'shortDesc') entry.inHighWeightField = true;
      }
    }
  }

  const missing = [];
  const underIndexed = [];
  const covered = [];

  for (const entry of aggregated.values()) {
    const compFreq = entry.competitorKeys.size;
    // Skip single-occurrence noise when multiple competitors exist and term is not in title/shortDesc
    if (compList.length >= 2 && compFreq === 1 && !entry.inHighWeightField && entry.totalCount < 2) {
      continue;
    }

    const consensusRatio = compFreq / compList.length;
    // Consensus heavily boosts score so shared competitor terms float to the top
    const score = Math.round(entry.totalWeight * (1 + consensusRatio * 1.5));

    const ownInfo = ownPhrases.get(entry.term);
    const isTracked = trackedSet.has(entry.term);
    const ownFields = ownInfo ? Array.from(ownInfo.fields) : [];
    const ownInHighField = Boolean(ownInfo && (ownInfo.fields.has('title') || ownInfo.fields.has('shortDesc')));

    const item = {
      term: entry.term,
      score,
      wordCount: entry.term.split(' ').length,
      competitorCount: compFreq,
      totalCompetitors: compList.length,
      competitors: Array.from(entry.competitorNames),
      competitorFields: Array.from(entry.fields),
      ownFields,
      isTracked
    };

    if (!ownInfo && !isTracked) {
      missing.push(item);
    } else if (entry.inHighWeightField && !ownInHighField) {
      underIndexed.push(item);
    } else {
      covered.push(item);
    }
  }

  const sortByScore = (a, b) => (b.competitorCount - a.competitorCount) || (b.score - a.score) || a.term.localeCompare(b.term);

  const n = compList.length;
  const competitorAvg = {
    titleLength: Math.round(metricsSum.titleLength / n),
    shortDescLength: Math.round(metricsSum.shortDescLength / n),
    descriptionLength: Math.round(metricsSum.descriptionLength / n),
    screenshotsCount: Number((metricsSum.screenshotsCount / n).toFixed(1)),
    rating: ratingCount > 0 ? Number((metricsSum.rating / ratingCount).toFixed(2)) : 0
  };

  return {
    competitorCount: n,
    benchmarks: {
      own: getMetadataMetrics(ownListing),
      competitorAvg
    },
    missing: missing.sort(sortByScore).slice(0, limit),
    underIndexed: underIndexed.sort(sortByScore).slice(0, Math.min(limit, 30)),
    covered: covered.sort(sortByScore).slice(0, Math.min(limit, 30))
  };
}

module.exports = {
  STOPWORDS,
  extractListingPhrases,
  getMetadataMetrics,
  analyzeCompetitorGap
};
