const { db } = require('../db');
const { generateJSON } = require('../ai');
const { lintMetadata } = require('./metadataLinter');

const PLAY_STOREFRONTS = [
  { country: 'br', locale: 'pt-BR', language: 'Portuguese (Brazil)' },
  { country: 'mx', locale: 'es-419', language: 'Spanish (Latin America)' },
  { country: 'de', locale: 'de-DE', language: 'German' },
  { country: 'fr', locale: 'fr-FR', language: 'French' },
  { country: 'jp', locale: 'ja-JP', language: 'Japanese' },
  { country: 'kr', locale: 'ko-KR', language: 'Korean' },
  { country: 'es', locale: 'es-ES', language: 'Spanish (Spain)' },
  { country: 'it', locale: 'it-IT', language: 'Italian' },
  { country: 'in', locale: 'hi-IN', language: 'Hindi' },
  { country: 'id', locale: 'id', language: 'Indonesian' },
  { country: 'tr', locale: 'tr-TR', language: 'Turkish' },
  { country: 'pl', locale: 'pl-PL', language: 'Polish' },
  { country: 'nl', locale: 'nl-NL', language: 'Dutch' },
  { country: 'th', locale: 'th', language: 'Thai' },
  { country: 'vi', locale: 'vi', language: 'Vietnamese' },
  { country: 'sa', locale: 'ar', language: 'Arabic' }
];

function getLocalizationMatrix({ packageName, days = 90 } = {}) {
  if (!packageName) return [];

  const installsByCountry = new Map();
  const localizedByLocale = new Map();
  const keywordGapsByCountry = new Map();

  if (db) {
    const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString().split('T')[0];

    const appRow = db.prepare(`
      SELECT id FROM app WHERE package_name = ? AND platform = 'google'
    `).get(packageName);

    if (appRow) {
      const dimRows = db.prepare(`
        SELECT LOWER(dim_value) AS country,
               SUM(CASE WHEN user_installs > 0 THEN user_installs ELSE install_events END) AS installs
        FROM fact_daily_dim
        WHERE app_id = ? AND dimension = 'country' AND date >= ? AND dim_value != ''
        GROUP BY LOWER(dim_value)
      `).all(appRow.id, cutoff);

      for (const r of dimRows) {
        installsByCountry.set(r.country, Number(r.installs) || 0);
      }
    }

    const locRows = db.prepare(`
      SELECT locale, is_localized, updated_at FROM aso_localization_status
      WHERE package_name = ? AND platform = 'google'
    `).all(packageName);
    for (const r of locRows) {
      localizedByLocale.set(r.locale, { isLocalized: Boolean(r.is_localized), updatedAt: r.updated_at });
    }

    const trackedCountRow = db.prepare(`
      SELECT COUNT(*) AS cnt FROM aso_keyword WHERE package_name = ? AND tracked = 1
    `).get(packageName);
    const totalTracked = trackedCountRow ? Number(trackedCountRow.cnt) || 0 : 0;

    if (totalTracked > 0) {
      const rankedRows = db.prepare(`
        SELECT LOWER(h.country) AS country, COUNT(DISTINCT h.keyword_id) AS ranked_top20
        FROM aso_rank_history h
        WHERE h.package_name = ? AND h.rank IS NOT NULL AND h.rank <= 20
        GROUP BY LOWER(h.country)
      `).all(packageName);

      const rankedMap = new Map(rankedRows.map(r => [r.country, Number(r.ranked_top20) || 0]));
      for (const sf of PLAY_STOREFRONTS) {
        const ranked = rankedMap.get(sf.country) || 0;
        keywordGapsByCountry.set(sf.country, Math.max(0, totalTracked - ranked));
      }
    }
  }

  return PLAY_STOREFRONTS.map(sf => {
    const organicInstalls = installsByCountry.get(sf.country) || 0;
    const locState = localizedByLocale.get(sf.locale) || { isLocalized: false, updatedAt: null };
    const keywordGaps = keywordGapsByCountry.get(sf.country) || 0;
    const rawScore = Math.round(Math.log10(organicInstalls + 1) * 20 + keywordGaps * 5);
    const opportunityScore = locState.isLocalized ? 0 : Math.min(100, rawScore);

    return {
      country: sf.country,
      locale: sf.locale,
      language: sf.language,
      organicInstalls,
      keywordGaps,
      isLocalized: locState.isLocalized,
      updatedAt: locState.updatedAt,
      opportunityScore
    };
  }).sort((a, b) => {
    if (a.isLocalized !== b.isLocalized) return a.isLocalized ? 1 : -1;
    return b.opportunityScore - a.opportunityScore;
  });
}

const BATCH_TRANSLATION_SCHEMA = {
  type: 'object',
  properties: {
    translations: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          locale: { type: 'string' },
          title: { type: 'string' },
          shortDescription: { type: 'string' },
          description: { type: 'string' }
        },
        required: ['locale', 'title', 'shortDescription', 'description'],
        additionalProperties: false
      }
    }
  },
  required: ['translations'],
  additionalProperties: false
};

async function batchTranslateListing({
  packageName,
  targetLocales = [],
  sourceMetadata = null,
  provider,
  customModel,
  customApiKey
} = {}) {
  if (!packageName || !Array.isArray(targetLocales) || targetLocales.length === 0) {
    throw new Error('packageName and non-empty targetLocales are required.');
  }

  let baseMeta = sourceMetadata;
  if (!baseMeta && db) {
    const snap = db.prepare(`
      SELECT title, short_desc, description FROM aso_listing_snapshot
      WHERE package_name = ? ORDER BY fetched_at DESC LIMIT 1
    `).get(packageName);
    if (snap) {
      baseMeta = {
        title: snap.title || '',
        shortDescription: snap.short_desc || '',
        description: snap.description || ''
      };
    }
  }
  if (!baseMeta || !baseMeta.title) {
    throw new Error('Source metadata (title/shortDescription/description) is required.');
  }

  const localesBatch = targetLocales.slice(0, 10);
  const system = [
    'You are a Google Play Store ASO localization expert.',
    'Translate the app listing into each requested locale naturally for native mobile users.',
    'STRICTLY respect Google Play character limits:',
    '- title: max 30 characters',
    '- shortDescription: max 80 characters',
    '- description: max 4000 characters'
  ].join(' ');

  const prompt = JSON.stringify({
    targetLocales: localesBatch,
    source: {
      title: baseMeta.title,
      shortDescription: baseMeta.shortDescription || '',
      description: baseMeta.description || ''
    }
  });

  const aiResult = await generateJSON({
    system,
    prompt,
    schema: BATCH_TRANSLATION_SCHEMA,
    provider,
    customModel,
    customApiKey,
    maxTokens: 8192
  });

  const upsertStmt = db ? db.prepare(`
    INSERT INTO aso_localization_status (package_name, platform, locale, country, is_localized, title, short_desc, description, updated_at)
    VALUES (?, 'google', ?, ?, 1, ?, ?, ?, datetime('now'))
    ON CONFLICT(package_name, platform, locale) DO UPDATE SET
      is_localized = 1,
      title = excluded.title,
      short_desc = excluded.short_desc,
      description = excluded.description,
      updated_at = datetime('now')
  `) : null;

  const results = (aiResult.data?.translations || []).map(item => {
    const title = String(item.title || '').trim().slice(0, 30);
    const shortDescription = String(item.shortDescription || '').trim().slice(0, 80);
    const description = String(item.description || '').trim().slice(0, 4000);
    const lint = lintMetadata({ platform: 'play', title, shortDescription, description });
    const sf = PLAY_STOREFRONTS.find(s => s.locale.toLowerCase() === String(item.locale).toLowerCase());
    const country = sf ? sf.country : String(item.locale).split('-').pop().toLowerCase();

    if (upsertStmt) {
      upsertStmt.run(packageName, item.locale, country, title, shortDescription, description);
    }

    return {
      locale: item.locale,
      country,
      title,
      shortDescription,
      description,
      lintValid: lint.errors.length === 0,
      lintErrors: lint.errors
    };
  });

  return {
    packageName,
    provider: aiResult.provider,
    model: aiResult.model,
    translations: results
  };
}

module.exports = {
  PLAY_STOREFRONTS,
  getLocalizationMatrix,
  batchTranslateListing
};
