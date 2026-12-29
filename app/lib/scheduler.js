const fs = require('fs');
const path = require('path');
const { sendNtfyNotification, sendWebhookNotification, broadcastAlert } = require('./notifier');
const { calculateAppHealthScore } = require('./healthScore');

let schedulerIntervalHandle = null;
let lastSchedulerRun = null;
let lastSchedulerStatus = { status: 'idle', lastRun: null, appsChecked: 0, notificationsSent: 0 };
let isCheckRunning = false;

/**
 * Gets lookback start and end dates (YYYY-MM-DD) based on range in days.
 */
function getDateRange(rangeDays = 30) {
  const end = new Date();
  const start = new Date();
  start.setDate(end.getDate() - rangeDays);

  const formatDate = (d) => d.toISOString().split('T')[0];
  return {
    startDate: formatDate(start),
    endDate: formatDate(end)
  };
}

/**
 * Reads the last known stats baseline file safely.
 */
function getLastKnownStats(dataDir) {
  const filePath = path.join(dataDir, 'last_known_stats.json');
  if (!fs.existsSync(filePath)) return {};
  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    return JSON.parse(raw);
  } catch (err) {
    console.error('[Scheduler] Error reading last_known_stats.json:', err.message);
    return {};
  }
}

/**
 * Saves updated last known stats baseline to disk safely.
 */
function saveLastKnownStats(dataDir, statsMap) {
  const filePath = path.join(dataDir, 'last_known_stats.json');
  const tempPath = path.join(dataDir, 'last_known_stats.json.tmp');
  try {
    fs.writeFileSync(tempPath, JSON.stringify(statsMap, null, 2), 'utf8');
    fs.renameSync(tempPath, filePath);
  } catch (err) {
    console.error('[Scheduler] Error writing last_known_stats.json:', err.message);
  }
}

/**
 * B5 Auto-Detect New Version Releases
 */
function autoDetectRelease(dataDir, pkgId, platform, version, recentChanges, date) {
  if (!version) return;
  const releasesFile = path.join(dataDir, 'releases.json');
  let releases = [];
  if (fs.existsSync(releasesFile)) {
    try {
      releases = JSON.parse(fs.readFileSync(releasesFile, 'utf8'));
    } catch (e) {}
  }

  const exists = releases.some(r => r.version === version && (r.packageName === pkgId || r.platform === platform));
  if (!exists) {
    releases.push({
      version,
      platform,
      packageName: pkgId,
      releaseDate: date || new Date().toISOString().split('T')[0],
      notes: recentChanges || `Auto-detected release v${version}`,
      source: 'auto'
    });
    fs.writeFileSync(releasesFile, JSON.stringify(releases, null, 2), 'utf8');
    console.log(`[Scheduler] Auto-detected release v${version} for ${pkgId}`);
  }
}

/**
 * Main function to check for stats updates and send notifications.
 */
async function checkAndNotifyStats({ getBaseConfig, DATA_DIR, buildGoogleViewer, buildAppleViewer, fetchPackagesByPlatform }, options = {}) {
  if (isCheckRunning && !options.force) {
    console.log('[Scheduler] Check already in progress, skipping concurrent run.');
    return { status: 'skipped', reason: 'Check already in progress' };
  }

  const baseConfig = getBaseConfig();
  if (!baseConfig) {
    console.log('[Scheduler] Skipping stats check: Base configuration not available.');
    return { success: false, reason: 'No configuration' };
  }

  isCheckRunning = true;

  try {
    const hoursInterval = baseConfig.refreshIntervalHours || parseInt(process.env.STATS_REFRESH_HOURS, 10) || 1;
    const rangeDays = baseConfig.statsCheckRangeDays || parseInt(process.env.STATS_CHECK_RANGE_DAYS, 10) || 30;
    const ntfyTopic = (baseConfig.ntfyTopic !== undefined ? baseConfig.ntfyTopic : process.env.NTFY_TOPIC) || '';
    const webhookUrl = baseConfig.webhookUrl || process.env.WEBHOOK_URL || '';
    const startHour = baseConfig.activeStartHour !== undefined ? Number(baseConfig.activeStartHour) : (process.env.STATS_START_HOUR ? parseInt(process.env.STATS_START_HOUR, 10) : 9);
    const endHour = baseConfig.activeEndHour !== undefined ? Number(baseConfig.activeEndHour) : (process.env.STATS_END_HOUR ? parseInt(process.env.STATS_END_HOUR, 10) : 20);

    // Compute current hour considering configured timezone if available
    let currentHour = new Date().getHours();
    let todayDateStr = new Date().toISOString().split('T')[0];
    if (baseConfig.timezone) {
      try {
        const formattedHour = new Date().toLocaleTimeString('en-US', { timeZone: baseConfig.timezone, hour12: false, hour: 'numeric' });
        currentHour = parseInt(formattedHour, 10);
        todayDateStr = new Intl.DateTimeFormat('en-CA', { timeZone: baseConfig.timezone }).format(new Date());
      } catch (e) {
        console.warn(`[Scheduler] Invalid timezone config (${baseConfig.timezone}), falling back to system time.`);
      }
    }

    const isWithinActiveHours = (startHour <= endHour)
      ? (currentHour >= startHour && currentHour <= endHour)
      : (currentHour >= startHour || currentHour <= endHour);

    if (!isWithinActiveHours && !options.force) {
      console.log(`[Scheduler] Skipping stats check: Current hour (${currentHour}:00) is outside active window (${startHour}:00 - ${endHour}:00).`);
      lastSchedulerRun = new Date();
      lastSchedulerStatus = {
        status: 'skipped',
        reason: `Outside active window (${startHour}:00 - ${endHour}:00)`,
        currentHour,
        activeStartHour: startHour,
        activeEndHour: endHour,
        lastRun: lastSchedulerRun.toISOString()
      };
      return lastSchedulerStatus;
    }

    const { startDate, endDate } = getDateRange(rangeDays);
    console.log(`[Scheduler] Checking store stats update (Hour: ${currentHour}:00, Range: ${startDate} to ${endDate}, Lookback: ${rangeDays} days, Active: ${startHour}:00-${endHour}:00, Topic: ${ntfyTopic})...`);

    let packages = [];
    try {
      packages = await fetchPackagesByPlatform('all', baseConfig);
    } catch (err) {
      console.error('[Scheduler] Error listing packages:', err.message);
      return { success: false, error: err.message };
    }

    if (!packages || packages.length === 0) {
      console.log('[Scheduler] No packages found to check.');
      return { success: true, appsChecked: 0, notificationsSent: 0 };
    }

    const lastKnownStats = getLastKnownStats(DATA_DIR);
    let notificationsSent = 0;
    let appsChecked = 0;
    const details = [];
    const updatedApps = [];
    let totalCombinedInstalls = 0;
    let totalCombinedUninstalls = 0;

    // Concurrently fetch app stats for all packages using Promise.allSettled
    const fetchPromises = packages.map(async (pkg) => {
      const platform = pkg.platform;
      const pkgId = pkg.packageName || pkg.bundleId || pkg.appId;
      if (!pkgId) return null;

      const appKey = `${platform}:${pkgId}`;
      const displayName = baseConfig.appMetadata?.[pkgId]?.displayName || pkg.name || pkgId;
      const prevRecord = lastKnownStats[appKey];

      // If already checked and notified today for this app, skip checking unless forced
      if (prevRecord?.lastNotifiedToday === todayDateStr && !options.force) {
        return null;
      }

      try {
        const viewer = platform === 'apple'
          ? buildAppleViewer(baseConfig, pkgId)
          : buildGoogleViewer(baseConfig, pkgId);

        const stats = await viewer.getAppStats(startDate, endDate, { force: Boolean(options.force), forceRefresh: Boolean(options.force) });
        const trends = stats?.dailyTrends || [];

        if (!trends || trends.length === 0) {
          console.log(`[Scheduler] No trend data returned for ${displayName} (${platform})`);
          return null;
        }

        // Sort trends ascending by date
        const sortedTrends = [...trends].filter(t => Boolean(t?.date)).sort((a, b) => a.date.localeCompare(b.date));
        const absoluteLatest = sortedTrends[sortedTrends.length - 1];
        if (!absoluteLatest || !absoluteLatest.date) return null;

        const hasStats = (t) => {
          const inst = Number(t.dailyUserInstalls || t.dailyInstalls || 0);
          const uninst = Number(t.dailyUserUninstalls || t.dailyUninstalls || 0);
          const growth = Number(t.netGrowth || 0);
          const upg = Number(t.upgrades || 0);
          return inst > 0 || uninst > 0 || growth !== 0 || upg > 0;
        };

        // If newest day has 0 stats, fallback to latest day with activity
        const activeTrends = sortedTrends.filter(hasStats);
        const latestTrend = hasStats(absoluteLatest) || activeTrends.length === 0
          ? absoluteLatest
          : activeTrends[activeTrends.length - 1];

        const currentDailyInstalls = Number(latestTrend.dailyUserInstalls || latestTrend.dailyInstalls || 0);
        const currentDailyUninstalls = Number(latestTrend.dailyUserUninstalls || latestTrend.dailyUninstalls || 0);
        const totalInstalls = stats.overview?.totalInstalls || latestTrend.totalInstalls || 'N/A';
        const prevRecord = lastKnownStats[appKey];

        let isNewData = false;

        if (!prevRecord) {
          console.log(`[Scheduler] Baseline initialized for ${displayName} (${platform}). Latest date: ${latestTrend.date}`);
        } else if (latestTrend.date > prevRecord.lastDate) {
          isNewData = true;
        } else if (latestTrend.date === prevRecord.lastDate && currentDailyInstalls > (prevRecord.dailyInstalls || 0)) {
          isNewData = true;
        }

        // Check Churn Anomaly Alert (immediate urgent alert)
        if (stats.retentionBenchmarks?.churnAnomalies?.length > 0) {
          const highAnom = stats.retentionBenchmarks.churnAnomalies.find(a => a.severity === 'high' && a.date === latestTrend.date);
          if (highAnom && (!prevRecord || prevRecord.lastAnomalyDate !== latestTrend.date)) {
            broadcastAlert({
              title: `⚠️ Churn Anomaly: ${displayName}`,
              message: `High uninstall spike detected on ${latestTrend.date}: ${highAnom.uninstalls} uninstalls (z=${highAnom.zScore}).`,
              priority: 'urgent',
              tags: 'warning,warning',
              topic: ntfyTopic,
              webhookUrl,
              slackWebhookUrl: baseConfig.slackWebhookUrl || process.env.SLACK_WEBHOOK_URL,
              telegram: baseConfig.telegram,
              baseConfig,
              eventType: 'churnAnomaly'
            }).catch(e => console.error('[Scheduler] Anomaly alert error:', e.message));
          }
        }

        // Calculate App Health Score & Smart Alerts
        const metadata = baseConfig.appMetadata?.[pkgId] || {};
        const { score: healthScore, alerts: smartAlerts } = calculateAppHealthScore(stats, metadata);

        // Automated Negative Review Webhook Dispatch (v1.6.0)
        let negativeReviewsAlerted = [];
        try {
          negativeReviewsAlerted = await checkNegativeReviewAlerts({
            pkgId,
            platform,
            displayName,
            baseConfig
          });
          if (negativeReviewsAlerted.length > 0) {
            console.log(`[Scheduler] Dispatched urgent alert for ${negativeReviewsAlerted.length} negative review(s) on ${displayName}`);
          }
        } catch (e) {
          console.warn('[Scheduler] Review check error:', e.message);
        }

        return {
          appKey,
          displayName,
          platform: platform.toUpperCase(),
          date: latestTrend.date,
          installs: currentDailyInstalls,
          uninstalls: currentDailyUninstalls,
          totalInstalls,
          isNewData,
          lastAnomalyDate: stats.retentionBenchmarks?.churnAnomalies?.find(a => a.severity === 'high')?.date || null,
          healthScore,
          smartAlerts,
          negativeReviewsAlerted
        };
      } catch (err) {
        console.error(`[Scheduler] Error checking stats for ${displayName} (${platform}):`, err.message);
        return null;
      }
    });

    const results = await Promise.allSettled(fetchPromises);

    for (const res of results) {
      if (res.status === 'fulfilled' && res.value) {
        appsChecked++;
        const item = res.value;

        if (item.isNewData) {
          updatedApps.push(item);
          totalCombinedInstalls += item.installs;
          totalCombinedUninstalls += item.uninstalls;
        }

        // Update baseline state for this app
        lastKnownStats[item.appKey] = {
          lastDate: item.date,
          dailyInstalls: item.installs,
          dailyUninstalls: item.uninstalls,
          totalInstalls: item.totalInstalls,
          lastAnomalyDate: item.lastAnomalyDate,
          lastNotifiedToday: lastKnownStats[item.appKey]?.lastNotifiedToday || null,
          updatedAt: new Date().toISOString()
        };
      }
    }

    // Send separate consolidated notifications per store platform (Apple, Google Play)
    // Filter out apps with no install/uninstall changes and no alerts
    const appsWithChanges = updatedApps.filter(a => a.installs !== 0 || a.uninstalls !== 0 || (a.smartAlerts && a.smartAlerts.length > 0));

    if (appsWithChanges.length > 0) {
      console.log(`[Scheduler] Discovered new stats changes for ${appsWithChanges.length} app(s). Broadcasting combined digest notification...`);
      const appleApps = appsWithChanges.filter(a => a.platform === 'APPLE');
      const androidApps = appsWithChanges.filter(a => a.platform === 'GOOGLE' || a.platform === 'ANDROID');

      const formatApp = (app) => {
        const statParts = [];
        if (app.installs !== 0) statParts.push(`+${app.installs} installs`);
        if (app.uninstalls !== 0) statParts.push(`-${app.uninstalls} uninstalls`);
        if (statParts.length === 0) statParts.push('No net change');

        let line = `* ${app.displayName}: ${statParts.join(', ')}`;
        if (app.smartAlerts && app.smartAlerts.length > 0) {
          line += ` (Alert: ${app.smartAlerts.join('; ')})`;
        }
        return line;
      };

      const platformGroups = [
        { name: 'Apple App Store', tag: 'apple', apps: appleApps },
        { name: 'Google Play Store', tag: 'android', apps: androidApps }
      ].filter(g => g.apps && g.apps.length > 0);

      const sections = [];
      const activeTags = [];
      let grandInstalls = 0;
      let grandUninstalls = 0;

      for (const group of platformGroups) {
        let groupInstalls = 0;
        let groupUninstalls = 0;
        group.apps.forEach(a => {
          groupInstalls += a.installs;
          groupUninstalls += a.uninstalls;
        });
        grandInstalls += groupInstalls;
        grandUninstalls += groupUninstalls;
        activeTags.push(group.tag);

        sections.push(
          `**${group.name} (${group.apps.length})** (+${groupInstalls} / -${groupUninstalls})\n` +
          group.apps.map(formatApp).join('\n')
        );
      }

      const title = appsWithChanges.length === 1
        ? `[${platformGroups[0].name}] ${appsWithChanges[0].displayName}`
        : `AppRankly Stats Digest (${appsWithChanges.length} Apps)`;

      const message = `${sections.join('\n\n')}\n\nTotal: +${grandInstalls} installs, -${grandUninstalls} uninstalls across ${appsWithChanges.length} app(s)`;

      const minDailyInstalls = Number(baseConfig.notifications?.minDailyInstalls || 0);
      const hasSmartAlerts = appsWithChanges.some(a => a.smartAlerts && a.smartAlerts.length > 0);
      if (minDailyInstalls > 0 && grandInstalls < minDailyInstalls && !hasSmartAlerts && !options.force) {
        console.log(`[Scheduler] Skipping stats digest: +${grandInstalls} installs below minDailyInstalls (${minDailyInstalls}).`);
      } else {
        const res = await broadcastAlert({
          title,
          message,
          priority: 'high',
          tags: `${activeTags.join(',')},chart_with_upwards_trend,package`,
          topic: ntfyTopic,
          dataDir: DATA_DIR,
          webhookUrl,
          slackWebhookUrl: baseConfig.slackWebhookUrl || process.env.SLACK_WEBHOOK_URL,
          telegram: baseConfig.telegram,
          baseConfig,
          eventType: 'statsDigest'
        });

        if ((!res.ntfyResult?.skipped && res.ntfyResult?.success) || res.webhookResult?.success || res.slackResult?.success || res.telegramResult?.success) {
          notificationsSent++;
          for (const app of appsWithChanges) {
            details.push({ app: app.displayName, platform: app.platform, date: app.date, status: 'Notified' });
            if (lastKnownStats[app.appKey]) {
              lastKnownStats[app.appKey].lastNotifiedToday = todayDateStr;
            }
          }
        }
      }
    } else if (updatedApps.length > 0) {
      console.log(`[Scheduler] ${updatedApps.length} app(s) updated baseline, but 0 apps had non-zero install/uninstall changes. Skipping notification.`);
    }

    saveLastKnownStats(DATA_DIR, lastKnownStats);

    // Daily polling of configured GitHub repositories (downloads, stars, releases)
    let githubPollResult = null;
    try {
      const { pollAllConfiguredRepos } = require('./githubTracker');
      const { db } = require('./db');
      githubPollResult = await pollAllConfiguredRepos({
        getBaseConfig,
        DATA_DIR,
        db,
        force: Boolean(options.force)
      });
      if (githubPollResult?.polledCount > 0) {
        console.log(`[Scheduler] Polled ${githubPollResult.polledCount} GitHub repo(s) for daily download and star counts.`);
      }
    } catch (ghErr) {
      console.warn('[Scheduler] GitHub polling error:', ghErr.message);
    }

    // Scheduled ASO keyword rank tracking & competitor changelog checks (batched digest)
    let asoRankResult = null;
    let competitorChangelogResult = null;
    let asoDigestSent = false;
    try {
      const batchResult = await runBatchedAsoScan({
        baseConfig,
        DATA_DIR,
        lastKnownStats,
        force: Boolean(options.force)
      });
      asoRankResult = batchResult.asoRankResult || (batchResult.skipped ? { skipped: true, reason: batchResult.reason } : null);
      competitorChangelogResult = batchResult.competitorChangelogResult || null;
      asoDigestSent = Boolean(batchResult.digestSent);
      if (asoDigestSent) notificationsSent++;
    } catch (asoErr) {
      console.warn('[Scheduler] ASO rank/changelog check error:', asoErr.message);
    }

    lastSchedulerRun = new Date();
    lastSchedulerStatus = {
      status: 'completed',
      lastRun: lastSchedulerRun.toISOString(),
      appsChecked,
      notificationsSent,
      githubPoll: githubPollResult,
      asoRankCheck: asoRankResult,
      competitorChangelog: competitorChangelogResult,
      hoursInterval,
      rangeDays,
      activeStartHour: startHour,
      activeEndHour: endHour,
      currentHour,
      ntfyTopic
    };

    console.log(`[Scheduler] Stats check finished. Checked: ${appsChecked} apps, Notifications sent: ${notificationsSent}`);
    return lastSchedulerStatus;
  } finally {
    isCheckRunning = false;
  }
}

/**
 * Starts periodic scheduler background timer.
 */
function startPeriodicScheduler(helpers) {
  if (schedulerIntervalHandle) {
    clearInterval(schedulerIntervalHandle);
    schedulerIntervalHandle = null;
  }

  const baseConfig = helpers.getBaseConfig();
  const hoursInterval = baseConfig?.refreshIntervalHours || parseInt(process.env.STATS_REFRESH_HOURS, 10) || 1;
  const intervalMs = Math.max(1, hoursInterval) * 60 * 60 * 1000;

  console.log(`[Scheduler] Starting periodic store stats refresh every ${hoursInterval} hour(s)...`);

  setTimeout(() => {
    checkAndNotifyStats(helpers).catch(err => {
      console.error('[Scheduler] Initial run error:', err.message);
    });
  }, 20000);

  schedulerIntervalHandle = setInterval(() => {
    checkAndNotifyStats(helpers).catch(err => {
      console.error('[Scheduler] Interval run error:', err.message);
    });
  }, intervalMs);
}

function getSchedulerStatus() {
  return lastSchedulerStatus;
}

/**
 * Scans recent store reviews and dispatches urgent multi-channel webhook alerts for negative (1-2 star) reviews.
 */
async function checkNegativeReviewAlerts({ pkgId, platform, displayName, baseConfig }) {
  const { db } = require('./db');
  if (!db) return [];
  const scraper = require('./aso/scraper');

  try {
    const isApple = platform.toLowerCase() === 'apple' || platform.toLowerCase() === 'ios';
    const reviews = isApple
      ? await scraper.getAppleReviewsRSS(pkgId)
      : await scraper.getPlayReviews(pkgId, 25);

    if (!Array.isArray(reviews) || reviews.length === 0) return [];

    const maxReviewRating = Math.min(5, Math.max(1, Number(baseConfig?.notifications?.maxNegativeReviewRating ?? 2)));
    const negativeReviews = reviews.filter(r => r && r.rating && r.rating <= maxReviewRating);
    const newlyAlerted = [];

    const newNegativeReviews = [];
    for (const rev of negativeReviews) {
      const revId = String(rev.id || `${pkgId}_${rev.author}_${rev.reviewDate || Date.now()}`);
      const alreadyAlerted = db.prepare('SELECT review_id FROM negative_review_alerts WHERE review_id = ?').get(revId);
      if (!alreadyAlerted) {
        newNegativeReviews.push({ revId, rev });
      }
    }

    if (newNegativeReviews.length > 0) {
      let title;
      let message;
      if (newNegativeReviews.length === 1) {
        const { rev } = newNegativeReviews[0];
        title = `🚨 Negative Review Alert (${rev.rating}★): ${displayName}`;
        const bodySnippet = rev.body ? (rev.body.length > 280 ? rev.body.substring(0, 277) + '...' : rev.body) : '';
        message = `"${rev.title ? rev.title + ' — ' : ''}${bodySnippet}"\n\nAuthor: ${rev.author || 'Anonymous'} (v${rev.version || 'unknown'})\nStore: ${platform.toUpperCase()}`;
      } else {
        title = `🚨 ${newNegativeReviews.length} Negative Reviews: ${displayName}`;
        const lines = newNegativeReviews.slice(0, 5).map(({ rev }) => {
          const snippet = rev.body ? (rev.body.length > 100 ? rev.body.substring(0, 97) + '...' : rev.body) : '';
          return `• (${rev.rating}★) ${rev.title ? rev.title + ' — ' : ''}${snippet}`;
        });
        if (newNegativeReviews.length > 5) {
          lines.push(`...and ${newNegativeReviews.length - 5} more`);
        }
        message = `${lines.join('\n')}\n\nStore: ${platform.toUpperCase()}`;
      }

      await broadcastAlert({
        title,
        message,
        priority: 'urgent',
        tags: 'warning,rotating_light',
        topic: baseConfig.ntfyTopic || process.env.NTFY_TOPIC,
        webhookUrl: baseConfig.webhookUrl || process.env.WEBHOOK_URL,
        slackWebhookUrl: baseConfig.slackWebhookUrl || process.env.SLACK_WEBHOOK_URL,
        telegram: baseConfig.telegram,
        baseConfig,
        eventType: 'negativeReviews'
      }).catch(e => console.error('[ReviewAlert] Broadcast failed:', e.message));

      const insertStmt = db.prepare(`
        INSERT INTO negative_review_alerts (review_id, package_name, platform, rating, author, title, body, alerted_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'))
      `);
      for (const { revId, rev } of newNegativeReviews) {
        insertStmt.run(revId, pkgId, platform, rev.rating, rev.author || 'Anonymous', rev.title || '', rev.body || '');
        newlyAlerted.push(revId);
      }
    }
    return newlyAlerted;
  } catch (err) {
    console.warn(`[ReviewAlert] Review check error for ${displayName}:`, err.message);
    return [];
  }
}

/**
 * Formats a single consolidated ASO digest message from rank swings and competitor changelog events.
 * Returns null if there are no changes to notify.
 */
function formatAsoDigest(rankAlerts = [], competitorEvents = [], { maxPerApp = 8, appLabels = {} } = {}) {
  const ranks = Array.isArray(rankAlerts) ? rankAlerts : [];
  const compEvents = Array.isArray(competitorEvents) ? competitorEvents : [];
  const totalChanges = ranks.length + compEvents.length;
  if (totalChanges === 0) return null;

  const sections = [];

  if (ranks.length > 0) {
    const byApp = new Map();
    for (const a of ranks) {
      const key = a.packageName || 'unknown';
      if (!byApp.has(key)) byApp.set(key, []);
      byApp.get(key).push(a);
    }
    const rankLines = [`**Keyword Rank Swings (${ranks.length})**`];
    for (const [pkg, list] of byApp.entries()) {
      const label = appLabels[pkg] || pkg;
      const sorted = [...list].sort((x, y) => Math.abs(y.delta || 0) - Math.abs(x.delta || 0));
      rankLines.push(`*${label}* (${list.length}):`);
      for (const a of sorted.slice(0, maxPerApp)) {
        const arrow = a.delta > 0 ? '▲' : '▼';
        const prevLabel = a.prevRank === null ? 'Unranked' : `#${a.prevRank}`;
        const newLabel = a.newRank === null ? 'Unranked' : `#${a.newRank}`;
        const country = String(a.country || 'us').toUpperCase();
        rankLines.push(`  ${arrow} "${a.term}" (${country}): ${prevLabel} → ${newLabel} (${a.delta > 0 ? '+' : ''}${a.delta})`);
      }
      if (sorted.length > maxPerApp) {
        rankLines.push(`  ...and ${sorted.length - maxPerApp} more`);
      }
    }
    sections.push(rankLines.join('\n'));
  }

  if (compEvents.length > 0) {
    const byApp = new Map();
    for (const e of compEvents) {
      const key = e.packageName || 'unknown';
      if (!byApp.has(key)) byApp.set(key, []);
      byApp.get(key).push(e);
    }
    const compLines = [`**Competitor Updates (${compEvents.length})**`];
    for (const [pkg, list] of byApp.entries()) {
      const label = appLabels[pkg] || pkg;
      compLines.push(`*${label}* (${list.length}):`);
      for (const e of list.slice(0, maxPerApp)) {
        const compName = e.competitorTitle || e.competitorKey;
        const field = String(e.field || 'field').replace(/_/g, ' ');
        compLines.push(`  • ${compName}: ${field} updated`);
      }
      if (list.length > maxPerApp) {
        compLines.push(`  ...and ${list.length - maxPerApp} more`);
      }
    }
    sections.push(compLines.join('\n'));
  }

  const parts = [];
  if (ranks.length > 0) parts.push(`${ranks.length} rank swing${ranks.length === 1 ? '' : 's'}`);
  if (compEvents.length > 0) parts.push(`${compEvents.length} competitor update${compEvents.length === 1 ? '' : 's'}`);

  return {
    title: `AppRankly ASO Digest (${parts.join(', ')})`,
    message: sections.join('\n\n'),
    totalChanges
  };
}

/**
 * Scheduled Google Play / Apple keyword rank tracking & competitor changelog checks.
 * Sends one consolidated digest notification per scan instead of per-keyword alerts.
 */
async function runBatchedAsoScan({ baseConfig = {}, DATA_DIR, lastKnownStats = {}, force = false } = {}) {
  const intervalHours = Math.max(1, Number(baseConfig.asoCheckIntervalHours || process.env.ASO_CHECK_INTERVAL_HOURS || 24));
  const intervalMs = intervalHours * 60 * 60 * 1000;
  const meta = lastKnownStats._meta && typeof lastKnownStats._meta === 'object' ? lastKnownStats._meta : {};
  const lastScanMs = meta.lastAsoScanAt ? Date.parse(meta.lastAsoScanAt) : 0;

  if (!force && lastScanMs > 0 && (Date.now() - lastScanMs) < intervalMs) {
    return {
      skipped: true,
      reason: `ASO scan interval (${intervalHours}h) not elapsed`,
      lastAsoScanAt: meta.lastAsoScanAt
    };
  }

  const { runScheduledRankCheck } = require('./aso/rankTracker');
  const { checkCompetitorChangelogs } = require('./aso/competitorChangelog');
  const watchCountries = Array.isArray(baseConfig.asoWatchCountries) && baseConfig.asoWatchCountries.length > 0
    ? baseConfig.asoWatchCountries
    : ['us'];

  const asoRankResult = await runScheduledRankCheck({ countries: watchCountries, baseConfig });
  const competitorChangelogResult = await checkCompetitorChangelogs();

  const appLabels = {};
  if (baseConfig.appMetadata && typeof baseConfig.appMetadata === 'object') {
    for (const [id, info] of Object.entries(baseConfig.appMetadata)) {
      if (info?.displayName) appLabels[id] = info.displayName;
    }
  }

  const digest = formatAsoDigest(asoRankResult?.alerts, competitorChangelogResult?.events, { appLabels });
  let digestSent = false;

  if (digest) {
    const res = await broadcastAlert({
      title: digest.title,
      message: digest.message,
      priority: 'normal',
      tags: 'mag,chart_with_upwards_trend',
      topic: baseConfig.ntfyTopic || process.env.NTFY_TOPIC,
      dataDir: DATA_DIR,
      webhookUrl: baseConfig.webhookUrl || process.env.WEBHOOK_URL,
      slackWebhookUrl: baseConfig.slackWebhookUrl || process.env.SLACK_WEBHOOK_URL,
      telegram: baseConfig.telegram,
      baseConfig,
      eventType: 'asoDigest'
    });
    digestSent = Boolean((!res.ntfyResult?.skipped && res.ntfyResult?.success) || res.webhookResult?.success || res.slackResult?.success || res.telegramResult?.success);
  }

  const nowIso = new Date().toISOString();
  lastKnownStats._meta = { ...meta, lastAsoScanAt: nowIso };
  if (DATA_DIR) saveLastKnownStats(DATA_DIR, lastKnownStats);

  return {
    skipped: false,
    lastAsoScanAt: nowIso,
    intervalHours,
    asoRankResult,
    competitorChangelogResult,
    digestSent,
    totalChanges: digest ? digest.totalChanges : 0
  };
}

module.exports = {
  checkAndNotifyStats,
  startPeriodicScheduler,
  getSchedulerStatus,
  checkNegativeReviewAlerts,
  formatAsoDigest,
  runBatchedAsoScan,
  pollGithubRepos: (helpers, options) => {
    const { pollAllConfiguredRepos } = require('./githubTracker');
    const { db } = require('./db');
    return pollAllConfiguredRepos({
      getBaseConfig: helpers.getBaseConfig,
      DATA_DIR: helpers.DATA_DIR,
      db,
      force: Boolean(options?.force)
    });
  }
};
