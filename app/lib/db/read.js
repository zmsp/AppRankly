const { db } = require('./index');

async function sqlRollup(packageName, startDate, endDate) {
  if (!db) return null;
  const app = db.prepare('SELECT id FROM app WHERE package_name = ?').get(packageName);
  if (!app) return null;
  const appId = app.id;

  let dateFilter = '';
  const params = [appId];

  if (startDate && endDate) {
    dateFilter = ' AND date BETWEEN ? AND ?';
    params.push(startDate, endDate);
  } else if (startDate) {
    dateFilter = ' AND date >= ?';
    params.push(startDate);
  } else if (endDate) {
    dateFilter = ' AND date <= ?';
    params.push(endDate);
  }

  // Daily Trends
  const trendsStmt = db.prepare(`
    SELECT date,
           user_installs AS dailyInstalls,
           user_uninstalls AS dailyUninstalls,
           device_upgrades AS upgrades,
           user_installs - user_uninstalls AS netGrowth,
           active_devices AS activeDevices
    FROM fact_daily
    WHERE app_id = ? ${dateFilter}
    ORDER BY date ASC
  `);
  const dailyTrends = trendsStmt.all(...params);

  // Ratings
  // To avoid complexity, we can fetch all rating rows for the app and dates
  const ratingsStmt = db.prepare(`
    SELECT date, daily_avg_rating, total_avg_rating, rating_1, rating_2, rating_3, rating_4, rating_5
    FROM fact_rating_daily
    WHERE app_id = ? ${dateFilter}
    ORDER BY date ASC
  `);
  const ratingRows = ratingsStmt.all(...params);
  const ratingMap = new Map();
  ratingRows.forEach(r => {
    ratingMap.set(r.date, {
      dailyAvgRating: r.daily_avg_rating || 0,
      totalAvgRating: r.total_avg_rating || 0,
      ratingsDistribution: {
        1: r.rating_1 || 0,
        2: r.rating_2 || 0,
        3: r.rating_3 || 0,
        4: r.rating_4 || 0,
        5: r.rating_5 || 0,
      }
    });
  });

  // Vitals not in SQL yet, but we will merge rating data into daily trends if needed
  dailyTrends.forEach(trend => {
    const r = ratingMap.get(trend.date);
    if (r) {
      trend.dailyAvgRating = r.dailyAvgRating;
      trend.totalAvgRating = r.totalAvgRating;
      trend.ratingsDistribution = r.ratingsDistribution;
    }
  });

  // Get aggregated values
  // We need MAX of total_user_installs and LAST of active_devices
  const aggStmt = db.prepare(`
    SELECT MAX(total_user_installs) AS totalInstallCountByUser,
           SUM(user_uninstalls) AS totalUninstallCountByUser,
           SUM(install_events) AS totalInstallEventsDetected,
           SUM(uninstall_events) AS totalUninstallEventsDetected,
           SUM(update_events) AS totalUpdateEventsDetected,
           SUM(device_upgrades) AS totalDeviceUpgrades,
           SUM(device_installs) AS totalDailyDeviceInstalls,
           SUM(user_installs) AS totalDailyUserInstalls,
           SUM(user_uninstalls) AS totalDailyUserUninstalls
    FROM fact_daily
    WHERE app_id = ? ${dateFilter}
  `);
  const aggregated = aggStmt.get(...params);

  const currentlyActiveDevices = dailyTrends.length > 0 ? dailyTrends[dailyTrends.length - 1].activeDevices : 0;
  
  let averageRating = 0;
  let ratingsDistribution = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  
  if (ratingRows.length > 0) {
    const latestRating = ratingRows[ratingRows.length - 1];
    averageRating = latestRating.total_avg_rating;
    ratingsDistribution = {
      1: latestRating.rating_1 || 0,
      2: latestRating.rating_2 || 0,
      3: latestRating.rating_3 || 0,
      4: latestRating.rating_4 || 0,
      5: latestRating.rating_5 || 0,
    };
  }

  return {
    currentlyActiveDevices,
    averageRating,
    ratingsDistribution,
    dailyTrends,
    ...aggregated
  };
}

/**
 * Queries daily ratings and star distribution from SQLite fact_rating_daily.
 */
function queryRatingsHistory({ packageName, platform, startDate, endDate, database = db } = {}) {
  const empty = {
    daily: [],
    summary: { averageRating: 0, totalRatings: 0, distribution: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 } },
    negativeAlertsCount: 0
  };
  if (!database || !packageName) return empty;

  const app = platform && platform !== 'all'
    ? database.prepare('SELECT id FROM app WHERE package_name = ? AND platform = ?').get(packageName, platform)
    : database.prepare('SELECT id FROM app WHERE package_name = ?').get(packageName);
  if (!app) return empty;

  const params = [app.id];
  let dateFilter = '';
  if (startDate && endDate) {
    dateFilter = ' AND date BETWEEN ? AND ?';
    params.push(startDate, endDate);
  } else if (startDate) {
    dateFilter = ' AND date >= ?';
    params.push(startDate);
  } else if (endDate) {
    dateFilter = ' AND date <= ?';
    params.push(endDate);
  }

  const rows = database.prepare(`
    SELECT date, daily_avg_rating, total_avg_rating, rating_1, rating_2, rating_3, rating_4, rating_5
    FROM fact_rating_daily
    WHERE app_id = ? ${dateFilter}
    ORDER BY date ASC
  `).all(...params);

  let negativeAlertsCount = 0;
  try {
    const alertRow = database.prepare('SELECT COUNT(*) AS cnt FROM negative_review_alerts WHERE package_name = ?').get(packageName);
    negativeAlertsCount = alertRow?.cnt || 0;
  } catch { /* table may not exist in older test DBs */ }

  if (!rows.length) return { ...empty, negativeAlertsCount };

  const daily = rows.map((r) => ({
    date: r.date,
    dailyAvgRating: r.daily_avg_rating,
    totalAvgRating: r.total_avg_rating,
    ratingsDistribution: {
      1: r.rating_1 || 0,
      2: r.rating_2 || 0,
      3: r.rating_3 || 0,
      4: r.rating_4 || 0,
      5: r.rating_5 || 0
    }
  }));

  const latest = rows[rows.length - 1];
  const dist = {
    1: latest.rating_1 || 0,
    2: latest.rating_2 || 0,
    3: latest.rating_3 || 0,
    4: latest.rating_4 || 0,
    5: latest.rating_5 || 0
  };
  const totalRatings = dist[1] + dist[2] + dist[3] + dist[4] + dist[5];

  return {
    daily,
    summary: {
      averageRating: latest.total_avg_rating || 0,
      totalRatings,
      distribution: dist
    },
    negativeAlertsCount
  };
}

/**
 * Queries Apple App Store engagement funnel and traffic sources from fact_apple_engagement.
 */
function queryEngagementFunnel({ packageName, startDate, endDate, database = db } = {}) {
  const empty = { totals: null, bySource: [], daily: [] };
  if (!database) return empty;

  let appIds = [];
  if (packageName && packageName !== 'all') {
    const app = database.prepare("SELECT id FROM app WHERE package_name = ? AND platform = 'apple'").get(packageName)
      || database.prepare('SELECT id FROM app WHERE package_name = ?').get(packageName);
    if (!app) return empty;
    appIds = [app.id];
  } else {
    appIds = database.prepare("SELECT id FROM app WHERE platform = 'apple'").all().map((r) => r.id);
    if (!appIds.length) return empty;
  }

  const placeholders = appIds.map(() => '?').join(',');
  const params = [...appIds];
  let dateFilter = '';
  if (startDate && endDate) {
    dateFilter = ' AND date BETWEEN ? AND ?';
    params.push(startDate, endDate);
  } else if (startDate) {
    dateFilter = ' AND date >= ?';
    params.push(startDate);
  } else if (endDate) {
    dateFilter = ' AND date <= ?';
    params.push(endDate);
  }

  const eventRows = database.prepare(`
    SELECT event, SUM(counts) AS total_counts, SUM(unique_counts) AS total_unique
    FROM fact_apple_engagement
    WHERE app_id IN (${placeholders}) ${dateFilter}
    GROUP BY event
  `).all(...params);

  if (!eventRows.length) return empty;

  let impressions = 0;
  let pageViews = 0;
  let taps = 0;
  eventRows.forEach((r) => {
    const ev = String(r.event || '').toLowerCase();
    const val = r.total_unique || r.total_counts || 0;
    if (ev.includes('impression')) impressions += val;
    else if (ev.includes('page view')) pageViews += val;
    else if (ev.includes('tap')) taps += val;
  });

  const installRow = database.prepare(`
    SELECT COALESCE(SUM(user_installs), 0) AS installs
    FROM fact_daily
    WHERE app_id IN (${placeholders}) ${dateFilter}
  `).get(...params);
  let installs = installRow?.installs || 0;

  if (installs === 0) {
    const salesInstall = database.prepare(`
      SELECT COALESCE(SUM(units), 0) AS units
      FROM fact_apple_sales
      WHERE app_id IN (${placeholders}) AND product_type IN ('1', '1F', '1E', '1T') ${dateFilter}
    `).get(...params);
    installs = salesInstall?.units || 0;
  }

  const sourceRows = database.prepare(`
    SELECT source_type, event, SUM(unique_counts) AS unique_counts, SUM(counts) AS counts
    FROM fact_apple_engagement
    WHERE app_id IN (${placeholders}) ${dateFilter}
    GROUP BY source_type, event
  `).all(...params);

  const sourceMap = new Map();
  sourceRows.forEach((r) => {
    const key = r.source_type || 'Unknown';
    if (!sourceMap.has(key)) {
      sourceMap.set(key, { sourceType: key, impressions: 0, pageViews: 0, taps: 0 });
    }
    const entry = sourceMap.get(key);
    const ev = String(r.event || '').toLowerCase();
    const val = r.unique_counts || r.counts || 0;
    if (ev.includes('impression')) entry.impressions += val;
    else if (ev.includes('page view')) entry.pageViews += val;
    else if (ev.includes('tap')) entry.taps += val;
  });

  const dailyRows = database.prepare(`
    SELECT date, source_type, event, SUM(unique_counts) AS unique_counts, SUM(counts) AS counts
    FROM fact_apple_engagement
    WHERE app_id IN (${placeholders}) ${dateFilter}
    GROUP BY date, source_type, event
    ORDER BY date ASC
  `).all(...params);

  const dailyMap = new Map();
  dailyRows.forEach((r) => {
    if (!dailyMap.has(r.date)) {
      dailyMap.set(r.date, { date: r.date, impressions: 0, pageViews: 0, taps: 0, sources: {} });
    }
    const d = dailyMap.get(r.date);
    const ev = String(r.event || '').toLowerCase();
    const val = r.unique_counts || r.counts || 0;
    if (ev.includes('impression')) d.impressions += val;
    else if (ev.includes('page view')) d.pageViews += val;
    else if (ev.includes('tap')) d.taps += val;
    const src = r.source_type || 'Unknown';
    d.sources[src] = (d.sources[src] || 0) + val;
  });

  return {
    totals: {
      impressions,
      pageViews,
      taps,
      installs,
      tapThroughRate: impressions > 0 ? parseFloat(((pageViews / impressions) * 100).toFixed(2)) : 0,
      conversionRate: pageViews > 0 ? parseFloat(((installs / pageViews) * 100).toFixed(2)) : 0
    },
    bySource: Array.from(sourceMap.values()).sort((a, b) => (b.impressions + b.pageViews) - (a.impressions + a.pageViews)),
    daily: Array.from(dailyMap.values())
  };
}

/**
 * Queries time-series dimension breakdown (e.g. app_version adoption) from fact_daily_dim.
 */
function queryDimensionSeries({ packageName, platform, dimension = 'app_version', startDate, endDate, limit = 6, database = db } = {}) {
  const empty = { dates: [], series: [] };
  if (!database || !packageName) return empty;

  const app = platform && platform !== 'all'
    ? database.prepare('SELECT id FROM app WHERE package_name = ? AND platform = ?').get(packageName, platform)
    : database.prepare('SELECT id FROM app WHERE package_name = ?').get(packageName);
  if (!app) return empty;

  const params = [app.id, dimension];
  let dateFilter = '';
  if (startDate && endDate) {
    dateFilter = ' AND date BETWEEN ? AND ?';
    params.push(startDate, endDate);
  } else if (startDate) {
    dateFilter = ' AND date >= ?';
    params.push(startDate);
  } else if (endDate) {
    dateFilter = ' AND date <= ?';
    params.push(endDate);
  }

  const rows = database.prepare(`
    SELECT date, dim_value, active_devices, user_installs
    FROM fact_daily_dim
    WHERE app_id = ? AND dimension = ? ${dateFilter}
    ORDER BY date ASC
  `).all(...params);

  return formatDimensionSeriesRows(rows.map((r) => ({
    date: r.date,
    label: r.dim_value || 'Unknown',
    activeDevices: r.active_devices || 0,
    dailyInstalls: r.user_installs || 0
  })), limit);
}

/**
 * Shapes flat { date, label, activeDevices, dailyInstalls } rows into aligned chart series.
 */
function formatDimensionSeriesRows(rows = [], limit = 6) {
  if (!rows || rows.length === 0) return { dates: [], series: [] };

  const totalsByLabel = new Map();
  const dateSet = new Set();

  rows.forEach((r) => {
    if (!r.date || !r.label) return;
    dateSet.add(r.date);
    const cur = totalsByLabel.get(r.label) || { maxActive: 0, sumInstalls: 0 };
    cur.maxActive = Math.max(cur.maxActive, r.activeDevices || 0);
    cur.sumInstalls += (r.dailyInstalls || 0);
    totalsByLabel.set(r.label, cur);
  });

  const dates = Array.from(dateSet).sort();
  const sortedLabels = Array.from(totalsByLabel.entries())
    .sort((a, b) => (b[1].maxActive || b[1].sumInstalls) - (a[1].maxActive || a[1].sumInstalls))
    .map(([lbl]) => lbl);

  const topLabels = sortedLabels.slice(0, limit);
  const topSet = new Set(topLabels);
  const hasOther = sortedLabels.length > limit;

  const seriesMap = new Map();
  topLabels.forEach((lbl) => seriesMap.set(lbl, new Map()));
  if (hasOther) seriesMap.set('Other', new Map());

  rows.forEach((r) => {
    if (!r.date || !r.label) return;
    const bucket = topSet.has(r.label) ? r.label : (hasOther ? 'Other' : null);
    if (!bucket) return;
    const m = seriesMap.get(bucket);
    m.set(r.date, (m.get(r.date) || 0) + (r.activeDevices || r.dailyInstalls || 0));
  });

  const series = Array.from(seriesMap.entries()).map(([label, dateMap]) => ({
    label,
    values: dates.map((d) => dateMap.get(d) || 0)
  }));

  return { dates, series };
}

module.exports = {
  sqlRollup,
  queryRatingsHistory,
  queryEngagementFunnel,
  queryDimensionSeries,
  formatDimensionSeriesRows
};
