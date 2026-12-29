const express = require('express');
const router = express.Router();
const crypto = require('crypto');
const dbModule = require('../lib/db');
const db = dbModule.db;
const { getAIStatus, generateJSON } = require('../lib/ai');
const prompts = require('../lib/ai/prompts');
const scraper = require('../lib/aso/scraper');
const { validateMetadata, simulateCoverage } = require('../lib/aso/coverage');
const { startPortfolioJob, cancelPortfolioJob, getPortfolioJobStatus, ensureAppSnapshot } = require('../lib/aso/portfolioJob');
const { getKeywordHints } = require('../lib/aso/keywordHints');
const { lintMetadata } = require('../lib/aso/metadataLinter');
const { calculatePppPricing } = require('../lib/aso/pppPricing');
const { saveCampaignLink, getCampaignLinks, deleteCampaignLink } = require('../lib/aso/campaignLinks');
const { getBaseConfig } = require('../lib/config');
const { estimateKeywordDifficulty } = require('../lib/aso/difficulty');
const { getLocalKeywordSuggestions } = require('../lib/aso/suggestions');
const { runScheduledRankCheck, getRankHistory } = require('../lib/aso/rankTracker');
const { checkCompetitorChangelogs, getCompetitorChangelog } = require('../lib/aso/competitorChangelog');
const { generateReviewReplyDraft, publishPlayReviewReply } = require('../lib/reviewWatcher');
const { getLocalizationMatrix, batchTranslateListing } = require('../lib/aso/localizationMatrix');

const AI_PRICING = {
  openai: { inputPerToken: 0.0000025, outputPerToken: 0.0000100 },
  anthropic: { inputPerToken: 0.0000030, outputPerToken: 0.0000150 },
  gemini: { inputPerToken: 0.00000035, outputPerToken: 0.00000105 }
};

function calculateAiCost(provider, inputTokens = 0, outputTokens = 0) {
  const p = (provider || 'anthropic').toLowerCase();
  const pricing = AI_PRICING[p] || AI_PRICING.anthropic;
  return (inputTokens * pricing.inputPerToken) + (outputTokens * pricing.outputPerToken);
}

function isPlayPlatform(platform) {
  if (!platform) return true;
  const p = String(platform).toLowerCase();
  return p === 'play' || p === 'google' || p === 'android';
}

function isApplePlatform(platform) {
  if (!platform) return false;
  const p = String(platform).toLowerCase();
  return p === 'apple' || p === 'ios';
}

/**
 * AI Provider Endpoints
 */
router.get('/ai/status', (req, res) => {
  try {
    const status = getAIStatus();
    res.json(status);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/aso/ai/usage', async (req, res) => {
  try {
    const liveDb = dbModule.db;
    if (!liveDb) {
      return res.json({ runs: 0, totalInputTokens: 0, totalOutputTokens: 0, totalCostUsd: 0, byProvider: [] });
    }
    const overall = liveDb.prepare(`
      SELECT COUNT(*) as runs, COALESCE(SUM(input_tokens), 0) as totalInputTokens, COALESCE(SUM(output_tokens), 0) as totalOutputTokens, COALESCE(SUM(est_cost_usd), 0) as totalCostUsd
      FROM aso_ai_run
    `).get();

    const byProvider = liveDb.prepare(`
      SELECT provider, COUNT(*) as runs, COALESCE(SUM(input_tokens), 0) as inputTokens, COALESCE(SUM(output_tokens), 0) as outputTokens, COALESCE(SUM(est_cost_usd), 0) as costUsd
      FROM aso_ai_run
      GROUP BY provider
    `).all();

    res.json({
      runs: overall?.runs || 0,
      totalInputTokens: overall?.totalInputTokens || 0,
      totalOutputTokens: overall?.totalOutputTokens || 0,
      totalCostUsd: overall?.totalCostUsd ? parseFloat(overall.totalCostUsd.toFixed(4)) : 0,
      byProvider
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

router.post('/ai/test', async (req, res) => {
  const { provider, model } = req.body;
  try {
    const testPrompt = "Ping check. Reply with ok: true.";
    const schema = {
      type: 'object',
      additionalProperties: false,
      required: ['ok'],
      properties: { ok: { type: 'boolean' } }
    };

    const result = await generateJSON({
      system: "Return json confirmation.",
      prompt: testPrompt,
      schema,
      provider,
      customModel: model
    });

    res.json({ success: true, provider: result.provider, model: result.model });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

/**
 * ASO Overview - Return all cached keyword, rank, competitor, review, listing data
 */
router.post('/aso/overview', async (req, res) => {
  const { packageName, platform = 'play' } = req.body;
  if (!packageName) return res.status(400).json({ error: 'packageName is required' });

  if (!db) {
    return res.json({
      keywords: [],
      ranks: [],
      competitors: [],
      reviews: [],
      lastAudit: null,
      aiSpend: { totalCost: 0, runCount: 0 }
    });
  }

  try {
    const keywords = db.prepare(`
      SELECT * FROM aso_keyword 
      WHERE package_name = ? AND platform = ?
      ORDER BY tracked DESC, added_at DESC
    `).all(packageName, platform);

    const ranks = db.prepare(`
      SELECT r.*, k.term FROM aso_rank_history r
      JOIN aso_keyword k ON r.keyword_id = k.id
      WHERE r.package_name = ? AND r.platform = ?
      ORDER BY r.checked_at DESC
      LIMIT 200
    `).all(packageName, platform);

    const competitors = db.prepare(`
      SELECT * FROM aso_competitor
      WHERE package_name = ? AND platform = ?
      ORDER BY pinned DESC, rating DESC
    `).all(packageName, platform);

    const reviews = db.prepare(`
      SELECT * FROM aso_review
      WHERE package_name = ? AND platform = ?
      ORDER BY review_date DESC
      LIMIT 100
    `).all(packageName, platform);

    const lastAuditRun = db.prepare(`
      SELECT * FROM aso_ai_run
      WHERE package_name = ? AND platform = ? AND kind = 'audit'
      ORDER BY created_at DESC LIMIT 1
    `).get(packageName, platform);

    let lastAudit = null;
    if (lastAuditRun) {
      try {
        lastAudit = {
          ...JSON.parse(lastAuditRun.payload),
          provider: lastAuditRun.provider,
          model: lastAuditRun.model,
          createdAt: lastAuditRun.created_at
        };
      } catch (e) { }
    }

    const lastReviewsRun = db.prepare(`
      SELECT * FROM aso_ai_run
      WHERE package_name = ? AND platform = ? AND kind = 'reviews'
      ORDER BY created_at DESC LIMIT 1
    `).get(packageName, platform);

    let reviewThemes = null;
    if (lastReviewsRun) {
      try {
        const parsedPayload = JSON.parse(lastReviewsRun.payload);
        reviewThemes = parsedPayload.themes || parsedPayload.reviewThemes || null;
      } catch (e) { }
    }

    const aiSpend = db.prepare(`
      SELECT COUNT(*) as runCount, SUM(est_cost_usd) as totalCost
      FROM aso_ai_run
      WHERE package_name = ? AND platform = ?
    `).get(packageName, platform) || { runCount: 0, totalCost: 0 };

    let latestSnapshot = db.prepare(`
      SELECT * FROM aso_listing_snapshot
      WHERE package_name = ? AND platform = ?
      ORDER BY fetched_at DESC LIMIT 1
    `).get(packageName, platform);

    // If no snapshot in DB yet, utilize cached/live store scraper to populate
    if (!latestSnapshot) {
      try {
        latestSnapshot = await ensureAppSnapshot(packageName, platform, { force: false });
      } catch (snapErr) {
        console.warn('[ASO Endpoint] Fallback snapshot error:', snapErr.message);
      }
    }

    const timeline = db.prepare(`
      SELECT * FROM metadata_timeline
      WHERE package_name = ? AND platform = ?
      ORDER BY detected_at DESC
      LIMIT 50
    `).all(packageName, platform);

    res.json({
      keywords,
      ranks,
      competitors,
      reviews,
      reviewThemes,
      lastAudit,
      listingSnapshot: latestSnapshot || null,
      timeline: timeline || [],
      aiSpend: {
        totalCost: aiSpend.totalCost || 0,
        runCount: aiSpend.runCount || 0
      }
    });
  } catch (err) {
    console.error('[ASO Endpoint] Overview error:', err);
    res.status(500).json({ error: 'Failed to fetch ASO overview' });
  }
});

/**
 * Repull fresh store metadata for a single app & update cache
 */
router.post('/aso/repull', async (req, res) => {
  const { packageName, platform = 'play' } = req.body;
  if (!packageName) return res.status(400).json({ error: 'packageName is required' });

  try {
    const snapshot = await ensureAppSnapshot(packageName, platform, { force: true });
    res.json({
      success: true,
      listingSnapshot: snapshot,
      message: snapshot ? 'Store metadata re-pulled and cache updated' : 'No store metadata found (app may be dormant or unlisted)'
    });
  } catch (err) {
    console.error('[ASO Endpoint] Repull error:', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * Portfolio ASO Job Endpoints (Parent ASO Tab)
 */
router.post('/aso/portfolio/job/start', (req, res) => {
  const { platform = 'all', force = false, refreshOnly = false, runAi = true, provider, model } = req.body;
  try {
    const result = startPortfolioJob(platform, {
      force: Boolean(force),
      refreshOnly: Boolean(refreshOnly),
      runAi: Boolean(runAi),
      provider,
      model
    });
    res.json(result);
  } catch (err) {
    console.error('[ASO Endpoint] Portfolio job start error:', err);
    res.status(500).json({ error: err.message });
  }
});

router.get('/aso/portfolio/job/status', (req, res) => {
  try {
    const status = getPortfolioJobStatus();
    res.json(status);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/aso/portfolio/job/cancel', (req, res) => {
  try {
    const result = cancelPortfolioJob();
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * Keyword Discovery & Expansion
 */
router.post('/aso/keywords/expand', async (req, res) => {
  const { packageName, platform = 'play', seed, provider, model } = req.body;
  if (!packageName || !seed) return res.status(400).json({ error: 'packageName and seed are required' });

  try {
    const discovered = await scraper.expandKeywordsAutocomplete([seed], platform);

    if (db) {
      const stmt = db.prepare(`
        INSERT INTO aso_keyword (package_name, platform, term, normalized, source, autocomplete_verified, added_at)
        VALUES (?, ?, ?, ?, 'suggest', 1, datetime('now'))
        ON CONFLICT(package_name, platform, normalized) DO UPDATE SET autocomplete_verified = 1
      `);

      for (const term of discovered) {
        stmt.run(packageName, platform, term, term.toLowerCase().trim());
      }
    }

    res.json({ seed, discoveredCount: discovered.length, terms: discovered });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * Zero-Auth Keyword Hints & Volume Radar (Apple MZSearchHints & Google Play Suggest)
 */
async function handleKeywordHints(req, res) {
  const term = req.query.term || req.body?.term || req.query.seed || req.body?.seed;
  const platform = req.query.platform || req.body?.platform || 'all';
  const country = req.query.country || req.body?.country || 'us';
  const expand = req.query.expand === 'true' || req.query.expand === '1' || Boolean(req.body?.expand);

  if (!term || !String(term).trim()) {
    return res.status(400).json({ error: 'term or seed query parameter is required' });
  }

  try {
    const hints = await getKeywordHints({
      term: String(term),
      platform: String(platform),
      country: String(country),
      expand
    });
    res.json(hints);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}

router.get('/aso/keywords/hints', handleKeywordHints);
router.post('/aso/keywords/hints', handleKeywordHints);

router.post('/aso/keywords/track', (req, res) => {
  const { packageName, platform = 'play', keywordId, tracked } = req.body;
  if (!db || !keywordId) return res.status(400).json({ error: 'Database or keywordId missing' });

  try {
    db.prepare(`
      UPDATE aso_keyword SET tracked = ? WHERE id = ? AND package_name = ? AND platform = ?
    `).run(tracked ? 1 : 0, keywordId, packageName, platform);
    res.json({ success: true, keywordId, tracked: Boolean(tracked) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * Keyword Rank Check Engine (scrapes top 50 in store search for tracked keywords)
 */
router.post('/aso/ranks/check', async (req, res) => {
  const { packageName, platform = 'play', country = 'us' } = req.body;
  if (!packageName) return res.status(400).json({ error: 'packageName is required' });

  const liveDb = dbModule.db;
  if (!liveDb) return res.status(500).json({ error: 'Database unavailable' });

  try {
    const keywords = liveDb.prepare(`
      SELECT * FROM aso_keyword
      WHERE package_name = ? AND platform = ? AND tracked = 1
    `).all(packageName, platform);

    if (keywords.length === 0) {
      return res.json({ success: true, checkedCount: 0, message: 'No tracked keywords found for this app' });
    }

    const storeName = isApplePlatform(platform) ? 'apple' : 'play';
    const checkTime = new Date().toISOString();
    const results = [];
    const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

    for (const kw of keywords) {
      await sleep(1500); // rate limiting guard

      let foundRank = null;
      let topResults = [];

      if (storeName === 'play') {
        const searchRes = await scraper.getPlaySearch(kw.term, 50, country);
        topResults = searchRes.slice(0, 3);
        const idx = searchRes.findIndex(item => item.appId === packageName);
        if (idx !== -1) foundRank = idx + 1;
      } else {
        const searchRes = await scraper.getAppleSearch(kw.term, country, 50);
        topResults = searchRes.slice(0, 3);
        const idx = searchRes.findIndex(item => item.bundleId === packageName || String(item.trackId) === String(packageName));
        if (idx !== -1) foundRank = idx + 1;
      }

      liveDb.prepare(`
        INSERT OR REPLACE INTO aso_rank_history (package_name, platform, keyword_id, store, country, rank, top_n, checked_at)
        VALUES (?, ?, ?, ?, ?, ?, 50, ?)
      `).run(packageName, platform, kw.id, storeName, country, foundRank, checkTime);

      topResults.forEach(comp => {
        const compKey = comp.appId || comp.bundleId || String(comp.trackId);
        if (compKey && compKey !== packageName) {
          liveDb.prepare(`
            INSERT OR REPLACE INTO aso_competitor (package_name, platform, store, competitor_key, name, title, short_desc, rating, fetched_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
          `).run(packageName, platform, storeName, compKey, comp.title || comp.trackName, comp.title || comp.trackName, comp.summary || comp.subtitle || '', comp.score || 0, checkTime);
        }
      });

      results.push({
        keywordId: kw.id,
        term: kw.term,
        rank: foundRank,
        checkedAt: checkTime
      });
    }

    res.json({
      success: true,
      checkedCount: results.length,
      ranks: results
    });
  } catch (err) {
    console.error('Error running keyword rank check:', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * Add a new keyword manually to track
 */
router.post('/aso/keywords/add', (req, res) => {
  const { packageName, platform = 'play', term } = req.body;
  if (!packageName || !term || !term.trim()) {
    return res.status(400).json({ error: 'packageName and term are required' });
  }

  const liveDb = dbModule.db;
  if (!liveDb) return res.status(500).json({ error: 'Database unavailable' });

  const cleanTerm = term.trim();
  const normalized = cleanTerm.toLowerCase();

  try {
    liveDb.prepare(`
      INSERT INTO aso_keyword (package_name, platform, term, normalized, source, tracked, added_at)
      VALUES (?, ?, ?, ?, 'manual', 1, datetime('now'))
      ON CONFLICT(package_name, platform, normalized) DO UPDATE SET tracked = 1
    `).run(packageName, platform, cleanTerm, normalized);

    const row = liveDb.prepare(`
      SELECT * FROM aso_keyword WHERE package_name = ? AND platform = ? AND normalized = ?
    `).get(packageName, platform, normalized);

    res.json({ success: true, keyword: row });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * Check live search rank for a single keyword
 */
router.post('/aso/keywords/check-single', async (req, res) => {
  const { keywordId, packageName, platform = 'play', term, country = 'us' } = req.body;
  if (!packageName || !term) return res.status(400).json({ error: 'packageName and term are required' });

  const liveDb = dbModule.db;
  if (!liveDb) return res.status(500).json({ error: 'Database unavailable' });

  try {
    const storeName = isApplePlatform(platform) ? 'apple' : 'play';
    let foundRank = null;
    const checkTime = new Date().toISOString();

    if (storeName === 'play') {
      const searchRes = await scraper.getPlaySearch(term, 50, country);
      const idx = searchRes.findIndex(item => item.appId === packageName);
      if (idx !== -1) foundRank = idx + 1;
    } else {
      const searchRes = await scraper.getAppleSearch(term, country, 50);
      const idx = searchRes.findIndex(item => item.bundleId === packageName || String(item.trackId) === String(packageName));
      if (idx !== -1) foundRank = idx + 1;
    }

    if (keywordId) {
      liveDb.prepare(`
        INSERT OR REPLACE INTO aso_rank_history (package_name, platform, keyword_id, store, country, rank, top_n, checked_at)
        VALUES (?, ?, ?, ?, ?, ?, 50, ?)
      `).run(packageName, platform, keywordId, storeName, country, foundRank, checkTime);
    }

    res.json({
      success: true,
      term,
      rank: foundRank,
      topN: 50,
      checkedAt: checkTime
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * Delete a tracked keyword
 */
router.delete('/aso/keywords/:id', (req, res) => {
  const id = parseInt(req.params.id, 10);
  const liveDb = dbModule.db;
  if (!liveDb || !id) return res.status(400).json({ error: 'Valid keyword ID required' });

  try {
    liveDb.prepare('DELETE FROM aso_rank_history WHERE keyword_id = ?').run(id);
    liveDb.prepare('DELETE FROM aso_keyword WHERE id = ?').run(id);
    res.json({ success: true, id });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * Manually add a competitor to track
 */
router.post('/aso/competitors/add', async (req, res) => {
  const { packageName, platform = 'play', competitorPackage } = req.body;
  if (!packageName || !competitorPackage) {
    return res.status(400).json({ error: 'packageName and competitorPackage are required' });
  }

  const liveDb = dbModule.db;
  if (!liveDb) return res.status(500).json({ error: 'Database unavailable' });

  try {
    const isApple = isApplePlatform(platform);
    let compData = null;
    if (isApple) {
      compData = await scraper.getAppleLookup(competitorPackage);
    } else {
      compData = await scraper.getPlayListing(competitorPackage);
    }

    const title = compData?.title || compData?.trackName || competitorPackage;
    const shortDesc = compData?.summary || compData?.subtitle || '';
    const description = compData?.description || '';
    const rating = compData?.score || 0;
    const installsText = compData?.installs || '';
    const developer = compData?.developer || '';
    const category = compData?.category || '';
    const iconUrl = compData?.icon || compData?.iconUrl || '';
    const version = compData?.version || '';
    const price = compData?.priceText || '';
    const screenshotsJson = Array.isArray(compData?.screenshots) ? JSON.stringify(compData.screenshots) : '[]';
    const store = isApple ? 'apple' : 'play';
    const compKey = compData?.appId || compData?.bundleId || competitorPackage;

    liveDb.prepare(`
      INSERT INTO aso_competitor (
        package_name, platform, store, competitor_key, title, short_desc, description, rating, installs_text, developer, category, icon_url, version, price, screenshots_json, pinned, fetched_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, datetime('now'))
      ON CONFLICT(package_name, platform, store, competitor_key) DO UPDATE SET
        title = excluded.title, short_desc = excluded.short_desc, description = excluded.description, rating = excluded.rating,
        installs_text = excluded.installs_text, developer = excluded.developer,
        icon_url = excluded.icon_url, version = excluded.version, price = excluded.price,
        screenshots_json = excluded.screenshots_json, pinned = 1, fetched_at = datetime('now')
    `).run(packageName, platform, store, compKey, title, shortDesc, description, rating, installsText, developer, category, iconUrl, version, price, screenshotsJson);

    res.json({
      success: true,
      competitor: {
        package_name: packageName,
        platform,
        competitor_key: compKey,
        title,
        short_desc: shortDesc,
        description,
        rating,
        installs_text: installsText,
        developer,
        category,
        icon_url: iconUrl,
        version,
        price,
        pinned: 1
      }
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * Extract ASO keyword gaps from selected competitors (deterministic, zero external NLP deps)
 */
router.post('/aso/competitors/gap', async (req, res) => {
  const { packageName, platform = 'play', competitorKeys = [], refresh = false, limit = 60 } = req.body;
  if (!packageName) {
    return res.status(400).json({ error: 'packageName is required' });
  }

  const liveDb = dbModule.db;
  if (!liveDb) return res.status(500).json({ error: 'Database unavailable' });

  try {
    const { analyzeCompetitorGap } = require('../lib/aso/competitorGap');
    const isApple = isApplePlatform(platform);
    const store = isApple ? 'apple' : 'play';

    // Load own listing
    let ownListing = null;
    try {
      ownListing = isApple
        ? await scraper.getAppleLookup(packageName)
        : await scraper.getPlayListing(packageName);
    } catch (_) {}
    if (!ownListing) {
      ownListing = liveDb.prepare(`
        SELECT title, short_desc, subtitle, description, screenshots_json
        FROM aso_listing_snapshot
        WHERE package_name = ? AND platform = ?
        ORDER BY fetched_at DESC LIMIT 1
      `).get(packageName, platform) || {};
    }

    // Load tracked keywords
    const trackedKeywords = liveDb.prepare(`
      SELECT term FROM aso_keyword WHERE package_name = ? AND platform = ? AND tracked = 1
    `).all(packageName, platform);

    // Load selected competitors (or all stored for this app if none specified)
    const keys = Array.isArray(competitorKeys) ? competitorKeys.map(k => String(k).trim()).filter(Boolean) : [];
    let rows = [];
    if (keys.length > 0) {
      const placeholders = keys.map(() => '?').join(',');
      rows = liveDb.prepare(`
        SELECT * FROM aso_competitor
        WHERE package_name = ? AND platform = ? AND competitor_key IN (${placeholders})
      `).all(packageName, platform, ...keys);
    } else {
      rows = liveDb.prepare(`
        SELECT * FROM aso_competitor
        WHERE package_name = ? AND platform = ?
      `).all(packageName, platform);
    }

    if (rows.length === 0) {
      return res.json({
        success: true,
        competitorCount: 0,
        benchmarks: null,
        missing: [],
        underIndexed: [],
        covered: []
      });
    }

    const updateCompStmt = liveDb.prepare(`
      UPDATE aso_competitor
      SET title = ?, short_desc = ?, description = ?, rating = ?, installs_text = ?,
          icon_url = ?, version = ?, price = ?, screenshots_json = ?, fetched_at = datetime('now')
      WHERE package_name = ? AND platform = ? AND store = ? AND competitor_key = ?
    `);

    const competitors = [];
    for (const row of rows) {
      let comp = { ...row };
      const needsFetch = Boolean(refresh) || !row.description || !String(row.description).trim();
      if (needsFetch) {
        try {
          const fetched = (row.store === 'apple' || isApple)
            ? await scraper.getAppleLookup(row.competitor_key, { force: Boolean(refresh) })
            : await scraper.getPlayListing(row.competitor_key, { force: Boolean(refresh) });
          if (fetched && (fetched.title || fetched.description)) {
            const screenshotsJson = Array.isArray(fetched.screenshots) ? JSON.stringify(fetched.screenshots) : (row.screenshots_json || '[]');
            comp = {
              ...row,
              title: fetched.title || row.title || '',
              short_desc: fetched.summary || fetched.subtitle || row.short_desc || '',
              description: fetched.description || row.description || '',
              releaseNotes: fetched.releaseNotes || fetched.recentChanges || '',
              rating: fetched.score ?? row.rating ?? 0,
              installs_text: fetched.installs || row.installs_text || '',
              icon_url: fetched.iconUrl || fetched.icon || row.icon_url || '',
              version: fetched.version || row.version || '',
              price: fetched.priceText || row.price || '',
              screenshots: fetched.screenshots || [],
              screenshots_json: screenshotsJson
            };
            updateCompStmt.run(
              comp.title, comp.short_desc, comp.description, comp.rating, comp.installs_text,
              comp.icon_url, comp.version, comp.price, screenshotsJson,
              packageName, platform, row.store || store, row.competitor_key
            );
          }
        } catch (err) {
          console.warn(`[ASO Gap] Failed refreshing ${row.competitor_key}:`, err.message);
        }
      }
      competitors.push(comp);
    }

    const analysis = analyzeCompetitorGap({
      ownListing,
      trackedKeywords,
      competitors,
      limit: Math.min(150, Math.max(10, Number(limit) || 60))
    });

    res.json({ success: true, ...analysis });
  } catch (err) {
    console.error('[ASO Gap] Error:', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * Batch add keywords to track
 */
router.post('/aso/keywords/add-batch', (req, res) => {
  const { packageName, platform = 'play', terms = [], source = 'competitor_gap' } = req.body;
  if (!packageName || !Array.isArray(terms) || terms.length === 0) {
    return res.status(400).json({ error: 'packageName and non-empty terms array are required' });
  }

  const liveDb = dbModule.db;
  if (!liveDb) return res.status(500).json({ error: 'Database unavailable' });

  try {
    const upsertStmt = liveDb.prepare(`
      INSERT INTO aso_keyword (package_name, platform, term, normalized, source, tracked, added_at)
      VALUES (?, ?, ?, ?, ?, 1, datetime('now'))
      ON CONFLICT(package_name, platform, normalized) DO UPDATE SET tracked = 1
    `);

    const added = [];
    const seen = new Set();
    const tx = liveDb.transaction((list) => {
      for (const raw of list) {
        const cleanTerm = String(raw || '').trim();
        const normalized = cleanTerm.toLowerCase();
        if (!cleanTerm || seen.has(normalized)) continue;
        seen.add(normalized);
        upsertStmt.run(packageName, platform, cleanTerm, normalized, source);
        added.push(cleanTerm);
      }
    });
    tx(terms);

    res.json({ success: true, addedCount: added.length, terms: added });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * Remove a tracked competitor
 */
router.delete('/aso/competitors/:competitorKey', (req, res) => {
  const competitorKey = req.params.competitorKey;
  const { packageName, platform = 'play' } = req.query;
  const liveDb = dbModule.db;
  if (!liveDb || !competitorKey || !packageName) {
    return res.status(400).json({ error: 'competitorKey and packageName required' });
  }

  try {
    liveDb.prepare(`
      DELETE FROM aso_competitor
      WHERE package_name = ? AND platform = ? AND competitor_key = ?
    `).run(packageName, platform, competitorKey);
    res.json({ success: true, competitorKey });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * Metadata Change Timeline endpoints
 */
function recordMetadataSnapshot(packageName, platform, metadata) {
  const liveDb = dbModule.db;
  if (!liveDb || !metadata || !packageName) return;
  try {
    const latest = liveDb.prepare(`
      SELECT * FROM metadata_timeline
      WHERE package_name = ? AND platform = ?
      ORDER BY detected_at DESC LIMIT 1
    `).get(packageName, platform);

    const currVersion = metadata.version || '';
    const currTitle = metadata.title || metadata.trackName || '';
    const currWhatsNew = metadata.recentChanges || metadata.releaseNotes || '';
    const currDesc = metadata.description ? metadata.description.slice(0, 500) : '';

    if (!latest || latest.version !== currVersion || latest.title !== currTitle || latest.whats_new !== currWhatsNew) {
      liveDb.prepare(`
        INSERT INTO metadata_timeline (
          package_name, platform, version, title, short_desc, subtitle, description, whats_new, score, ratings, detected_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
      `).run(
        packageName,
        platform,
        currVersion,
        currTitle,
        metadata.summary || metadata.shortDescription || '',
        metadata.subtitle || '',
        currDesc,
        currWhatsNew,
        metadata.score || 0,
        metadata.ratings || metadata.reviews || 0
      );
    }
  } catch (err) {
    console.warn('[Timeline] Snapshot recording error:', err.message);
  }
}

router.get('/aso/timeline', (req, res) => {
  const { packageName, platform = 'play' } = req.query;
  const liveDb = dbModule.db;
  if (!liveDb || !packageName) return res.status(400).json({ error: 'packageName is required' });

  try {
    const timeline = liveDb.prepare(`
      SELECT * FROM metadata_timeline
      WHERE package_name = ? AND platform = ?
      ORDER BY detected_at DESC
      LIMIT 100
    `).all(packageName, platform);
    res.json({ timeline });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/aso/timeline/snapshot', async (req, res) => {
  const { packageName, platform = 'play', metadata } = req.body;
  if (!packageName) return res.status(400).json({ error: 'packageName is required' });

  try {
    let data = metadata;
    if (!data) {
      data = isApplePlatform(platform)
        ? await scraper.getAppleLookup(packageName)
        : await scraper.getPlayListing(packageName);
    }
    if (data) {
      recordMetadataSnapshot(packageName, platform, data);
    }
    res.json({ success: true, metadata: data });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * Generate pre-filled AI Prompt Preview based on pulled store data
 */
router.post('/aso/prompt-preview', async (req, res) => {
  const { packageName, platform = 'play', focusArea } = req.body;
  if (!packageName) return res.status(400).json({ error: 'packageName is required' });

  try {
    let detailedData = null;
    if (isPlayPlatform(platform)) {
      detailedData = await scraper.getPlayListing(packageName);
    } else {
      detailedData = await scraper.getAppleLookup(packageName);
    }

    if (!detailedData && db) {
      const snap = db.prepare(`
        SELECT * FROM aso_listing_snapshot WHERE package_name = ? AND platform = ? ORDER BY fetched_at DESC LIMIT 1
      `).get(packageName, platform);
      if (snap) {
        detailedData = {
          title: snap.title,
          developer: snap.developer,
          category: snap.category,
          score: snap.score,
          ratings: snap.ratings_count,
          contentRating: snap.content_rating,
          priceText: snap.price,
          installs: snap.installs_exact ? `${snap.installs_exact}+` : '',
          summary: snap.short_desc,
          subtitle: snap.subtitle,
          promotionalText: snap.promotional_text || '',
          description: snap.description,
          screenshots_json: snap.screenshots_json,
          updated: snap.updated_at
        };
      }
    }

    const defaultFocus = focusArea || 'Metadata optimization, character limit efficiency & keyword discovery';
    const systemPrompt = prompts.auditPrompt.getSystemPrompt(platform);
    const userPrompt = prompts.auditPrompt.buildUserPrompt({
      platform,
      metadata: detailedData,
      packageName,
      focusArea: defaultFocus
    });

    res.json({
      systemPrompt,
      userPrompt,
      scrapedListingText: userPrompt,
      focusArea: defaultFocus,
      detailedData
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * Listing Audit
 */
router.post('/aso/audit', async (req, res) => {
  const { packageName, platform = 'play', provider, model, customListingText, focusArea, maxTokens } = req.body;
  if (!packageName) return res.status(400).json({ error: 'packageName required' });

  try {
    let detailedData = null;

    if (!customListingText) {
      if (isPlayPlatform(platform)) {
        detailedData = await scraper.getPlayListing(packageName);
      } else {
        detailedData = await scraper.getAppleLookup(packageName);
      }

      if (!detailedData && db) {
        const snap = db.prepare(`
          SELECT * FROM aso_listing_snapshot WHERE package_name = ? AND platform = ? ORDER BY fetched_at DESC LIMIT 1
        `).get(packageName, platform);
        if (snap) {
          detailedData = {
            title: snap.title,
            developer: snap.developer,
            category: snap.category,
            score: snap.score,
            ratings: snap.ratings_count,
            contentRating: snap.content_rating,
            priceText: snap.price,
            installs: snap.installs_exact ? `${snap.installs_exact}+` : '',
            summary: snap.short_desc,
            subtitle: snap.subtitle,
            promotionalText: snap.promotional_text || '',
            description: snap.description,
            screenshots_json: snap.screenshots_json,
            updated: snap.updated_at
          };
        }
      }
    }

    // Cache detailed snapshot in SQLite if newly fetched
    if (db && detailedData) {
      db.prepare(`
        INSERT INTO aso_listing_snapshot (
          package_name, platform, store, title, short_desc, subtitle, description,
          developer, category, icon_url, screenshots_json, score, ratings_count, installs_exact, price, content_rating, updated_at, fetched_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
        ON CONFLICT(package_name, platform, store, fetched_at) DO UPDATE SET title = excluded.title
      `).run(
        packageName, platform, platform,
        detailedData.title || detailedData.trackName || '',
        detailedData.summary || detailedData.short_desc || '',
        detailedData.subtitle || '',
        detailedData.description || '',
        detailedData.developer || '',
        detailedData.category || '',
        detailedData.icon || detailedData.iconUrl || '',
        JSON.stringify(detailedData.screenshots || []),
        detailedData.score || 0,
        detailedData.ratings || detailedData.ratings_count || 0,
        detailedData.minInstalls || detailedData.installs_exact || 0,
        detailedData.priceText || '',
        detailedData.contentRating || '',
        detailedData.updated || ''
      );
    }

    const systemPrompt = prompts.auditPrompt.getSystemPrompt(platform);
    const promptText = prompts.auditPrompt.buildUserPrompt({
      platform,
      metadata: detailedData,
      packageName,
      focusArea,
      liveTelemetry: req.body.summarizedData,
      customListingText
    });

    const result = await generateJSON({
      system: systemPrompt,
      prompt: promptText,
      schema: prompts.auditPrompt.schema,
      provider,
      customModel: model,
      maxTokens: maxTokens ? parseInt(maxTokens, 10) : undefined
    });

    if (result?.data) {
      prompts.calibrateAuditScore(result.data);
    }

    if (db) {
      const inputHash = crypto.createHash('md5').update(promptText).digest('hex');
      db.prepare(`
        INSERT INTO aso_ai_run (package_name, platform, kind, provider, model, input_hash, prompt_version, input_tokens, output_tokens, est_cost_usd, payload)
        VALUES (?, ?, 'audit', ?, ?, ?, 1, ?, ?, ?, ?)
      `).run(
        packageName, platform, result.provider, result.model, inputHash,
        result.usage.inputTokens, result.usage.outputTokens,
        calculateAiCost(result.provider, result.usage.inputTokens, result.usage.outputTokens),
        JSON.stringify(result.data)
      );
    }

    res.json({
      audit: result.data,
      provider: result.provider,
      model: result.model,
      usage: result.usage
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * Metadata Studio Variants
 */
router.post('/aso/variants', async (req, res) => {
  const { packageName, platform = 'play', cluster = 'general', provider, model, customContext } = req.body;

  try {
    let scrapedMeta = '';
    if (db) {
      const snap = db.prepare(`
        SELECT title, short_desc, subtitle, description FROM aso_listing_snapshot
        WHERE package_name = ? AND platform = ? ORDER BY fetched_at DESC LIMIT 1
      `).get(packageName, platform);
      if (snap) {
        scrapedMeta = `Current Title/Name: ${snap.title || ''}\nCurrent Short Description/Subtitle: ${snap.short_desc || snap.subtitle || ''}\nCurrent Full Description: ${snap.description || ''}`;
      }

      const tracked = db.prepare(`
        SELECT term FROM aso_keyword WHERE package_name = ? AND platform = ? AND tracked = 1
      `).all(packageName, platform).map(k => k.term);
      if (tracked.length > 0) {
        scrapedMeta += `\nTracked Keywords: ${tracked.join(', ')}`;
      }
    }

    if (!scrapedMeta) {
      if (isPlayPlatform(platform)) {
        const pData = await scraper.getPlayListing(packageName);
        if (pData) {
          scrapedMeta = `Current Title: ${pData.title}\nCurrent Short Description: ${pData.summary}\nCurrent Description: ${pData.description}`;
        }
      } else {
        const aData = await scraper.getAppleLookup(packageName);
        if (aData) {
          scrapedMeta = `Current Name: ${aData.trackName}\nCurrent Subtitle: ${aData.subtitle}\nCurrent Description: ${aData.description}`;
        }
      }
    }

    const promptText = `Generate optimized ${platform} metadata candidates targeting the cluster: "${cluster}".
${scrapedMeta ? `\n=== CURRENT APP METADATA & TRACKED KEYWORDS ===\n${scrapedMeta}\n` : ''}
${customContext ? `\nExtra Context: ${customContext}` : ''}`;

    const result = await generateJSON({
      system: prompts.variantsPrompt.system,
      prompt: promptText,
      schema: prompts.variantsPrompt.schema,
      provider,
      customModel: model
    });

    // Validate candidates code-side
    const validatedCandidates = result.data.candidates.map(cand => {
      const val = validateMetadata(cand.field, cand.text, platform);
      return {
        ...cand,
        actualCharCount: val.length,
        maxLimit: val.maxLimit,
        isValid: val.isValid
      };
    });

    res.json({
      candidates: validatedCandidates,
      provider: result.provider,
      model: result.model
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * Deterministic Coverage Matrix Simulator
 */
router.post('/aso/coverage', (req, res) => {
  const { packageName, platform = 'play', metadata } = req.body;
  if (!db) return res.json(simulateCoverage([], metadata, platform));

  try {
    const trackedKeywords = db.prepare(`
      SELECT term FROM aso_keyword WHERE package_name = ? AND platform = ? AND tracked = 1
    `).all(packageName, platform).map(k => k.term);

    const simulation = simulateCoverage(trackedKeywords, metadata || {}, platform);
    res.json(simulation);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * Pre-Flight Store Policy & Metadata Linter (Byte counting, banned terms, policy violations)
 */
router.post('/aso/lint-metadata', (req, res) => {
  const { platform = 'apple', title, subtitle, shortDescription, keywords, description, promoText } = req.body;
  try {
    const result = lintMetadata({
      platform,
      title,
      subtitle,
      shortDescription,
      keywords,
      description,
      promoText
    });
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * Purchasing Power Parity (PPP) Pricing Calculator
 */
function handlePppPricing(req, res) {
  const basePrice = req.query.basePrice || req.body?.basePrice || 9.99;
  try {
    const result = calculatePppPricing(Number(basePrice));
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}

router.get('/aso/ppp-pricing', handlePppPricing);
router.post('/aso/ppp-pricing', handlePppPricing);

/**
 * Zero-SDK Campaign Link Builder & Registry
 */
router.get('/aso/campaign-links', (req, res) => {
  const packageName = req.query.packageName;
  try {
    const links = getCampaignLinks(packageName);
    res.json({ links });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/aso/campaign-links', (req, res) => {
  const {
    packageName,
    platform = 'all',
    name,
    channel = 'social',
    utmSource,
    utmMedium = 'referral',
    utmCampaign,
    appleAppId,
    appleProviderToken,
    customProductPageId
  } = req.body;

  if (!packageName || !name || !utmSource || !utmCampaign) {
    return res.status(400).json({ error: 'packageName, name, utmSource, and utmCampaign are required' });
  }

  try {
    const link = saveCampaignLink({
      packageName,
      platform,
      name,
      channel,
      utmSource,
      utmMedium,
      utmCampaign,
      appleAppId,
      appleProviderToken,
      customProductPageId
    });
    res.json({ success: true, link });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete('/aso/campaign-links/:id', (req, res) => {
  const id = parseInt(req.params.id, 10);
  try {
    const success = deleteCampaignLink(id);
    res.json({ success });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * Competitor Gap Analysis
 */
router.post('/aso/competitors', async (req, res) => {
  const { packageName, platform = 'play', provider, model } = req.body;

  try {
    let comps = [];
    if (isPlayPlatform(platform)) {
      comps = await scraper.getPlaySimilar(packageName);
    }

    if (db && comps.length > 0) {
      const stmt = db.prepare(`
        INSERT INTO aso_competitor (
          package_name, platform, store, competitor_key, title, short_desc, rating, installs_text, developer, category, icon_url, price, fetched_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
        ON CONFLICT(package_name, platform, store, competitor_key) DO UPDATE SET 
          title = excluded.title, rating = excluded.rating, icon_url = excluded.icon_url, developer = excluded.developer
      `);

      comps.slice(0, 5).forEach(c => {
        stmt.run(
          packageName, platform, platform, c.appId || c.title, c.title, c.summary || '',
          c.score || 0, c.installs || '', c.developer || '', c.category || '', c.icon || '', c.priceText || ''
        );
      });
    }

    const promptText = `Competitor gap analysis for ${packageName}. Competitors: ${comps.slice(0, 5).map(c => c.title).join(', ')}`;
    const result = await generateJSON({
      system: prompts.gapsPrompt.system,
      prompt: promptText,
      schema: prompts.gapsPrompt.schema,
      provider,
      customModel: model
    });

    res.json({
      gaps: result.data,
      provider: result.provider,
      model: result.model
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * Review Sync & Theme Digest
 */
router.post('/aso/reviews/digest', async (req, res) => {
  const { packageName, platform = 'play', provider, model } = req.body;

  try {
    let reviews = [];
    if (isPlayPlatform(platform)) {
      reviews = await scraper.getPlayReviews(packageName, 30);
    } else {
      reviews = await scraper.getAppleReviewsRSS(packageName);
    }

    if (db && reviews.length > 0) {
      const stmt = db.prepare(`
        INSERT INTO aso_review (id, package_name, platform, store, author, title, body, rating, review_date)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
        ON CONFLICT(id, store) DO UPDATE SET body = excluded.body
      `);
      reviews.forEach(r => {
        stmt.run(String(r.id), packageName, platform, platform, r.userName || r.author || 'User', r.title || '', r.text || r.body || '', r.score || r.rating || 5);
      });
    }

    // Fallback to SQLite stored reviews if live scraper returns 0
    if (reviews.length === 0 && db) {
      const stored = db.prepare(`
        SELECT * FROM aso_review WHERE package_name = ? AND platform = ? ORDER BY review_date DESC LIMIT 30
      `).all(packageName, platform);
      if (stored.length > 0) {
        reviews = stored;
      }
    }

    const reviewTexts = reviews.length > 0
      ? reviews.slice(0, 20).map(r => `[Rating: ${r.score || r.rating || 5}] ${r.text || r.body || r.title || 'No comment'}`).join('\n')
      : `App: ${packageName}. (No live public store reviews found yet. Create typical feedback digest themes for a mobile application in this category.)`;

    const promptText = `Analyze these customer reviews for app "${packageName}":\n\n${reviewTexts}`;

    const result = await generateJSON({
      system: prompts.reviewsPrompt.system,
      prompt: promptText,
      schema: prompts.reviewsPrompt.schema,
      provider,
      customModel: model
    });

    if (db && result?.data) {
      const inputHash = crypto.createHash('md5').update(promptText).digest('hex');
      const inputTokens = result.usage?.inputTokens || 0;
      const outputTokens = result.usage?.outputTokens || 0;
      const estCost = calculateAiCost(result.provider, inputTokens, outputTokens);

      db.prepare(`
        INSERT INTO aso_ai_run (package_name, platform, kind, provider, model, input_hash, prompt_version, input_tokens, output_tokens, est_cost_usd, payload)
        VALUES (?, ?, 'reviews', ?, ?, ?, 1, ?, ?, ?, ?)
      `).run(
        packageName, platform, result.provider, result.model, inputHash,
        inputTokens, outputTokens, estCost,
        JSON.stringify(result.data)
      );
    }

    res.json({
      digest: result.data,
      reviewsCount: reviews.length,
      provider: result.provider,
      model: result.model
    });
  } catch (err) {
    console.error('[ASO Endpoint] Reviews digest error:', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * AI Draft Review Response Endpoint
 */
router.post('/aso/reviews/reply', async (req, res) => {
  const { themeName, sentiment, sampleQuote, insight, provider, model } = req.body;
  if (!themeName) return res.status(400).json({ error: 'themeName is required' });

  try {
    const promptText = `Draft a professional, friendly, and appreciative app developer response to user feedback.
Theme: "${themeName}"
Sentiment: ${sentiment || 'neutral'}
User Quote: "${sampleQuote || ''}"
ASO Insight: "${insight || ''}"

Requirement: Provide a polite, reassuring reply under 4 sentences.`;

    const schema = {
      type: 'object',
      additionalProperties: false,
      required: ['reply'],
      properties: {
        reply: { type: 'string' }
      }
    };

    const result = await generateJSON({
      system: 'You are an expert app store community manager drafting customer review responses for developers.',
      prompt: promptText,
      schema,
      provider,
      customModel: model
    });

    res.json({ reply: result.data?.reply || 'Thank you for your feedback! We appreciate your support and are continuously working to improve the app.' });
  } catch (err) {
    console.error('[ASO Endpoint] Reviews reply error:', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * AI Screenshot Copy Generation & Translation Endpoint
 */
router.post('/aso/screenshots/ai-copy', async (req, res) => {
  const {
    mode = 'generate',
    appName = 'App',
    description = '',
    keywords = [],
    count = 5,
    slides = [],
    targetLanguage = 'Spanish',
    provider,
    model
  } = req.body || {};

  try {
    const schema = {
      type: 'object',
      additionalProperties: false,
      required: ['slides'],
      properties: {
        slides: {
          type: 'array',
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['headline', 'subheadline'],
            properties: {
              headline: { type: 'string' },
              subheadline: { type: 'string' }
            }
          }
        }
      }
    };

    let system;
    let promptText;

    if (mode === 'translate') {
      if (!Array.isArray(slides) || slides.length === 0) {
        return res.status(400).json({ error: 'slides array is required for translate mode' });
      }
      system = 'You are an expert App Store localization copywriter. Preserve punchy marketing tone and brevity.';
      promptText = `Translate these ${slides.length} app store screenshot captions into ${targetLanguage}. Keep headlines short (2-5 words) and subheadlines concise (4-9 words). Return the exact same number of slides in order.\n\nInput:\n${JSON.stringify(slides)}`;
    } else {
      const slideCount = Math.min(Math.max(Number(count) || 5, 1), 8);
      const kwText = Array.isArray(keywords) && keywords.length > 0 ? keywords.join(', ') : 'none provided';
      system = 'You are an expert ASO conversion copywriter creating high-converting App Store and Google Play screenshot headlines.';
      promptText = `Generate ${slideCount} sequential App Store screenshot captions for "${appName}".
App description: ${String(description || '').slice(0, 600)}
Target keywords: ${kwText}

Rules:
- Each headline: 2 to 5 punchy words, benefit-first.
- Each subheadline: 4 to 9 clear words supporting the headline.
- Slide 1 should be the strongest hero value proposition.`;
    }

    const result = await generateJSON({
      system,
      prompt: promptText,
      schema,
      provider,
      customModel: model
    });

    res.json({
      slides: Array.isArray(result.data?.slides) ? result.data.slides : [],
      provider: result.provider,
      model: result.model
    });
  } catch (err) {
    console.error('[ASO Endpoint] Screenshot AI copy error:', err);
    res.status(500).json({ error: err.message });
  }
});

router.post('/aso/keywords/difficulty', async (req, res) => {
  const { keyword, country = 'us', lang = 'en', limit = 20 } = req.body || {};
  if (!keyword || !String(keyword).trim()) {
    return res.status(400).json({ error: 'keyword is required' });
  }
  try {
    const result = await estimateKeywordDifficulty({ keyword: String(keyword), country, lang, limit });
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/aso/keywords/suggestions', async (req, res) => {
  const { packageName, country = 'us', lang = 'en', limit = 40, includeAutocomplete = true } = req.body || {};
  if (!packageName) return res.status(400).json({ error: 'packageName is required' });
  try {
    const suggestions = await getLocalKeywordSuggestions({ packageName, country, lang, limit, includeAutocomplete });
    res.json({ packageName, country, suggestions });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/aso/ranks/scheduled-run', async (req, res) => {
  const { countries = ['us'], topN = 50, swingThreshold = 5 } = req.body || {};
  try {
    const result = await runScheduledRankCheck({ countries, topN, swingThreshold, baseConfig: getBaseConfig() || {} });
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/aso/ranks/history', (req, res) => {
  const { packageName, country = null, keywordId = null, days = 30 } = req.query || {};
  if (!packageName) return res.status(400).json({ error: 'packageName query param is required' });
  try {
    res.json(getRankHistory({ packageName, country, keywordId, days: Number(days) || 30 }));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/aso/competitors/check-changes', async (req, res) => {
  const { packageName = null } = req.body || {};
  try {
    const result = await checkCompetitorChangelogs({ packageName });
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/aso/competitors/changelog', (req, res) => {
  const { packageName, competitorKey = null, limit = 100 } = req.query || {};
  if (!packageName) return res.status(400).json({ error: 'packageName query param is required' });
  try {
    res.json({ packageName, events: getCompetitorChangelog({ packageName, competitorKey, limit: Number(limit) || 100 }) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/aso/reviews/draft-reply', async (req, res) => {
  const { review, packageName = '', appTitle = '', tone = 'empathetic', provider, model } = req.body || {};
  try {
    const draft = await generateReviewReplyDraft({ review, packageName, appTitle, tone, provider, customModel: model });
    res.json(draft);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/aso/reviews/reply', async (req, res) => {
  const { packageName, reviewId, replyText } = req.body || {};
  try {
    const published = await publishPlayReviewReply({ packageName, reviewId, replyText });
    res.json(published);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.get('/aso/localization/matrix', (req, res) => {
  const { packageName, days = 90 } = req.query || {};
  if (!packageName) return res.status(400).json({ error: 'packageName query param is required' });
  try {
    res.json({ packageName, storefronts: getLocalizationMatrix({ packageName, days: Number(days) || 90 }) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/aso/localization/translate', async (req, res) => {
  const { packageName, targetLocales = [], sourceMetadata = null, provider, model } = req.body || {};
  try {
    const result = await batchTranslateListing({ packageName, targetLocales, sourceMetadata, provider, customModel: model });
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

module.exports = router;
