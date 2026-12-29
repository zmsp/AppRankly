#!/usr/bin/env node
'use strict';

// Keep stdout clean for MCP JSON-RPC framing; send all internal logs to stderr.
if (require.main === module) {
  console.log = (...args) => console.error(...args);
  console.info = (...args) => console.error(...args);
}

const readline = require('readline');

const SERVER_INFO = {
  name: 'apprankly-aso',
  version: '1.2.0'
};

function parseCliArgs(argv = process.argv.slice(2)) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg.startsWith('--')) continue;
    const eqIdx = arg.indexOf('=');
    if (eqIdx !== -1) {
      out[arg.slice(2, eqIdx)] = arg.slice(eqIdx + 1);
    } else if (i + 1 < argv.length && !argv[i + 1].startsWith('--')) {
      out[arg.slice(2)] = argv[++i];
    } else {
      out[arg.slice(2)] = 'true';
    }
  }
  return out;
}

function getRemoteConfig(overrides = {}) {
  const cli = parseCliArgs();
  const rawUrl = overrides.url || cli.url || process.env.APPRANKLY_URL || '';
  const url = rawUrl ? String(rawUrl).replace(/\/+$/, '') : '';
  return {
    url,
    token: overrides.token || cli.token || process.env.APPRANKLY_TOKEN || '',
    username: overrides.username || cli.username || process.env.APPRANKLY_USERNAME || '',
    password: overrides.password || cli.password || process.env.APPRANKLY_PASSWORD || ''
  };
}

let cachedRemoteToken = null;

async function remoteLogin(cfg) {
  if (!cfg.password) return null;
  const resp = await fetch(`${cfg.url}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      password: cfg.password,
      ...(cfg.username ? { username: cfg.username } : {})
    })
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok || !data.token) {
    throw new Error(data.error || `Remote login failed (${resp.status})`);
  }
  cachedRemoteToken = data.token;
  return cachedRemoteToken;
}

async function remoteRequest(method, apiPath, body = null, cfg = getRemoteConfig(), retried = false) {
  let token = cfg.token || cachedRemoteToken;
  if (!token && cfg.password) {
    token = await remoteLogin(cfg);
  }

  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;

  const resp = await fetch(`${cfg.url}${apiPath}`, {
    method,
    headers,
    ...(body !== null ? { body: JSON.stringify(body) } : {})
  });

  if (resp.status === 401 && !retried && cfg.password && !cfg.token) {
    cachedRemoteToken = null;
    await remoteLogin(cfg);
    return remoteRequest(method, apiPath, body, cfg, true);
  }

  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(data.error || `Remote API ${method} ${apiPath} failed (${resp.status})`);
  }
  return data;
}

const TOOLS = [
  {
    name: 'list_apps',
    description: 'List tracked apps.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false }
  },
  {
    name: 'keywords',
    description: 'Manage keywords (list/add/remove/track/prune).',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['list', 'add', 'remove', 'track', 'prune'] },
        packageName: { type: 'string' },
        platform: { type: 'string' },
        keywords: { type: 'array', items: { type: 'string' } },
        tracked: { type: 'boolean' },
        trackedOnly: { type: 'boolean' },
        keywordId: { type: 'number' },
        term: { type: 'string' },
        cluster: { type: 'string' },
        unrankedDays: { type: 'number' },
        mode: { type: 'string', enum: ['untrack', 'delete'] },
        dryRun: { type: 'boolean' }
      },
      required: ['action', 'packageName']
    }
  },
  {
    name: 'research_keywords',
    description: 'Score difficulty or suggest keywords.',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['difficulty', 'suggest'] },
        keyword: { type: 'string' },
        packageName: { type: 'string' },
        country: { type: 'string' },
        lang: { type: 'string' },
        limit: { type: 'number' },
        includeAutocomplete: { type: 'boolean' }
      },
      required: ['action']
    }
  },
  {
    name: 'ranks',
    description: 'Check ranks or fetch history.',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['check', 'history'] },
        packageName: { type: 'string' },
        countries: { type: 'array', items: { type: 'string' } },
        country: { type: 'string' },
        keywordId: { type: 'number' },
        days: { type: 'number' },
        topN: { type: 'number' },
        swingThreshold: { type: 'number' }
      },
      required: ['action']
    }
  },
  {
    name: 'competitors',
    description: 'Add/remove competitors, get changelog, or extract keyword gaps (refresh=true re-scans).',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['add', 'remove', 'changelog', 'gap'] },
        packageName: { type: 'string' },
        platform: { type: 'string' },
        competitorPackage: { type: 'string' },
        competitorKey: { type: 'string' },
        competitorKeys: { type: 'array', items: { type: 'string' } },
        refresh: { type: 'boolean' },
        limit: { type: 'number' }
      },
      required: ['action', 'packageName']
    }
  },
  {
    name: 'store_metadata',
    description: 'Lint/coverage check, localization matrix, or batch translate.',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['lint', 'matrix', 'translate'] },
        packageName: { type: 'string' },
        platform: { type: 'string' },
        title: { type: 'string' },
        subtitle: { type: 'string' },
        shortDescription: { type: 'string' },
        keywords: { type: 'string' },
        description: { type: 'string' },
        promoText: { type: 'string' },
        days: { type: 'number' },
        targetLocales: { type: 'array', items: { type: 'string' } },
        sourceMetadata: { type: 'object' },
        provider: { type: 'string' },
        model: { type: 'string' }
      },
      required: ['action', 'packageName']
    }
  }
];

const ACTION_TOOL_MAP = {
  keywords: {
    list: 'list_keywords',
    add: 'add_keywords',
    remove: 'remove_keywords',
    track: 'set_keyword_tracked',
    prune: 'prune_keywords'
  },
  research_keywords: {
    difficulty: 'check_keyword_difficulty',
    suggest: 'suggest_keywords'
  },
  ranks: {
    check: 'check_ranks',
    history: 'get_rank_history'
  },
  competitors: {
    add: 'add_competitor',
    remove: 'remove_competitor',
    changelog: 'get_competitor_changelog',
    gap: 'get_competitor_gap'
  },
  store_metadata: {
    lint: 'lint_and_check_coverage',
    matrix: 'get_localization_matrix',
    translate: 'translate_storefronts'
  }
};

function resolveToolName(name, args = {}) {
  const group = ACTION_TOOL_MAP[name];
  if (!group) return name;
  const resolved = group[args.action];
  if (!resolved) {
    throw new Error(`Invalid action "${args.action}" for ${name}. Expected: ${Object.keys(group).join(', ')}`);
  }
  return resolved;
}

async function handleRemoteToolCall(name, args, cfg) {
  switch (name) {
    case 'list_apps':
      return await remoteRequest('GET', '/api/projects', null, cfg);

    case 'list_keywords': {
      const data = await remoteRequest('POST', '/api/aso/overview', {
        packageName: args.packageName,
        platform: args.platform || 'play'
      }, cfg);
      let keywords = Array.isArray(data.keywords) ? data.keywords : [];
      if (args.trackedOnly) keywords = keywords.filter(k => Boolean(k.tracked));
      return { packageName: args.packageName, keywords };
    }

    case 'add_keywords': {
      const { packageName, platform = 'play', keywords = [] } = args;
      if (!packageName || !Array.isArray(keywords) || keywords.length === 0) {
        throw new Error('packageName and non-empty keywords array are required.');
      }
      const added = [];
      for (const raw of keywords) {
        const term = String(raw || '').trim();
        if (!term) continue;
        const res = await remoteRequest('POST', '/api/aso/keywords/add', {
          packageName,
          platform,
          term
        }, cfg);
        if (res.keyword) added.push(res.keyword);
      }
      return { packageName, platform, added, totalAdded: added.length };
    }

    case 'remove_keywords': {
      const { packageName, platform = 'play', keywords = [] } = args;
      const overview = await remoteRequest('POST', '/api/aso/overview', { packageName, platform }, cfg);
      const existing = Array.isArray(overview.keywords) ? overview.keywords : [];
      const targets = new Set(keywords.map(k => String(k || '').trim().toLowerCase()).filter(Boolean));
      let removed = 0;
      for (const kw of existing) {
        if (targets.has(String(kw.normalized || kw.term || '').toLowerCase())) {
          await remoteRequest('DELETE', `/api/aso/keywords/${kw.id}`, null, cfg);
          removed++;
        }
      }
      return { packageName, removed };
    }

    case 'check_keyword_difficulty':
      return await remoteRequest('POST', '/api/aso/keywords/difficulty', {
        keyword: args.keyword,
        country: args.country || 'us',
        lang: args.lang || 'en'
      }, cfg);

    case 'suggest_keywords':
      return await remoteRequest('POST', '/api/aso/keywords/suggestions', {
        packageName: args.packageName,
        country: args.country || 'us',
        lang: args.lang || 'en',
        limit: args.limit || 40,
        includeAutocomplete: args.includeAutocomplete !== false
      }, cfg);

    case 'check_ranks':
      return await remoteRequest('POST', '/api/aso/ranks/scheduled-run', {
        countries: Array.isArray(args.countries) && args.countries.length ? args.countries : ['us'],
        topN: args.topN || 50,
        swingThreshold: args.swingThreshold || 5
      }, cfg);

    case 'get_rank_history': {
      const qs = new URLSearchParams({ packageName: args.packageName });
      if (args.country) qs.set('country', args.country);
      if (args.keywordId) qs.set('keywordId', String(args.keywordId));
      if (args.days) qs.set('days', String(args.days));
      return await remoteRequest('GET', `/api/aso/ranks/history?${qs.toString()}`, null, cfg);
    }

    case 'get_competitor_changelog': {
      const qs = new URLSearchParams({ packageName: args.packageName });
      if (args.competitorKey) qs.set('competitorKey', args.competitorKey);
      if (args.limit) qs.set('limit', String(args.limit));
      return await remoteRequest('GET', `/api/aso/competitors/changelog?${qs.toString()}`, null, cfg);
    }

    case 'get_competitor_gap':
      return await remoteRequest('POST', '/api/aso/competitors/gap', {
        packageName: args.packageName,
        platform: args.platform || 'play',
        competitorKeys: Array.isArray(args.competitorKeys) ? args.competitorKeys : [],
        refresh: Boolean(args.refresh),
        limit: args.limit || 60
      }, cfg);

    case 'get_localization_matrix': {
      const qs = new URLSearchParams({ packageName: args.packageName });
      if (args.days) qs.set('days', String(args.days));
      return await remoteRequest('GET', `/api/aso/localization/matrix?${qs.toString()}`, null, cfg);
    }

    case 'set_keyword_tracked': {
      const { packageName, platform = 'play', tracked } = args;
      let keywordId = args.keywordId;
      if (!keywordId && args.term) {
        const overview = await remoteRequest('POST', '/api/aso/overview', { packageName, platform }, cfg);
        const target = String(args.term).trim().toLowerCase();
        const match = (overview.keywords || []).find(k => String(k.normalized || k.term || '').toLowerCase() === target);
        if (!match) throw new Error(`Keyword not found: ${args.term}`);
        keywordId = match.id;
      }
      if (!keywordId) throw new Error('keywordId or term is required.');
      return await remoteRequest('POST', '/api/aso/keywords/track', {
        packageName,
        platform,
        keywordId,
        tracked: Boolean(tracked)
      }, cfg);
    }

    case 'prune_keywords': {
      const { packageName, platform = 'play', unrankedDays = 30, mode = 'untrack', dryRun = true } = args;
      const [overview, history] = await Promise.all([
        remoteRequest('POST', '/api/aso/overview', { packageName, platform }, cfg),
        remoteRequest('GET', `/api/aso/ranks/history?${new URLSearchParams({ packageName, days: String(unrankedDays) })}`, null, cfg)
      ]);
      const tracked = (overview.keywords || []).filter(k => Boolean(k.tracked));
      const series = Array.isArray(history.series) ? history.series : [];
      const candidates = selectPruneCandidates(tracked, series);
      const applied = [];
      if (!dryRun) {
        for (const kw of candidates) {
          if (mode === 'delete') {
            await remoteRequest('DELETE', `/api/aso/keywords/${kw.id}`, null, cfg);
          } else {
            await remoteRequest('POST', '/api/aso/keywords/track', { packageName, platform, keywordId: kw.id, tracked: false }, cfg);
          }
          applied.push(kw.term);
        }
      }
      return { packageName, platform, mode, unrankedDays, dryRun, candidates, appliedCount: applied.length };
    }

    case 'add_competitor':
      return await remoteRequest('POST', '/api/aso/competitors/add', {
        packageName: args.packageName,
        platform: args.platform || 'play',
        competitorPackage: args.competitorPackage
      }, cfg);

    case 'remove_competitor': {
      const qs = new URLSearchParams({ packageName: args.packageName, platform: args.platform || 'play' });
      return await remoteRequest('DELETE', `/api/aso/competitors/${encodeURIComponent(args.competitorKey)}?${qs.toString()}`, null, cfg);
    }

    case 'lint_and_check_coverage': {
      const platform = args.platform || 'play';
      const metadata = {
        title: args.title || '',
        subtitle: args.subtitle || '',
        shortDescription: args.shortDescription || '',
        keywords: args.keywords || '',
        description: args.description || '',
        promoText: args.promoText || ''
      };
      const [lint, coverage] = await Promise.all([
        remoteRequest('POST', '/api/aso/lint-metadata', { platform, ...metadata }, cfg),
        remoteRequest('POST', '/api/aso/coverage', { packageName: args.packageName, platform, metadata }, cfg)
      ]);
      return { packageName: args.packageName, platform, lint, coverage };
    }

    case 'translate_storefronts':
      return await remoteRequest('POST', '/api/aso/localization/translate', {
        packageName: args.packageName,
        targetLocales: args.targetLocales,
        ...(args.sourceMetadata ? { sourceMetadata: args.sourceMetadata } : {}),
        ...(args.provider ? { provider: args.provider } : {}),
        ...(args.model ? { model: args.model } : {})
      }, cfg);

    default:
      throw new Error(`Unknown tool: ${name}`);
  }
}

function selectPruneCandidates(trackedKeywords, rankSeries) {
  const checkedByKw = new Map();
  for (const s of rankSeries) {
    const id = s.keywordId;
    const prev = checkedByKw.get(id) || { checks: 0, ranked: false };
    for (const pt of (s.points || [])) {
      prev.checks += 1;
      if (pt.rank !== null && pt.rank !== undefined) prev.ranked = true;
    }
    checkedByKw.set(id, prev);
  }
  return trackedKeywords
    .filter(k => {
      const info = checkedByKw.get(k.id);
      return info && info.checks > 0 && !info.ranked;
    })
    .map(k => ({ id: k.id, term: k.term, checks: checkedByKw.get(k.id).checks }));
}

async function handleLocalToolCall(name, args = {}) {
  const { db, migrate } = require('./lib/db');
  const { getBaseConfig } = require('./lib/config');
  const { estimateKeywordDifficulty } = require('./lib/aso/difficulty');
  const { getLocalKeywordSuggestions } = require('./lib/aso/suggestions');
  const { runScheduledRankCheck, getRankHistory } = require('./lib/aso/rankTracker');
  const { getCompetitorChangelog } = require('./lib/aso/competitorChangelog');
  const { getLocalizationMatrix } = require('./lib/aso/localizationMatrix');

  if (db) migrate();

  switch (name) {
    case 'list_apps': {
      const apps = new Map();
      const cfg = getBaseConfig();
      if (cfg && Array.isArray(cfg.projects)) {
        for (const p of cfg.projects) {
          if (!p.packageName) continue;
          apps.set(`${p.packageName}:${p.platform || 'google'}`, {
            packageName: p.packageName,
            platform: p.platform || 'google',
            displayName: p.name || p.displayName || p.packageName
          });
        }
      }
      if (db) {
        for (const r of db.prepare('SELECT package_name, platform, display_name FROM app').all()) {
          const key = `${r.package_name}:${r.platform}`;
          if (!apps.has(key)) {
            apps.set(key, {
              packageName: r.package_name,
              platform: r.platform,
              displayName: r.display_name || r.package_name
            });
          }
        }
      }
      return { apps: Array.from(apps.values()) };
    }

    case 'list_keywords': {
      if (!db) throw new Error('SQLite database unavailable.');
      const { packageName, platform = null, trackedOnly = false } = args;
      if (!packageName) throw new Error('packageName is required.');
      let sql = 'SELECT id, package_name, platform, term, cluster, source, tracked, added_at FROM aso_keyword WHERE package_name = ?';
      const params = [packageName];
      if (platform) {
        sql += ' AND platform = ?';
        params.push(platform);
      }
      if (trackedOnly) {
        sql += ' AND tracked = 1';
      }
      sql += ' ORDER BY tracked DESC, added_at DESC';
      return { packageName, keywords: db.prepare(sql).all(...params) };
    }

    case 'add_keywords': {
      if (!db) throw new Error('SQLite database unavailable.');
      const { packageName, platform = 'play', keywords = [], tracked = true, cluster = null } = args;
      if (!packageName || !Array.isArray(keywords) || keywords.length === 0) {
        throw new Error('packageName and non-empty keywords array are required.');
      }
      const stmt = db.prepare(`
        INSERT OR IGNORE INTO aso_keyword (package_name, platform, term, normalized, cluster, source, tracked, added_at)
        VALUES (?, ?, ?, ?, ?, 'mcp', ?, datetime('now'))
      `);
      const added = [];
      const skipped = [];
      for (const raw of keywords) {
        const term = String(raw || '').trim();
        if (!term) continue;
        const normalized = term.toLowerCase();
        const info = stmt.run(packageName, platform, term, normalized, cluster, tracked ? 1 : 0);
        if (info.changes > 0) added.push(term);
        else skipped.push(term);
      }
      return { packageName, platform, added, skipped, totalAdded: added.length };
    }

    case 'remove_keywords': {
      if (!db) throw new Error('SQLite database unavailable.');
      const { packageName, platform = null, keywords = [] } = args;
      if (!packageName || !Array.isArray(keywords) || keywords.length === 0) {
        throw new Error('packageName and non-empty keywords array are required.');
      }
      let removed = 0;
      for (const raw of keywords) {
        const normalized = String(raw || '').trim().toLowerCase();
        if (!normalized) continue;
        const res = platform
          ? db.prepare('DELETE FROM aso_keyword WHERE package_name = ? AND platform = ? AND normalized = ?').run(packageName, platform, normalized)
          : db.prepare('DELETE FROM aso_keyword WHERE package_name = ? AND normalized = ?').run(packageName, normalized);
        removed += res.changes;
      }
      return { packageName, removed };
    }

    case 'check_keyword_difficulty':
      return await estimateKeywordDifficulty({
        keyword: args.keyword,
        country: args.country || 'us',
        lang: args.lang || 'en'
      });

    case 'suggest_keywords':
      return {
        packageName: args.packageName,
        suggestions: await getLocalKeywordSuggestions({
          packageName: args.packageName,
          country: args.country || 'us',
          lang: args.lang || 'en',
          limit: args.limit || 40,
          includeAutocomplete: args.includeAutocomplete !== false
        })
      };

    case 'check_ranks':
      return await runScheduledRankCheck({
        countries: Array.isArray(args.countries) && args.countries.length ? args.countries : ['us'],
        topN: args.topN || 50,
        swingThreshold: args.swingThreshold || 5,
        baseConfig: getBaseConfig() || {}
      });

    case 'get_rank_history':
      return getRankHistory({
        packageName: args.packageName,
        country: args.country || null,
        keywordId: args.keywordId || null,
        days: args.days || 30
      });

    case 'get_competitor_changelog':
      return {
        packageName: args.packageName,
        events: getCompetitorChangelog({
          packageName: args.packageName,
          competitorKey: args.competitorKey || null,
          limit: args.limit || 100
        })
      };

    case 'get_competitor_gap': {
      if (!db) throw new Error('SQLite database unavailable.');
      const { packageName, platform = 'play', competitorKeys = [], refresh = false, limit = 60 } = args;
      if (!packageName) throw new Error('packageName is required.');
      const { analyzeCompetitorGap } = require('./lib/aso/competitorGap');
      const scraper = require('./lib/aso/scraper');
      const isApple = platform === 'apple' || platform === 'ios';
      const store = isApple ? 'apple' : 'play';

      let ownListing = null;
      if (refresh) {
        try {
          ownListing = isApple
            ? await scraper.getAppleLookup(packageName, { force: true })
            : await scraper.getPlayListing(packageName, { force: true });
        } catch (_) {}
      }
      if (!ownListing) {
        ownListing = db.prepare(`
          SELECT title, short_desc, subtitle, description, screenshots_json
          FROM aso_listing_snapshot
          WHERE package_name = ? AND platform = ?
          ORDER BY fetched_at DESC LIMIT 1
        `).get(packageName, platform) || {};
      }

      const trackedKeywords = db.prepare(
        'SELECT term FROM aso_keyword WHERE package_name = ? AND platform = ? AND tracked = 1'
      ).all(packageName, platform);

      const keys = Array.isArray(competitorKeys) ? competitorKeys.map(k => String(k).trim()).filter(Boolean) : [];
      const rows = keys.length > 0
        ? db.prepare(`
            SELECT * FROM aso_competitor
            WHERE package_name = ? AND platform = ? AND competitor_key IN (${keys.map(() => '?').join(',')})
          `).all(packageName, platform, ...keys)
        : db.prepare(`
            SELECT * FROM aso_competitor
            WHERE package_name = ? AND platform = ?
          `).all(packageName, platform);

      if (rows.length === 0) {
        return { success: true, competitorCount: 0, benchmarks: null, missing: [], underIndexed: [], covered: [] };
      }

      const updateCompStmt = db.prepare(`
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
          } catch (_) {}
        }
        competitors.push(comp);
      }

      const result = analyzeCompetitorGap({ ownListing, trackedKeywords, competitors, limit });
      return { success: true, ...result };
    }

    case 'get_localization_matrix':
      return {
        packageName: args.packageName,
        storefronts: getLocalizationMatrix({
          packageName: args.packageName,
          days: args.days || 90
        })
      };

    case 'set_keyword_tracked': {
      if (!db) throw new Error('SQLite database unavailable.');
      const { packageName, platform = 'play', tracked } = args;
      if (!packageName) throw new Error('packageName is required.');
      let keywordId = args.keywordId;
      if (!keywordId && args.term) {
        const row = db.prepare(
          'SELECT id FROM aso_keyword WHERE package_name = ? AND platform = ? AND normalized = ?'
        ).get(packageName, platform, String(args.term).trim().toLowerCase());
        if (!row) throw new Error(`Keyword not found: ${args.term}`);
        keywordId = row.id;
      }
      if (!keywordId) throw new Error('keywordId or term is required.');
      db.prepare(
        'UPDATE aso_keyword SET tracked = ? WHERE id = ? AND package_name = ? AND platform = ?'
      ).run(tracked ? 1 : 0, keywordId, packageName, platform);
      return { success: true, keywordId, tracked: Boolean(tracked) };
    }

    case 'prune_keywords': {
      if (!db) throw new Error('SQLite database unavailable.');
      const { packageName, platform = 'play', unrankedDays = 30, mode = 'untrack', dryRun = true } = args;
      if (!packageName) throw new Error('packageName is required.');
      const tracked = db.prepare(
        'SELECT id, term FROM aso_keyword WHERE package_name = ? AND platform = ? AND tracked = 1'
      ).all(packageName, platform);
      const hist = getRankHistory({ packageName, days: unrankedDays });
      const candidates = selectPruneCandidates(tracked, Array.isArray(hist.series) ? hist.series : []);
      if (!dryRun && candidates.length > 0) {
        const stmt = mode === 'delete'
          ? db.prepare('DELETE FROM aso_keyword WHERE id = ?')
          : db.prepare('UPDATE aso_keyword SET tracked = 0 WHERE id = ?');
        for (const kw of candidates) stmt.run(kw.id);
      }
      return {
        packageName,
        platform,
        mode,
        unrankedDays,
        dryRun,
        candidates,
        appliedCount: dryRun ? 0 : candidates.length
      };
    }

    case 'add_competitor': {
      if (!db) throw new Error('SQLite database unavailable.');
      const { packageName, platform = 'play', competitorPackage } = args;
      if (!packageName || !competitorPackage) throw new Error('packageName and competitorPackage are required.');
      const scraper = require('./lib/aso/scraper');
      const isApple = platform === 'apple' || platform === 'ios';
      const compData = isApple
        ? await scraper.getAppleLookup(competitorPackage)
        : await scraper.getPlayListing(competitorPackage);
      const store = isApple ? 'apple' : 'play';
      const compKey = compData?.appId || compData?.bundleId || competitorPackage;
      const title = compData?.title || compData?.trackName || competitorPackage;
      const shortDesc = compData?.summary || compData?.subtitle || '';
      const rating = compData?.score || 0;
      const installsText = compData?.installs || '';
      const developer = compData?.developer || '';
      const category = compData?.category || '';
      const iconUrl = compData?.icon || '';
      db.prepare(`
        INSERT INTO aso_competitor (
          package_name, platform, store, competitor_key, title, short_desc, rating, installs_text, developer, category, icon_url, pinned, fetched_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, datetime('now'))
        ON CONFLICT(package_name, platform, store, competitor_key) DO UPDATE SET
          title = excluded.title, short_desc = excluded.short_desc, rating = excluded.rating,
          installs_text = excluded.installs_text, developer = excluded.developer,
          icon_url = excluded.icon_url, pinned = 1, fetched_at = datetime('now')
      `).run(packageName, platform, store, compKey, title, shortDesc, rating, installsText, developer, category, iconUrl);
      return { success: true, competitor: { package_name: packageName, platform, store, competitor_key: compKey, title, short_desc: shortDesc, rating, installs_text: installsText, pinned: 1 } };
    }

    case 'remove_competitor': {
      if (!db) throw new Error('SQLite database unavailable.');
      const { packageName, platform = 'play', competitorKey } = args;
      if (!packageName || !competitorKey) throw new Error('packageName and competitorKey are required.');
      const info = db.prepare(
        'DELETE FROM aso_competitor WHERE package_name = ? AND platform = ? AND competitor_key = ?'
      ).run(packageName, platform, competitorKey);
      return { success: true, competitorKey, removed: info.changes };
    }

    case 'lint_and_check_coverage': {
      const { lintMetadata } = require('./lib/aso/metadataLinter');
      const { simulateCoverage } = require('./lib/aso/coverage');
      const platform = args.platform || 'play';
      const metadata = {
        title: args.title || '',
        subtitle: args.subtitle || '',
        shortDescription: args.shortDescription || '',
        keywords: args.keywords || '',
        description: args.description || '',
        promoText: args.promoText || ''
      };
      const trackedKeywords = db
        ? db.prepare('SELECT term FROM aso_keyword WHERE package_name = ? AND platform = ? AND tracked = 1').all(args.packageName, platform).map(k => k.term)
        : [];
      return {
        packageName: args.packageName,
        platform,
        lint: lintMetadata({ platform, ...metadata }),
        coverage: simulateCoverage(trackedKeywords, metadata, platform)
      };
    }

    case 'translate_storefronts': {
      const { batchTranslateListing } = require('./lib/aso/localizationMatrix');
      return await batchTranslateListing({
        packageName: args.packageName,
        targetLocales: args.targetLocales,
        sourceMetadata: args.sourceMetadata || null,
        provider: args.provider,
        customModel: args.model
      });
    }

    default:
      throw new Error(`Unknown tool: ${name}`);
  }
}

async function handleToolCall(name, args = {}, remoteOverrides = {}) {
  const resolved = resolveToolName(name, args);
  const remoteCfg = getRemoteConfig(remoteOverrides);
  if (remoteCfg.url) {
    return handleRemoteToolCall(resolved, args, remoteCfg);
  }
  return handleLocalToolCall(resolved, args);
}

async function handleJsonRpc(msg, remoteOverrides = {}) {
  if (!msg || typeof msg !== 'object') return null;
  const { id, method, params } = msg;

  if (id === undefined || id === null) {
    return null;
  }

  try {
    if (method === 'initialize') {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: params?.protocolVersion || '2024-11-05',
          capabilities: { tools: {} },
          serverInfo: SERVER_INFO
        }
      };
    }

    if (method === 'ping') {
      return { jsonrpc: '2.0', id, result: {} };
    }

    if (method === 'tools/list') {
      return { jsonrpc: '2.0', id, result: { tools: TOOLS } };
    }

    if (method === 'tools/call') {
      const toolName = params?.name;
      const toolArgs = params?.arguments || {};
      const data = await handleToolCall(toolName, toolArgs, remoteOverrides);
      return {
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: JSON.stringify(data) }]
        }
      };
    }

    return {
      jsonrpc: '2.0',
      id,
      error: { code: -32601, message: `Method not found: ${method}` }
    };
  } catch (err) {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        content: [{ type: 'text', text: JSON.stringify({ error: err.message }) }],
        isError: true
      }
    };
  }
}

if (require.main === module) {
  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on('line', async (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let parsed;
    try {
      parsed = JSON.parse(trimmed);
    } catch (e) {
      process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }) + '\n');
      return;
    }
    const resp = await handleJsonRpc(parsed);
    if (resp) {
      process.stdout.write(JSON.stringify(resp) + '\n');
    }
  });
}

module.exports = { TOOLS, getRemoteConfig, handleToolCall, handleJsonRpc };
