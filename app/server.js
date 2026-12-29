const express = require("express");
const util = require("util");
const cors = require("cors");
const path = require("path");
const fs = require("fs");
const { execFile } = require("child_process");
const helmet = require("helmet");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
require("dotenv").config();
const rateLimit = require('express-rate-limit');

const { DATA_DIR, getActualConfigPath, getBaseConfig, invalidateConfigCache, resolveKeyFilePath } = require("./lib/config");
const { JWT_SECRET, PASSWORD_FILE, isPasswordSet, authenticate, requireAdmin } = require("./lib/auth");
const { buildAppleViewer, buildGoogleViewer, fetchPackagesByPlatform, getIgnoredSet, isIgnored } = require("./lib/viewerFactory");
const { getScrapedAppleStoreData, getScrapedPlayStoreData, getCachedStoreData, APPSTORE_CACHE_FILE, PLAYSTORE_CACHE_FILE } = require("./lib/scraper");
const { getReleasesFromFile, saveReleasesToFile, RELEASES_FILE } = require("./lib/releases");
const { NOTES_DIR, ensureGitNotesRepo, getNotesFromStorage, saveNoteToStorage, deleteNoteFromStorage, getNoteGitHistory, setupGitNotesRepo } = require("./lib/notes");

const AppleAppStoreStatsViewer = require("./lib/AppleAppStoreStatsViewer");
const resolver = require("./lib/resolver");
const { aggregateOverviews, matchAndPairApps, getNormalizedPairings, correlateReleases, calculateRetentionBenchmarks, weekdayAverages, linearForecast, fillContinuousDailyTrends, aggregateSalesReports } = require("./lib/metrics");
const { ensureDirectoriesAndTemplates } = require("./lib/init");
const asoRouter = require("./routes/aso");
const { sendNtfyNotification, sendWebhookNotification, sendTelegramNotification, syncNtfyTopicMessages, clearNotifications, markNotificationsRead } = require("./lib/notifier");
const { checkAndNotifyStats, startPeriodicScheduler, getSchedulerStatus, checkNegativeReviewAlerts } = require("./lib/scheduler");
const { calculateAppHealthScore } = require("./lib/healthScore");
const { recordCampaignClick } = require("./lib/aso/campaignLinks");
const { runNaturalLanguageSql, generateExecutiveBrief } = require("./lib/ai/textToSql");
const { db } = require("./lib/db");
const { queryRatingsHistory, queryEngagementFunnel, queryDimensionSeries, formatDimensionSeriesRows } = require("./lib/db/read");
const { PackageUtils } = require("./lib/PackageUtils");
const { DEFAULT_GITHUB_REPOS, getTrackedReposSummary, getRepoHistory, pollAllConfiguredRepos, fetchGitHubStats, parseGitHubUrl } = require("./lib/githubTracker");

const execFileAsync = util.promisify(execFile);
const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || "7d";

const app = express();
const PORT = process.env.PORT || 3000;

ensureDirectoriesAndTemplates(DATA_DIR);

app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", "data:", "https:"],
      connectSrc: ["'self'", "https:"],
      upgradeInsecureRequests: null
    }
  }
}));
app.use(cors({
  origin: process.env.ALLOWED_ORIGINS ? process.env.ALLOWED_ORIGINS.split(",") : false,
  methods: ["GET", "POST", "PUT", "DELETE"]
}));
app.use(express.json({ limit: "10mb" }));

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 100,
  message: { error: "Too many requests from this IP, please try again after 15 minutes" }
});
app.use('/api/auth', authLimiter);

// --- Authentication & Multi-Tenant Team Logic (v2.0.0) ---

app.get("/api/auth/status", (req, res) => {
  res.json({ setupRequired: !isPasswordSet() });
});

app.post("/api/auth/setup", (req, res) => {
  if (isPasswordSet()) return res.status(400).json({ error: "Setup already completed" });
  const { password, username = 'admin' } = req.body;
  if (!password || password.length < 6) return res.status(400).json({ error: "Password must be at least 6 characters" });
  const salt = bcrypt.genSaltSync(10);
  const hash = bcrypt.hashSync(password, salt);
  fs.writeFileSync(PASSWORD_FILE, hash);

  if (db) {
    try {
      db.prepare(`
        INSERT INTO users (username, password_hash, role, team_name, created_at)
        VALUES (?, ?, 'admin', 'Default', datetime('now'))
        ON CONFLICT(username) DO UPDATE SET password_hash = excluded.password_hash
      `).run(username.trim(), hash);
    } catch (e) {
      console.warn('[Auth Setup] Could not insert default admin user in DB:', e.message);
    }
  }

  res.json({ success: true });
});

app.post("/api/auth/login", (req, res) => {
  const { password, username } = req.body || {};
  if (!password) return res.status(400).json({ error: "Password is required" });

  // 1. Team user database authentication (v2.0.0)
  if (username && db) {
    try {
      const user = db.prepare('SELECT * FROM users WHERE username = ?').get(String(username).trim());
      if (user && bcrypt.compareSync(password, user.password_hash)) {
        const token = jwt.sign({ username: user.username, role: user.role, team: user.team_name, userId: user.id }, JWT_SECRET, { expiresIn: JWT_EXPIRES_IN });
        return res.json({ token, user: { username: user.username, role: user.role, team: user.team_name } });
      }
      return res.status(401).json({ error: "Invalid username or password" });
    } catch (err) {
      console.error('[Auth] Database auth error:', err);
    }
  }

  // 2. Legacy / Admin password fallback
  let storedHash = process.env.ADMIN_PASSWORD;
  if (!storedHash && fs.existsSync(PASSWORD_FILE)) storedHash = fs.readFileSync(PASSWORD_FILE, "utf8").trim();
  if (!storedHash) return res.status(400).json({ error: "Password not set up yet. Please complete initial setup." });
  if (bcrypt.compareSync(password, storedHash)) {
    const token = jwt.sign({ username: username || "admin", role: "admin", team: "Default" }, JWT_SECRET, { expiresIn: JWT_EXPIRES_IN });
    res.json({ token, user: { username: username || "admin", role: "admin", team: "Default" } });
  } else {
    res.status(401).json({ error: "Invalid password" });
  }
});

app.get("/api/auth/me", authenticate, (req, res) => {
  res.json({
    user: req.user || { role: "admin", username: "admin", team: "Default" }
  });
});

// --- Multi-Tenant Team Management (v2.0.0) ---
app.get("/api/team/members", authenticate, (req, res) => {
  if (!db) {
    return res.json({ members: [{ id: 1, username: 'admin', role: 'admin', team_name: 'Default', created_at: new Date().toISOString() }] });
  }
  try {
    const members = db.prepare('SELECT id, username, role, team_name, created_at FROM users ORDER BY created_at ASC').all();
    res.json({ members });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/team/members", authenticate, requireAdmin, (req, res) => {
  const { username, password, role = 'viewer', team_name = 'Default' } = req.body || {};
  if (!username || !password || password.length < 6) {
    return res.status(400).json({ error: "Username and password (min 6 chars) are required" });
  }
  if (!db) return res.status(500).json({ error: "Database unavailable" });

  try {
    const salt = bcrypt.genSaltSync(10);
    const hash = bcrypt.hashSync(password, salt);
    db.prepare(`
      INSERT INTO users (username, password_hash, role, team_name, created_at)
      VALUES (?, ?, ?, ?, datetime('now'))
    `).run(username.trim(), hash, role, team_name);

    const user = db.prepare('SELECT id, username, role, team_name, created_at FROM users WHERE username = ?').get(username.trim());
    res.json({ success: true, user });
  } catch (err) {
    res.status(400).json({ error: err.message.includes('UNIQUE') ? 'Username already exists' : err.message });
  }
});

app.delete("/api/team/members/:id", authenticate, requireAdmin, (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!db || !id) return res.status(400).json({ error: "Valid user ID required" });

  try {
    db.prepare('DELETE FROM users WHERE id = ?').run(id);
    res.json({ success: true, id });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// --- Native App Store Connect API Token Status & Diagnostics (v2.0.0) ---
app.get("/api/apple/token-status", authenticate, async (req, res) => {
  const baseConfig = getBaseConfig();
  if (!baseConfig) return res.status(400).json({ success: false, error: "No config found" });

  try {
    const viewer = buildAppleViewer(baseConfig);
    const token = viewer.generateToken(true);
    const now = Math.floor(Date.now() / 1000);
    const expiresIn = Math.max(0, viewer.tokenExpiry - now);

    let connectionOk = false;
    let appleError = null;
    let appCount = 0;
    try {
      const response = await axios.get("https://api.appstoreconnect.apple.com/v1/apps?limit=1", {
        headers: { Authorization: `Bearer ${token}` },
        timeout: 8000
      });
      connectionOk = true;
      appCount = response.data?.meta?.paging?.total || (response.data?.data ? response.data.data.length : 0);
    } catch (err) {
      appleError = err.response ? `HTTP ${err.response.status}: ${JSON.stringify(err.response.data)}` : err.message;
    }

    res.json({
      success: true,
      configured: true,
      issuerId: viewer.issuerId,
      keyId: viewer.keyId,
      hasPrivateKey: Boolean(viewer.privateKey),
      expiresInSeconds: expiresIn,
      liveConnection: connectionOk,
      appCount,
      appleError,
      message: connectionOk
        ? "Native ES256 JWT generated and verified with App Store Connect API v1."
        : `Token generated, but Apple API returned: ${appleError}`
    });
  } catch (err) {
    res.json({ success: false, configured: false, error: err.message });
  }
});

// --- Manual Negative Review Scan Endpoint (v1.6.0) ---
app.post("/api/aso/reviews/scan-negative", authenticate, async (req, res) => {
  const { packageName, platform = 'play', displayName } = req.body || {};
  if (!packageName) return res.status(400).json({ error: "packageName is required" });

  try {
    const baseConfig = getBaseConfig() || {};
    const alerted = await checkNegativeReviewAlerts({
      pkgId: packageName,
      platform,
      displayName: displayName || packageName,
      baseConfig
    });

    res.json({
      success: true,
      packageName,
      platform,
      newAlertsCount: alerted.length,
      alertedReviewIds: alerted
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// --- Net Proceeds & IAP Revenue Analytics (v1.6.0) ---
app.get("/api/analytics/revenue", authenticate, (req, res) => {
  const appleSalesDir = path.join(DATA_DIR, 'download_stats', 'apple');
  const { sku, startDate, endDate } = req.query;
  const data = aggregateSalesReports(appleSalesDir, { sku, startDate, endDate });
  res.json(data);
});

// --- Ratings & Star Distribution History ---
app.get("/api/analytics/ratings", authenticate, async (req, res) => {
  try {
    const { packageName, platform = 'google', startDate, endDate } = req.query;
    if (!packageName || packageName === 'all') {
      return res.json({ daily: [], summary: { averageRating: 0, totalRatings: 0, distribution: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 } }, negativeAlertsCount: 0 });
    }

    const dbResult = queryRatingsHistory({ packageName, platform, startDate, endDate });
    if (dbResult.daily.length > 0) {
      return res.json(dbResult);
    }

    // Fallback to cached ratings_overview_*.csv files on disk
    const pkgDir = path.join(DATA_DIR, 'download_stats', packageName);
    if (!fs.existsSync(pkgDir)) {
      return res.json(dbResult);
    }

    const pkgUtils = new PackageUtils();
    const ratingFiles = fs.readdirSync(pkgDir).filter(f => f.startsWith('ratings') && f.endsWith('.csv')).sort();
    let allRatings = [];
    for (const f of ratingFiles) {
      try {
        const parsed = await pkgUtils.getRatingTrends(path.join(pkgDir, f), startDate, endDate);
        allRatings = allRatings.concat(parsed);
      } catch { /* skip malformed file */ }
    }

    allRatings.sort((a, b) => a.date.localeCompare(b.date));
    const latest = allRatings[allRatings.length - 1];
    const dist = latest?.ratingsDistribution || { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    const totalRatings = (dist[1] || 0) + (dist[2] || 0) + (dist[3] || 0) + (dist[4] || 0) + (dist[5] || 0);

    return res.json({
      daily: allRatings,
      summary: {
        averageRating: latest?.totalAvgRating || 0,
        totalRatings,
        distribution: dist
      },
      negativeAlertsCount: dbResult.negativeAlertsCount || 0
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// --- Apple Engagement Funnel & Acquisition Sources ---
app.get("/api/analytics/funnel", authenticate, (req, res) => {
  try {
    const { packageName, startDate, endDate } = req.query;
    const data = queryEngagementFunnel({ packageName, startDate, endDate });
    res.json(data);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// --- Time-Series Dimension Breakdown (e.g., Version Adoption) ---
app.get("/api/analytics/dimension-series", authenticate, async (req, res) => {
  try {
    const { packageName, platform = 'google', dimension = 'app_version', startDate, endDate, limit = '6' } = req.query;
    if (!packageName || packageName === 'all') {
      return res.json({ dates: [], series: [] });
    }

    const parsedLimit = Math.min(12, Math.max(2, parseInt(limit, 10) || 6));
    const dbSeries = queryDimensionSeries({ packageName, platform, dimension, startDate, endDate, limit: parsedLimit });
    if (dbSeries.dates.length > 0) {
      return res.json(dbSeries);
    }

    const pkgDir = path.join(DATA_DIR, 'download_stats', packageName);
    if (!fs.existsSync(pkgDir)) {
      return res.json({ dates: [], series: [] });
    }

    const pkgUtils = new PackageUtils();
    const files = fs.readdirSync(pkgDir).filter(f => f.startsWith(`${dimension}_`) && f.endsWith('.csv')).sort();
    let flatRows = [];
    for (const f of files) {
      try {
        const parsed = await pkgUtils.parseDimensionSeriesFile(path.join(pkgDir, f), startDate, endDate);
        flatRows = flatRows.concat(parsed);
      } catch { /* skip malformed file */ }
    }

    res.json(formatDimensionSeriesRows(flatRows, parsedLimit));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get("/api/status", (req, res) => res.json({ status: "healthy", timestamp: new Date().toISOString() }));
app.get("/healthz", (req, res) => res.json({ status: "ok", version: require("./package.json").version || "1.0.0", uptime: Math.round(process.uptime()), dbOpen: true }));
app.get("/mcp.js", (req, res) => res.type("application/javascript").sendFile(path.join(__dirname, "mcp.js")));

const APPRANKLY_GITHUB_REPO = "zmsp/AppRankly";
const CHANGELOG_CACHE_TTL_MS = 15 * 60 * 1000;
let changelogCache = { releases: null, fetchedAt: 0 };

function normalizeGitHubReleases(items) {
  if (!Array.isArray(items)) return [];
  return items
    .filter(r => r && !r.draft)
    .map(r => ({
      id: r.id,
      tag: r.tag_name || "",
      name: r.name || r.tag_name || "Release",
      body: r.body || "",
      publishedAt: r.published_at || r.created_at || null,
      url: r.html_url || `https://github.com/${APPRANKLY_GITHUB_REPO}/releases`,
      prerelease: Boolean(r.prerelease),
    }));
}

app.get("/api/changelog", async (req, res) => {
  const currentVersion = require("./package.json").version || "1.0.0";
  const repoUrl = `https://github.com/${APPRANKLY_GITHUB_REPO}`;
  const forceRefresh = req.query.refresh === "1" || req.query.refresh === "true";
  const now = Date.now();

  if (!forceRefresh && changelogCache.releases && (now - changelogCache.fetchedAt < CHANGELOG_CACHE_TTL_MS)) {
    return res.json({
      currentVersion,
      repoUrl,
      releases: changelogCache.releases,
      cached: true,
    });
  }

  try {
    const response = await fetch(`https://api.github.com/repos/${APPRANKLY_GITHUB_REPO}/releases?per_page=15`, {
      headers: {
        "User-Agent": "AppRankly",
        "Accept": "application/vnd.github+json",
      },
      signal: AbortSignal.timeout(8000),
    });

    if (!response.ok) {
      throw new Error(`GitHub API responded with HTTP ${response.status}`);
    }

    const raw = await response.json();
    const releases = normalizeGitHubReleases(raw);
    changelogCache = { releases, fetchedAt: now };

    return res.json({
      currentVersion,
      repoUrl,
      releases,
      cached: false,
    });
  } catch (err) {
    if (changelogCache.releases) {
      return res.json({
        currentVersion,
        repoUrl,
        releases: changelogCache.releases,
        cached: true,
        stale: true,
      });
    }
    return res.json({
      currentVersion,
      repoUrl,
      releases: [],
      error: err.message || "Failed to fetch changelog from GitHub",
    });
  }
});

// --- Public Smart Redirect for Campaign Attribution Links ---
app.get("/l/:slug", (req, res) => {
  try {
    const link = recordCampaignClick(req.params.slug);
    if (!link) {
      return res.status(404).send("Campaign attribution link not found");
    }

    const ua = (req.headers["user-agent"] || "").toLowerCase();
    const isIos = /iphone|ipad|ipod/.test(ua);
    const isAndroid = /android/.test(ua);

    if (isIos && link.apple_url) {
      return res.redirect(link.apple_url);
    }
    if (isAndroid && link.play_url) {
      return res.redirect(link.play_url);
    }

    const destination = link.platform === "apple"
      ? (link.apple_url || link.play_url)
      : (link.play_url || link.apple_url);

    if (destination) {
      return res.redirect(destination);
    }

    res.status(404).send("No active store target configured for this campaign");
  } catch (err) {
    res.status(500).send("Redirect error: " + err.message);
  }
});

// --- Public SVG Badge Endpoint (Shields.io Compatible) ---
function generateBadgeSvg(label, value, color = '#3b82f6') {
  const safeLabel = String(label).replace(/[<>&"']/g, '');
  const safeVal = String(value).replace(/[<>&"']/g, '');
  const charWidth = 7.2;
  const labelWidth = Math.round(Math.max(safeLabel.length * charWidth + 14, 52));
  const valueWidth = Math.round(Math.max(safeVal.length * charWidth + 14, 52));
  const totalWidth = labelWidth + valueWidth;
  const height = 20;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${totalWidth}" height="${height}" role="img" aria-label="${safeLabel}: ${safeVal}">
  <linearGradient id="s" x2="0" y2="100%">
    <stop offset="0" stop-color="#bbb" stop-opacity=".1"/>
    <stop offset="1" stop-opacity=".1"/>
  </linearGradient>
  <clipPath id="r">
    <rect width="${totalWidth}" height="${height}" rx="3" fill="#fff"/>
  </clipPath>
  <g clip-path="url(#r)">
    <rect width="${labelWidth}" height="${height}" fill="#27272a"/>
    <rect x="${labelWidth}" width="${valueWidth}" height="${height}" fill="${color}"/>
    <rect width="${totalWidth}" height="${height}" fill="url(#s)"/>
  </g>
  <g fill="#fff" text-anchor="middle" font-family="Verdana,Geneva,DejaVu Sans,sans-serif" text-rendering="geometricPrecision" font-size="11">
    <text aria-hidden="true" x="${labelWidth / 2}" y="15" fill="#010101" fill-opacity=".3">${safeLabel}</text>
    <text x="${labelWidth / 2}" y="14">${safeLabel}</text>
    <text aria-hidden="true" x="${labelWidth + valueWidth / 2}" y="15" fill="#010101" fill-opacity=".3">${safeVal}</text>
    <text x="${labelWidth + valueWidth / 2}" y="14">${safeVal}</text>
  </g>
</svg>`;
}

app.get("/api/badge/:platform/:packageName/:metric", async (req, res) => {
  try {
    const rawMetric = (req.params.metric || '').replace(/\.svg$/, '').toLowerCase();
    const platform = (req.params.platform || '').toLowerCase();
    const packageName = req.params.packageName;
    const isApple = platform === 'apple' || platform === 'ios';

    const data = isApple ? await getScrapedAppleStoreData(packageName) : await getScrapedPlayStoreData(packageName);

    let label = isApple ? 'App Store' : 'Google Play';
    let value = 'unknown';
    let color = '#3b82f6';

    if (!data) {
      value = 'not found';
      color = '#64748b';
    } else if (rawMetric === 'rating' || rawMetric === 'score') {
      label = isApple ? 'App Store' : 'Google Play';
      const numScore = data.score ? Number(data.score).toFixed(1) : (data.scoreText || 'N/A');
      value = `${numScore} ★`;
      color = Number(data.score || 0) >= 4.5 ? '#10b981' : Number(data.score || 0) >= 4.0 ? '#f59e0b' : '#ef4444';
    } else if (rawMetric === 'installs') {
      label = 'installs';
      value = data.installs || (data.minInstalls ? `${data.minInstalls.toLocaleString()}+` : 'N/A');
      color = '#3b82f6';
    } else if (rawMetric === 'version') {
      label = 'version';
      value = data.version ? `v${data.version}` : 'latest';
      color = '#10b981';
    } else if (rawMetric === 'reviews' || rawMetric === 'ratings') {
      label = 'ratings';
      value = `${(data.ratings || data.reviews || 0).toLocaleString()}`;
      color = '#8b5cf6';
    } else {
      label = rawMetric;
      value = 'available';
      color = '#06b6d4';
    }

    const svg = generateBadgeSvg(label, value, color);
    res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    return res.send(svg);
  } catch (err) {
    const svg = generateBadgeSvg('badge', 'error', '#ef4444');
    res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
    return res.status(200).send(svg);
  }
});

app.use('/api', authenticate, asoRouter);

// --- Protected Endpoints ---

app.post("/api/store-details", authenticate, async (req, res) => {
  const { packageName, platform, cacheOnly } = req.body;
  if (!packageName) return res.status(400).json({ error: "packageName is required" });
  const isApple = platform === "apple" || platform === "ios";
  const CACHE_FILE = isApple ? APPSTORE_CACHE_FILE : PLAYSTORE_CACHE_FILE;

  let cache = {};
  try { if (fs.existsSync(CACHE_FILE)) cache = JSON.parse(fs.readFileSync(CACHE_FILE, "utf8")); } catch (e) { }

  const cached = cache[packageName];
  if (cacheOnly) return res.json(cached?.data || null);

  let scraped = isApple ? await getScrapedAppleStoreData(packageName) : await getScrapedPlayStoreData(packageName);
  if (!scraped && !platform) scraped = await getScrapedAppleStoreData(packageName);
  if (!scraped) return res.status(404).json({ error: "Failed to scrape store details" });
  res.json({ ...scraped, isCached: false });
});


app.get("/api/integrations/status", authenticate, (req, res) => {
  const baseConfig = getBaseConfig();
  res.json({
    google: { connected: !!(baseConfig?.keyJson || baseConfig?.keyFilePath), bucketName: baseConfig?.bucketName || null },
    apple: { connected: !!(baseConfig?.keyFilePath_apple && baseConfig?.appleIssuerId && baseConfig?.appleKeyId), issuerId: baseConfig?.appleIssuerId || null, keyId: baseConfig?.appleKeyId || null }
  });
});

app.get("/api/config", authenticate, (req, res) => {
  const activePath = getActualConfigPath();
  if (!fs.existsSync(activePath)) return res.status(404).json({ error: "Config file not found" });
  try { res.json({ config: JSON.parse(fs.readFileSync(activePath, "utf8")), path: activePath }); } catch (err) { res.status(500).json({ error: "Failed to read config", details: err.message }); }
});

app.put("/api/config", authenticate, (req, res) => {
  const activePath = getActualConfigPath();
  const { config } = req.body;
  if (!config) return res.status(400).json({ error: "config body is required" });
  try {
    if (fs.existsSync(activePath)) fs.writeFileSync(activePath + ".bak", fs.readFileSync(activePath));
    fs.writeFileSync(activePath, JSON.stringify(config, null, 2), "utf8");
    invalidateConfigCache();
    res.json({ success: true, path: activePath });
  } catch (err) { res.status(500).json({ error: "Failed to write config", details: err.message }); }
});

app.post("/api/notes/ai-chat", authenticate, async (req, res) => {
  const { noteTitle, noteContent, messages = [], provider, model } = req.body;
  if (!messages?.length) return res.status(400).json({ error: "Messages array is required" });
  const lastUserMsg = messages[messages.length - 1]?.content || "";
  try {
    const aiModule = require("./lib/ai");
    const aiResponse = await aiModule.generateJSON({
      provider: provider || undefined, customModel: model || undefined,
      system: "You are an expert App Store analyst named 'Rankly'. BE EXTREMELY CONCISE.",
      prompt: `=== USER SESSION CONTEXT ===\n${noteTitle || 'General Session'}\n\n=== ACTIVE CONTENT ===\n\`\`\`markdown\n${(noteContent || '').slice(0, 4000)}\n\`\`\`\n\nUser: "${lastUserMsg}"`,
      maxTokens: 1024,
      schema: { type: "object", properties: { reply: { type: "string" } }, required: ["reply"] }
    });
    res.json({ reply: aiResponse.data?.reply || "I'm sorry, I couldn't generate a response." });
  } catch (err) { res.json({ reply: `Note Assistant: Error contacting AI service (${err.message}).` }); }
});

// --- AskRankly 2.0: Autonomous Text-to-SQL Analyst ---
app.post("/api/ai/ask-sql", authenticate, async (req, res) => {
  const { question, provider, model } = req.body;
  if (!question || !String(question).trim()) {
    return res.status(400).json({ success: false, error: "Question is required" });
  }
  try {
    const result = await runNaturalLanguageSql({
      question: String(question),
      provider,
      model
    });
    res.json(result);
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// --- AskRankly Portfolio Executive Digest ---
app.get("/api/ai/executive-brief", authenticate, async (req, res) => {
  try {
    const brief = await generateExecutiveBrief();
    res.json({ success: true, ...brief });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post("/api/test/apple", authenticate, async (req, res) => {
  const baseConfig = getBaseConfig();
  if (!baseConfig) return res.status(400).json({ success: false, error: "No config found" });
  try {
    let apps = await buildAppleViewer(baseConfig).listPackages();
    const ignoredSet = getIgnoredSet(baseConfig);
    apps = apps.filter(a => !isIgnored(a, ignoredSet));
    res.json({ success: true, appCount: apps.length, apps: apps.slice(0, 5).map(a => ({ name: a.name, bundleId: a.bundleId || a.packageName })) });
  } catch (err) { res.json({ success: false, error: err.message }); }
});

app.post("/api/test/google", authenticate, async (req, res) => {
  const baseConfig = getBaseConfig();
  if (!baseConfig) return res.status(400).json({ success: false, error: "No config found" });
  try {
    let pkgs = await buildGoogleViewer(baseConfig, 'dummy').listPackages();
    const ignoredSet = getIgnoredSet(baseConfig);
    pkgs = pkgs.filter(p => !isIgnored(p, ignoredSet));
    res.json({ success: true, appCount: pkgs.length, apps: pkgs.slice(0, 5).map(p => ({ name: p.name, packageName: p.packageName })) });
  } catch (err) { res.json({ success: false, error: err.message }); }
});

app.post("/api/test/ai", authenticate, async (req, res) => {
  const { provider, model, apiKey } = req.body || {};
  try {
    const response = await require("./lib/ai").generateJSON({ system: "Reply status ok.", prompt: "Ping", schema: { type: "object", properties: { status: { type: "string" } }, required: ["status"] }, provider, customModel: model, customApiKey: apiKey, maxTokens: 10 });
    res.json({ success: true, provider: response.provider, model: response.model, usage: response.usage });
  } catch (err) { res.json({ success: false, error: err.message }); }
});

app.post("/api/test/git", authenticate, async (req, res) => {
  const { remoteUrl, branch, username, password } = req.body || {};
  const baseConfig = getBaseConfig() || {};
  const gitConfig = baseConfig.gitNotes || baseConfig.git || {};
  const targetUrl = remoteUrl || gitConfig.remoteUrl || process.env.GIT_REMOTE_URL || '';
  const targetBranch = branch || gitConfig.branch || process.env.GIT_NOTES_BRANCH || 'main';
  const targetUser = username || gitConfig.username || process.env.GIT_USERNAME || '';
  const targetPass = password || gitConfig.password || process.env.GIT_PASSWORD || process.env.GIT_TOKEN || '';
  if (!targetUrl) return res.json({ success: false, error: "Git Remote URL is empty." });
  await ensureGitNotesRepo();
  let authRemote = targetUrl;
  if (targetUser && targetPass && (authRemote.startsWith('https://') || authRemote.startsWith('http://'))) {
    const protocol = authRemote.startsWith('https://') ? 'https://' : 'http://';
    authRemote = `${protocol}${encodeURIComponent(targetUser)}:${encodeURIComponent(targetPass)}@${authRemote.replace(protocol, '')}`;
  }
  try {
    // Security: Use execFile to prevent command injection
    const { stdout } = await execFileAsync('git', ['ls-remote', authRemote, targetBranch], { cwd: NOTES_DIR, encoding: 'utf8', timeout: 15000 });
    res.json({ success: true, message: `Connected to branch "${targetBranch}".`, output: stdout.trim().split('\n')[0] });
  } catch (err) {
    const message = (err.message || '').replace(/:[^@:]+@/g, ':***@');
    res.json({ success: false, error: `Failed: ${message}` });
  }
});

app.post("/api/test/github", authenticate, async (req, res) => {
  try {
    const { url, token } = req.body || {};
    if (!url) return res.json({ success: false, error: "Repository URL is required" });
    const baseConfig = getBaseConfig() || {};
    const authToken = token || baseConfig.githubToken || baseConfig.gitNotes?.password || null;
    const stats = await fetchGitHubStats(url, { token: authToken });
    res.json({
      success: true,
      message: `Verified GitHub repo "${stats.fullName}". Stars: ${stats.stars}, Downloads: ${stats.totalDownloads}`,
      stats
    });
  } catch (err) {
    res.json({ success: false, error: err.message });
  }
});

app.get("/api/github/repos", authenticate, (req, res) => {
  try {
    const days = parseInt(req.query.days, 10) || 30;
    const repos = getTrackedReposSummary({ getBaseConfig, DATA_DIR, db, days });
    res.json({ success: true, repos });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

function updateGitHubReposConfig(mutator) {
  const activePath = getActualConfigPath();
  if (!fs.existsSync(activePath)) {
    throw new Error("Config file not found");
  }
  const raw = fs.readFileSync(activePath, "utf8");
  const config = JSON.parse(raw);
  const target = Array.isArray(config) ? (config[0] = config[0] || {}) : config;
  const current = Array.isArray(target.githubRepos) ? target.githubRepos : [...DEFAULT_GITHUB_REPOS];
  target.githubRepos = mutator(current);
  fs.writeFileSync(activePath + ".bak", raw);
  fs.writeFileSync(activePath, JSON.stringify(config, null, 2), "utf8");
  invalidateConfigCache();
  return target.githubRepos;
}

app.post("/api/github/repos", authenticate, async (req, res) => {
  try {
    const { url } = req.body || {};
    const parsed = parseGitHubUrl(url);
    if (!parsed) {
      return res.status(400).json({ success: false, error: "Valid GitHub repository or package URL is required" });
    }
    const canonical = parsed.canonicalUrl;
    let added = false;
    updateGitHubReposConfig((list) => {
      const exists = list.some((item) => {
        const itemUrl = typeof item === "string" ? item : item?.url;
        return parseGitHubUrl(itemUrl)?.canonicalUrl === canonical;
      });
      if (exists) return list;
      added = true;
      return [...list, canonical];
    });
    if (added) {
      await pollAllConfiguredRepos({ getBaseConfig, DATA_DIR, db, force: false });
    }
    res.json({ success: true, url: canonical, added });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.delete("/api/github/repos", authenticate, (req, res) => {
  try {
    const url = req.body?.url || req.query?.url;
    if (!url) {
      return res.status(400).json({ success: false, error: "url is required" });
    }
    const targetCanonical = parseGitHubUrl(url)?.canonicalUrl || String(url).trim();
    updateGitHubReposConfig((list) =>
      list.filter((item) => {
        const itemUrl = typeof item === "string" ? item : item?.url;
        const itemCanonical = parseGitHubUrl(itemUrl)?.canonicalUrl || String(itemUrl || "").trim();
        return itemCanonical !== targetCanonical;
      })
    );
    res.json({ success: true, url: targetCanonical });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get("/api/github/history", authenticate, (req, res) => {
  try {
    const { url } = req.query;
    if (!url) return res.status(400).json({ error: "url query parameter is required" });
    const days = parseInt(req.query.days, 10) || 30;
    const history = getRepoHistory(url, { db, dataDir: DATA_DIR, days });
    res.json({ success: true, url, history });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post("/api/github/poll", authenticate, async (req, res) => {
  try {
    const { force = true } = req.body || {};
    const result = await pollAllConfiguredRepos({
      getBaseConfig,
      DATA_DIR,
      db,
      force: Boolean(force)
    });
    res.json(result);
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get("/api/cache-stats", authenticate, (req, res) => res.json(resolver.getMetrics()));

async function buildProjectsList(baseConfig, { forceIcons = false } = {}) {
  const ignoredSet = getIgnoredSet(baseConfig);
  const list = [];

  try {
    let packages = await buildGoogleViewer(baseConfig, 'dummy').listPackages();
    packages = packages.filter(p => !isIgnored(p, ignoredSet));
    const resolvedGoogle = await Promise.all(packages.map(async (p, idx) => {
      const meta = baseConfig.appMetadata?.[p.packageName] || {};
      let cached = getCachedStoreData(p.packageName, 'google');
      const hasIcon = Boolean(meta.iconUrl || cached?.iconUrl || cached?.icon);
      if (forceIcons || !hasIcon) {
        try {
          const scraped = await getScrapedPlayStoreData(p.packageName, { force: forceIcons || (cached && !hasIcon) });
          if (scraped) cached = scraped;
        } catch { /* fallback below */ }
      }
      return {
        index: `g-${idx}`,
        name: meta.displayName || cached?.title || p.name,
        platform: 'google',
        packageName: p.packageName,
        storeUrl: meta.storeUrl || cached?.url || `https://play.google.com/store/apps/details?id=${p.packageName}`,
        iconUrl: meta.iconUrl || cached?.iconUrl || cached?.icon || '',
        hasKey: true
      };
    }));
    list.push(...resolvedGoogle);
  } catch (e) { }

  if (baseConfig.keyFilePath_apple) {
    try {
      let apps = await buildAppleViewer(baseConfig).listPackages();
      apps = apps.filter(a => !isIgnored(a, ignoredSet));
      const resolvedApple = await Promise.all(apps.map(async (a, idx) => {
        const primaryId = a.bundleId || a.packageName;
        const meta = baseConfig.appMetadata?.[primaryId] || (a.appId ? baseConfig.appMetadata?.[a.appId] : null) || {};
        let cached = getCachedStoreData(primaryId, 'apple') || (a.appId ? getCachedStoreData(a.appId, 'apple') : null);
        const hasIcon = Boolean(meta.iconUrl || cached?.iconUrl || cached?.icon);
        if (forceIcons || !hasIcon) {
          try {
            let scraped = primaryId ? await getScrapedAppleStoreData(primaryId, { force: forceIcons || (cached && !hasIcon) }) : null;
            if ((!scraped || !(scraped.iconUrl || scraped.icon)) && a.appId) {
              scraped = await getScrapedAppleStoreData(String(a.appId), { force: forceIcons || (cached && !hasIcon) });
            }
            if (scraped) cached = scraped;
          } catch { /* fallback below */ }
        }
        const adamId = a.appId || a.adamId || cached?.adamId;
        return {
          index: `a-${idx}`,
          name: meta.displayName || cached?.title || cached?.trackName || `${a.name} (App Store)`,
          platform: 'apple',
          packageName: a.packageName,
          bundleId: a.bundleId,
          adamId: adamId || undefined,
          storeUrl: meta.storeUrl || cached?.url || cached?.trackViewUrl || (adamId ? `https://apps.apple.com/app/id${adamId}` : null),
          iconUrl: meta.iconUrl || cached?.iconUrl || cached?.icon || '',
          hasKey: true
        };
      }));
      list.push(...resolvedApple);
    } catch (e) { }
  }

  return list;
}

app.get("/api/projects", authenticate, async (req, res) => {
  const baseConfig = getBaseConfig();
  if (!baseConfig) return res.json([]);
  const ignoredSet = getIgnoredSet(baseConfig);
  const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
  if (forceRefresh) {
    resolver.clearCache('projects');
    resolver.clearCache('packages');
  }
  const projects = await resolver.resolve('projects', {}, () => buildProjectsList(baseConfig, { forceIcons: false }));
  const filteredProjects = projects.filter(p => !isIgnored(p, ignoredSet));
  if (req.query.format === 'object') {
    const pairings = matchAndPairApps(filteredProjects.filter(p => p.platform === 'google'), filteredProjects.filter(p => p.platform === 'apple'), baseConfig);
    return res.json({ projects: filteredProjects, pairings });
  }
  res.json(filteredProjects);
});

app.post("/api/projects/refresh-icons", authenticate, async (req, res) => {
  const baseConfig = getBaseConfig();
  if (!baseConfig) return res.json({ projects: [], updated: 0 });
  const forceAll = Boolean(req.body?.force);
  resolver.clearCache('projects');
  resolver.clearCache('packages');
  if (forceAll) {
    resolver.clearCache('scrape:google');
    resolver.clearCache('scrape:apple');
  }
  const projects = await buildProjectsList(baseConfig, { forceIcons: forceAll });
  const ignoredSet = getIgnoredSet(baseConfig);
  const filtered = projects.filter(p => !isIgnored(p, ignoredSet));
  res.json({ success: true, count: filtered.length, projects: filtered });
});

app.get("/api/pairings", authenticate, async (req, res) => {
  const baseConfig = getBaseConfig();
  if (!baseConfig) return res.json({ paired: [], unpairedGoogle: [], unpairedApple: [], ignored: [] });
  const rawProjects = await fetchPackagesByPlatform('all', baseConfig);
  res.json(matchAndPairApps(rawProjects.filter(p => p.platform === 'google'), rawProjects.filter(p => p.platform === 'apple'), baseConfig));
});

app.post("/api/pairings/link", authenticate, async (req, res) => {
  const activePath = getActualConfigPath();
  if (!fs.existsSync(activePath)) return res.status(404).json({ error: "Config file not found" });
  const { android = "", ios = "", name = "", unlink = false } = req.body || {};
  const gId = String(android || "").trim();
  const aId = String(ios || "").trim();
  if (!gId && !aId) return res.status(400).json({ error: "android or ios identifier is required" });

  try {
    const rawText = fs.readFileSync(activePath, "utf8");
    const config = JSON.parse(rawText);
    const norm = (v) => String(v || "").trim().toLowerCase();
    const existing = getNormalizedPairings(config);

    let preservedConsoleAppId = null;
    const filtered = [];
    for (const p of existing) {
      const pG = norm(p.googlePackageName);
      const pA = norm(p.appleBundleId);
      const matchesG = gId && pG === norm(gId);
      const matchesA = aId && pA === norm(aId);
      if (unlink ? (gId && aId ? matchesG && matchesA : matchesG || matchesA) : (matchesG || matchesA)) {
        if (!preservedConsoleAppId && p.consoleAppId) preservedConsoleAppId = p.consoleAppId;
        continue;
      }
      const entry = {
        name: p.name || "",
        android: p.googlePackageName || "",
        ios: p.appleBundleId || ""
      };
      if (p.ignore) entry.ignore = true;
      if (p.consoleAppId) entry.consoleAppId = p.consoleAppId;
      filtered.push(entry);
    }

    if (unlink) {
      if (gId && aId) {
        filtered.push({ name: "", android: gId, ios: aId, ignore: true });
      }
    } else if (gId && aId) {
      const nextEntry = { name: String(name || "").trim(), android: gId, ios: aId };
      if (preservedConsoleAppId) nextEntry.consoleAppId = preservedConsoleAppId;
      filtered.push(nextEntry);
    }

    config.combinedApps = filtered;
    for (const alias of ["crossPlatformApps", "pairedApps", "multiPlatformApps", "appPairings", "pairs"]) {
      delete config[alias];
    }
    fs.writeFileSync(activePath + ".bak", rawText);
    fs.writeFileSync(activePath, JSON.stringify(config, null, 2), "utf8");
    invalidateConfigCache();
    resolver.clearCache("projects");

    const baseConfig = getBaseConfig();
    const ignoredSet = getIgnoredSet(baseConfig);
    const projects = await resolver.resolve("projects", {}, () => buildProjectsList(baseConfig, { forceIcons: false }));
    const filteredProjects = projects.filter(p => !isIgnored(p, ignoredSet));
    const pairings = matchAndPairApps(
      filteredProjects.filter(p => p.platform === "google"),
      filteredProjects.filter(p => p.platform === "apple"),
      baseConfig
    );
    res.json({ success: true, combinedApps: filtered, pairings });
  } catch (err) {
    res.status(500).json({ error: "Failed to update app link", details: err.message });
  }
});

app.post("/api/stats", authenticate, async (req, res) => {
  const baseConfig = getBaseConfig();
  const { platform = "google", projectIndex = "all", packageName = "", startDate = "", endDate = "" } = req.body;
  const ignoredSet = getIgnoredSet(baseConfig);
  if (packageName && isIgnored({ packageName, bundleId: packageName }, ignoredSet)) {
    return res.json({ dailyTrends: [], appTrends: {}, ignored: true });
  }
  const releases = getReleasesFromFile();
  const relHash = `${releases.length}_${releases[0]?.id || ''}`;
  const statsData = await resolver.resolve('stats', { platform, projectIndex, packageName, startDate, endDate, rel: relHash }, async () => {
    if (projectIndex === "all") {
      const packages = await fetchPackagesByPlatform(platform === 'all' ? 'all' : platform, baseConfig);
      const results = await Promise.all(packages.map(async pkg => {
        try {
          const stats = await (pkg.platform === 'apple' ? buildAppleViewer(baseConfig, pkg.packageName) : buildGoogleViewer(baseConfig, pkg.packageName)).getAppStats(startDate, endDate);
          return {
            ...stats,
            packageName: pkg.packageName,
            displayName: pkg.name || pkg.packageName,
            name: pkg.name || pkg.packageName,
            platform: pkg.platform || stats?.platform || 'google',
            bundleId: pkg.bundleId || pkg.packageName
          };
        }
        catch (e) { return null; }
      }));
      const valid = results.filter(Boolean);
      if (!valid.length) return { dailyTrends: [], platformTotals: { apple: { totalInstalls: 0 }, google: { totalInstalls: 0 } } };
      const agg = aggregateOverviews(valid);
      agg.dailyTrends = fillContinuousDailyTrends(agg.dailyTrends || [], startDate, endDate);
      agg.weekdayAverages = weekdayAverages(agg.dailyTrends, 'dailyInstalls');
      agg.weekdayUninstallAverages = weekdayAverages(agg.dailyTrends, 'dailyUninstalls');
      agg.linearForecast = linearForecast(agg.dailyTrends.map(t => t.dailyInstalls || 0), 14);
      const { score, alerts, metrics } = calculateAppHealthScore(agg, {});
      return { ...agg, appHealthScore: score, appHealthAlerts: alerts, appHealthMetrics: metrics };
    } else {
      let stats;
      try { stats = await (platform === "apple" ? buildAppleViewer(baseConfig, packageName) : buildGoogleViewer(baseConfig, packageName)).getAppStats(startDate, endDate); }
      catch (e) { stats = { dailyTrends: [], appTrends: {} }; }
      stats.platform = platform;
      stats.dailyTrends = fillContinuousDailyTrends(stats.dailyTrends || [], startDate, endDate);
      stats.retentionBenchmarks = calculateRetentionBenchmarks(stats.dailyTrends);
      stats.releaseCorrelations = correlateReleases(stats.dailyTrends, releases, packageName, platform);
      stats.weekdayAverages = weekdayAverages(stats.dailyTrends, 'dailyInstalls');
      stats.weekdayUninstallAverages = weekdayAverages(stats.dailyTrends, 'dailyUninstalls');
      stats.linearForecast = linearForecast(stats.dailyTrends.map(t => t.dailyInstalls || 0), 14);
      const metadata = baseConfig.appMetadata?.[packageName] || {};
      const { score, alerts, metrics } = calculateAppHealthScore(stats, metadata);
      return { ...stats, appHealthScore: score, appHealthAlerts: alerts, appHealthMetrics: metrics, appMetadata: metadata };
    }
  });
  res.json(statsData);
});

app.post("/api/dimension", authenticate, async (req, res) => {
  const { dimension, projectIndex = "all", packageName = "", startDate = "", endDate = "", platform = "google" } = req.body;
  const baseConfig = getBaseConfig();
  const ignoredSet = getIgnoredSet(baseConfig);
  if (packageName && isIgnored({ packageName, bundleId: packageName }, ignoredSet)) {
    return res.json([]);
  }
  const dimensionData = await resolver.resolve('dimension', { dimension, platform, projectIndex, packageName, startDate, endDate }, async () => {
    if (projectIndex === "all" || platform === "all") {
      const packages = await fetchPackagesByPlatform(platform === 'all' ? 'all' : platform, baseConfig);
      const results = await Promise.all(packages.map(async pkg => {
        try { return await (pkg.platform === 'apple' ? buildAppleViewer(baseConfig, pkg.packageName) : buildGoogleViewer(baseConfig, pkg.packageName)).getDimensionStats(dimension, startDate, endDate); }
        catch (e) { return null; }
      }));
      const merged = new Map();
      results.filter(Boolean).forEach(list => list.forEach(item => {
        const label = item.label || item.key || 'Unknown';
        if (!merged.has(label)) merged.set(label, { label, key: label, totalInstalls: 0, activeDevices: 0, dailyUserInstalls: 0, installs: 0 });
        const c = merged.get(label);
        c.totalInstalls += (item.totalInstalls || item.installs || 0);
        c.installs += (item.totalInstalls || item.installs || 0);
        c.activeDevices += (item.activeDevices || 0);
        c.dailyUserInstalls += (item.dailyUserInstalls || 0);
      }));
      const agg = Array.from(merged.values());
      const total = agg.reduce((s, d) => s + d.totalInstalls, 0);
      agg.forEach(d => d.percentage = total > 0 ? ((d.totalInstalls / total) * 100).toFixed(1) : '0');
      return agg.sort((a, b) => b.totalInstalls - a.totalInstalls);
    } else {
      try { return await (platform === 'apple' ? buildAppleViewer(baseConfig, packageName) : buildGoogleViewer(baseConfig, packageName)).getDimensionStats(dimension, startDate, endDate); }
      catch (e) { return []; }
    }
  });
  res.json(dimensionData);
});

app.get("/api/releases", authenticate, (req, res) => res.json(getReleasesFromFile()));
app.post("/api/releases", authenticate, (req, res) => {
  const { version, platform, packageName, date, notes, releaseDate, source } = req.body;
  const targetDate = date || releaseDate;
  if (!version || !platform || !targetDate) return res.status(400).json({ error: "Missing required fields" });
  const releases = getReleasesFromFile();
  const newRel = { id: req.body.id || `rel_${Date.now()}`, version, platform, packageName: packageName || 'all', date: targetDate, releaseDate: targetDate, notes: notes || '', source: source || 'manual' };
  releases.push(newRel);
  releases.sort((a, b) => new Date(b.date) - new Date(a.date));
  saveReleasesToFile(releases);
  res.json({ success: true, release: newRel });
});

app.put("/api/releases/:id", authenticate, (req, res) => {
  const releases = getReleasesFromFile();
  const idx = releases.findIndex(r => String(r.id) === String(req.params.id));
  if (idx === -1) return res.status(404).json({ error: "Not found" });
  releases[idx] = { ...releases[idx], ...req.body, updatedAt: new Date().toISOString() };
  releases.sort((a, b) => new Date(b.date) - new Date(a.date));
  saveReleasesToFile(releases);
  res.json({ success: true, release: releases[idx] });
});

app.delete("/api/releases/:id", authenticate, (req, res) => {
  let releases = getReleasesFromFile();
  const initial = releases.length;
  releases = releases.filter(r => String(r.id) !== String(req.params.id));
  if (releases.length === initial) return res.status(404).json({ error: "Not found" });
  saveReleasesToFile(releases);
  res.json({ success: true });
});

app.get("/api/notes", authenticate, async (req, res) => {
  let notes = await getNotesFromStorage();
  const { packageName, platform } = req.query;
  if (packageName && packageName !== 'all') notes = notes.filter(n => n.packageName === packageName || n.packageName === 'all');
  if (platform && platform !== 'all') notes = notes.filter(n => n.platform === platform || n.platform === 'all');
  res.json(notes);
});

app.post("/api/notes", authenticate, async (req, res) => {
  const { title, content, packageName, platform, tags, pinned, skipGit } = req.body;
  const now = new Date().toISOString();
  const note = { id: req.body.id || `note_${Date.now()}`, title: title || 'Untitled Note', content: content || '', packageName: packageName || 'all', platform: platform || 'all', tags: Array.isArray(tags) ? tags : [], pinned: !!pinned, createdAt: now, updatedAt: now };
  await saveNoteToStorage(note, { skipGit: !!skipGit });
  res.json({ success: true, note });
});

app.put("/api/notes/:id", authenticate, async (req, res) => {
  const { skipGit } = req.body;
  const notes = await getNotesFromStorage();
  const existing = notes.find(n => String(n.id) === String(req.params.id));
  if (!existing) return res.status(404).json({ error: "Not found" });
  const updated = { ...existing, ...req.body, updatedAt: new Date().toISOString() };
  await saveNoteToStorage(updated, { skipGit: !!skipGit });
  res.json({ success: true, note: updated });
});

app.delete("/api/notes/:id", authenticate, async (req, res) => {
  await deleteNoteFromStorage(req.params.id);
  res.json({ success: true });
});

app.get("/api/notes/:id/history", authenticate, async (req, res) => res.json({ success: true, history: await getNoteGitHistory(req.params.id) }));
app.post("/api/notes/setup-git", authenticate, async (req, res) => {
  try {
    const result = await setupGitNotesRepo();
    res.json(result);
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});
app.post("/api/notes/:id/restore", authenticate, async (req, res) => {
  const notes = await getNotesFromStorage();
  const existing = notes.find(n => String(n.id) === String(req.params.id));
  if (!existing) return res.status(404).json({ error: "Not found" });
  const restored = { ...existing, ...req.body, updatedAt: new Date().toISOString() };
  await saveNoteToStorage(restored);
  res.json({ success: true, note: restored });
});

app.post("/api/notes/generate-aso", authenticate, async (req, res) => {
  const { packageName = 'all', platform = 'all', appTitle, summarizedData } = req.body;
  try {
    const ai = require("./lib/ai");
    const resp = await ai.generateJSON({
      system: "ASO expert.",
      prompt: `Generate ASO note for "${appTitle || packageName}". Telemetry: ${JSON.stringify(summarizedData)}`,
      schema: { type: "object", properties: { summaryMarkdown: { type: "string" } }, required: ["summaryMarkdown"] }
    });
    const now = new Date().toISOString();
    const note = { id: `note_aso_${Date.now()}`, title: `ASO Strategy: ${appTitle || packageName}`, content: resp.data.summaryMarkdown, packageName, platform, tags: ['aso'], pinned: true, createdAt: now, updatedAt: now };
    await saveNoteToStorage(note);
    res.json({ success: true, note });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post("/api/releases/auto-detect", authenticate, async (req, res) => {
  const baseConfig = getBaseConfig();
  if (!baseConfig) return res.json({ success: true, addedCount: 0 });
  let releases = getReleasesFromFile();
  let added = 0;
  try {
    const raw = await fetchPackagesByPlatform('all', baseConfig);
    for (const p of raw) {
      const data = p.platform === 'apple' ? await getScrapedAppleStoreData(p.bundleId || p.packageName) : await getScrapedPlayStoreData(p.packageName);
      if (data?.version && !releases.some(r => r.version === data.version && r.packageName === p.packageName)) {
        releases.push({ id: `rel_auto_${Date.now()}`, version: data.version, platform: p.platform, packageName: p.packageName, date: data.updated || new Date().toISOString().split('T')[0], source: 'auto' });
        added++;
      }
    }
    saveReleasesToFile(releases);
    res.json({ success: true, addedCount: added });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get("/api/notifications", authenticate, async (req, res) => res.json(await syncNtfyTopicMessages(DATA_DIR, getBaseConfig()?.ntfyTopic || process.env.NTFY_TOPIC || '')));
app.post("/api/notifications/clear", authenticate, (req, res) => res.json(clearNotifications(DATA_DIR, req.body?.id)));
app.post("/api/notifications/mark-read", authenticate, (req, res) => res.json(markNotificationsRead(DATA_DIR, req.body?.id)));
app.post("/api/notifications/test", authenticate, async (req, res) => res.json(await sendNtfyNotification({ title: 'Test', message: 'Hello', priority: 'high', topic: req.body?.topic || getBaseConfig()?.ntfyTopic || process.env.NTFY_TOPIC || '', dataDir: DATA_DIR })));
app.post("/api/notifications/test-webhook", authenticate, async (req, res) => {
  const webhookUrl = req.body?.webhookUrl || getBaseConfig()?.webhookUrl || process.env.WEBHOOK_URL;
  if (!webhookUrl) return res.json({ success: false, error: "No webhook URL provided or configured in config.json." });
  const result = await sendWebhookNotification({
    title: 'Test Webhook Alert',
    message: 'Hello from AppRankly! Your Discord/Slack webhook integration is configured and working properly.',
    webhookUrl
  });
  res.json(result);
});
app.post("/api/notifications/test-slack", authenticate, async (req, res) => {
  const slackUrl = req.body?.slackWebhookUrl || req.body?.webhookUrl || getBaseConfig()?.slackWebhookUrl || getBaseConfig()?.webhookUrl || process.env.SLACK_WEBHOOK_URL;
  if (!slackUrl) return res.json({ success: false, error: "No Slack webhook URL provided or configured in config.json." });
  const result = await sendWebhookNotification({
    title: 'AppRankly Slack Alert',
    message: 'Hello from AppRankly! Your Slack incoming webhook integration is configured and working properly.',
    webhookUrl: slackUrl
  });
  res.json(result);
});
app.post("/api/notifications/test-telegram", authenticate, async (req, res) => {
  const botToken = req.body?.botToken || getBaseConfig()?.telegram?.botToken || process.env.TELEGRAM_BOT_TOKEN;
  const chatId = req.body?.chatId || getBaseConfig()?.telegram?.chatId || process.env.TELEGRAM_CHAT_ID;
  if (!botToken || !chatId) return res.json({ success: false, error: "Telegram botToken and chatId are required." });
  const result = await sendTelegramNotification({
    title: 'Test Telegram Alert',
    message: 'Hello from AppRankly! Your Telegram bot integration is configured and working properly.',
    botToken,
    chatId
  });
  res.json(result);
});

const schedulerHelpers = { getBaseConfig, DATA_DIR, buildGoogleViewer, buildAppleViewer, fetchPackagesByPlatform };
app.post("/api/refresh", authenticate, async (req, res) => { resolver.clearCache(); res.json(await checkAndNotifyStats(schedulerHelpers, { force: true })); });

app.post("/api/force-refresh-range", authenticate, async (req, res) => {
  const { startDate, endDate, platform = "all" } = req.body;
  resolver.clearCache();
  AppleAppStoreStatsViewer.earliestReleaseDateMap.clear();
  const baseConfig = getBaseConfig();
  const pkgs = await fetchPackagesByPlatform(platform, baseConfig);
  for (const p of pkgs) {
    try {
      if (p.platform === 'apple') {
        const v = buildAppleViewer(baseConfig, p.packageName);
        v.clearBinarySearchCache(startDate, endDate);
        await v.getAppStats(startDate, endDate, { ignoreBinarySearch: true, forceRefresh: true });
      } else {
        await buildGoogleViewer(baseConfig, p.packageName).getAppStats(startDate, endDate, { force: true, forceRefresh: true });
      }
    } catch (e) { console.error(`Force refresh error for ${p.packageName}:`, e.message); }
  }
  res.json({ success: true });
});

app.get("/api/notifications/status", authenticate, (req, res) => {
  const config = getBaseConfig() || {};
  res.json({ scheduler: getSchedulerStatus(), config: { topic: config.ntfyTopic || '', notifications: config.notifications || {}, refreshIntervalHours: config.refreshIntervalHours || 1, statsCheckRangeDays: config.statsCheckRangeDays || 30, activeStartHour: config.activeStartHour || 9, activeEndHour: config.activeEndHour || 20, timezone: config.timezone || '', serverTimezone: Intl.DateTimeFormat().resolvedOptions().timeZone } });
});

app.use(express.static(path.join(__dirname, "public")));
app.get("*", (req, res) => res.sendFile(path.join(__dirname, "public", "index.html")));

ensureGitNotesRepo(true);
startPeriodicScheduler(schedulerHelpers);
app.listen(PORT, "0.0.0.0", () => console.log(`Dashboard Server running at http://localhost:${PORT}`));
