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
  version: '1.1.0'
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
    description: 'List tracked apps from AppRankly server or local DB.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false }
  },
  {
    name: 'list_keywords',
    description: 'List ASO keywords for a specific app packageName.',
    inputSchema: {
      type: 'object',
      properties: {
        packageName: { type: 'string', description: 'App package name or bundle ID' },
        platform: { type: 'string', description: 'play, google, or apple (optional)' },
        trackedOnly: { type: 'boolean', description: 'Return only tracked=1 keywords' }
      },
      required: ['packageName']
    }
  },
  {
    name: 'add_keywords',
    description: 'Add and track ASO keywords for a specific app.',
    inputSchema: {
      type: 'object',
      properties: {
        packageName: { type: 'string', description: 'App package name or bundle ID' },
        platform: { type: 'string', description: 'play (default), google, or apple' },
        keywords: { type: 'array', items: { type: 'string' }, description: 'Keywords to add' },
        tracked: { type: 'boolean', description: 'Mark as tracked (default true)' },
        cluster: { type: 'string', description: 'Optional cluster/tag label' }
      },
      required: ['packageName', 'keywords']
    }
  },
  {
    name: 'remove_keywords',
    description: 'Remove ASO keywords for a specific app.',
    inputSchema: {
      type: 'object',
      properties: {
        packageName: { type: 'string' },
        platform: { type: 'string' },
        keywords: { type: 'array', items: { type: 'string' } }
      },
      required: ['packageName', 'keywords']
    }
  },
  {
    name: 'check_keyword_difficulty',
    description: 'Estimate Google Play keyword difficulty locally from top search results.',
    inputSchema: {
      type: 'object',
      properties: {
        keyword: { type: 'string' },
        country: { type: 'string', description: '2-letter country code (default us)' },
        lang: { type: 'string', description: '2-letter language code (default en)' }
      },
      required: ['keyword']
    }
  },
  {
    name: 'suggest_keywords',
    description: 'Generate local ASO keyword suggestions from app metadata, competitors, and Play autocomplete.',
    inputSchema: {
      type: 'object',
      properties: {
        packageName: { type: 'string' },
        country: { type: 'string' },
        lang: { type: 'string' },
        limit: { type: 'number' },
        includeAutocomplete: { type: 'boolean' }
      },
      required: ['packageName']
    }
  },
  {
    name: 'check_ranks',
    description: 'Run rank check for tracked keywords across countries and record history/swing alerts.',
    inputSchema: {
      type: 'object',
      properties: {
        countries: { type: 'array', items: { type: 'string' } },
        topN: { type: 'number' },
        swingThreshold: { type: 'number' }
      }
    }
  },
  {
    name: 'get_rank_history',
    description: 'Get historical keyword rank series and +/-5 swing alerts for an app.',
    inputSchema: {
      type: 'object',
      properties: {
        packageName: { type: 'string' },
        country: { type: 'string' },
        keywordId: { type: 'number' },
        days: { type: 'number' }
      },
      required: ['packageName']
    }
  },
  {
    name: 'get_competitor_changelog',
    description: 'Get competitor metadata/price/version/icon/screenshot changelog timeline.',
    inputSchema: {
      type: 'object',
      properties: {
        packageName: { type: 'string' },
        competitorKey: { type: 'string' },
        limit: { type: 'number' }
      },
      required: ['packageName']
    }
  },
  {
    name: 'get_localization_matrix',
    description: 'Rank untranslated Google Play storefronts by organic installs and keyword gaps.',
    inputSchema: {
      type: 'object',
      properties: {
        packageName: { type: 'string' },
        days: { type: 'number' }
      },
      required: ['packageName']
    }
  }
];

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

    case 'get_localization_matrix': {
      const qs = new URLSearchParams({ packageName: args.packageName });
      if (args.days) qs.set('days', String(args.days));
      return await remoteRequest('GET', `/api/aso/localization/matrix?${qs.toString()}`, null, cfg);
    }

    default:
      throw new Error(`Unknown tool: ${name}`);
  }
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

    case 'get_localization_matrix':
      return {
        packageName: args.packageName,
        storefronts: getLocalizationMatrix({
          packageName: args.packageName,
          days: args.days || 90
        })
      };

    default:
      throw new Error(`Unknown tool: ${name}`);
  }
}

async function handleToolCall(name, args = {}, remoteOverrides = {}) {
  const remoteCfg = getRemoteConfig(remoteOverrides);
  if (remoteCfg.url) {
    return handleRemoteToolCall(name, args, remoteCfg);
  }
  return handleLocalToolCall(name, args);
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
          content: [{ type: 'text', text: JSON.stringify(data, null, 2) }]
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
