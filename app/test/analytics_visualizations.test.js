const assert = require('assert');
const { DatabaseSync } = require('node:sqlite');
const {
  queryRatingsHistory,
  queryEngagementFunnel,
  queryDimensionSeries,
  formatDimensionSeriesRows
} = require('../lib/db/read');

function createInMemoryDb() {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE app (
      id INTEGER PRIMARY KEY,
      package_name TEXT NOT NULL,
      platform TEXT NOT NULL,
      UNIQUE(package_name, platform)
    );
    CREATE TABLE fact_daily (
      app_id INTEGER NOT NULL,
      date TEXT NOT NULL,
      user_installs INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (app_id, date)
    );
    CREATE TABLE fact_daily_dim (
      app_id INTEGER NOT NULL,
      date TEXT NOT NULL,
      dimension TEXT NOT NULL,
      dim_value TEXT NOT NULL,
      user_installs INTEGER NOT NULL DEFAULT 0,
      active_devices INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (app_id, dimension, dim_value, date)
    );
    CREATE TABLE fact_rating_daily (
      app_id INTEGER NOT NULL,
      date TEXT NOT NULL,
      daily_avg_rating REAL,
      total_avg_rating REAL,
      rating_1 INTEGER,
      rating_2 INTEGER,
      rating_3 INTEGER,
      rating_4 INTEGER,
      rating_5 INTEGER,
      PRIMARY KEY (app_id, date)
    );
    CREATE TABLE fact_apple_sales (
      app_id INTEGER NOT NULL,
      date TEXT NOT NULL,
      product_type TEXT NOT NULL,
      units INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE fact_apple_engagement (
      app_id INTEGER NOT NULL,
      date TEXT NOT NULL,
      event TEXT NOT NULL,
      page_type TEXT NOT NULL,
      source_type TEXT NOT NULL,
      device TEXT NOT NULL,
      platform_version TEXT NOT NULL,
      territory TEXT NOT NULL,
      counts INTEGER NOT NULL DEFAULT 0,
      unique_counts INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE negative_review_alerts (
      review_id TEXT PRIMARY KEY,
      package_name TEXT NOT NULL
    );
  `);
  return db;
}

// 1. Empty DB fallback tests
{
  const db = createInMemoryDb();
  const ratings = queryRatingsHistory({ packageName: 'com.missing.app', platform: 'google', database: db });
  assert.deepStrictEqual(ratings.daily, []);
  assert.strictEqual(ratings.summary.averageRating, 0);

  const funnel = queryEngagementFunnel({ packageName: 'com.missing.app', database: db });
  assert.strictEqual(funnel.totals, null);
  assert.deepStrictEqual(funnel.bySource, []);

  const dimSeries = queryDimensionSeries({ packageName: 'com.missing.app', dimension: 'app_version', database: db });
  assert.deepStrictEqual(dimSeries, { dates: [], series: [] });
}

// 2. Populated ratings, engagement funnel, and dimension series tests
{
  const db = createInMemoryDb();
  db.prepare("INSERT INTO app (id, package_name, platform) VALUES (1, 'com.test.play', 'google')").run();
  db.prepare("INSERT INTO app (id, package_name, platform) VALUES (2, 'com.test.ios', 'apple')").run();

  db.prepare(`
    INSERT INTO fact_rating_daily (app_id, date, daily_avg_rating, total_avg_rating, rating_1, rating_2, rating_3, rating_4, rating_5)
    VALUES (1, '2026-10-01', 4.5, 4.4, 2, 3, 5, 20, 70),
           (1, '2026-10-02', 4.8, 4.45, 2, 3, 5, 22, 80)
  `).run();
  db.prepare("INSERT INTO negative_review_alerts (review_id, package_name) VALUES ('r1', 'com.test.play')").run();

  const ratings = queryRatingsHistory({ packageName: 'com.test.play', platform: 'google', startDate: '2026-10-01', endDate: '2026-10-02', database: db });
  assert.strictEqual(ratings.daily.length, 2);
  assert.strictEqual(ratings.summary.averageRating, 4.45);
  assert.strictEqual(ratings.summary.totalRatings, 112);
  assert.strictEqual(ratings.negativeAlertsCount, 1);

  db.prepare("INSERT INTO fact_daily (app_id, date, user_installs) VALUES (2, '2026-10-01', 50)").run();
  db.prepare(`
    INSERT INTO fact_apple_engagement (app_id, date, event, page_type, source_type, device, platform_version, territory, counts, unique_counts)
    VALUES (2, '2026-10-01', 'Impression', 'Product', 'App Store search', 'iPhone', 'iOS 18', 'US', 1200, 1000),
           (2, '2026-10-01', 'Page view', 'Product', 'App Store search', 'iPhone', 'iOS 18', 'US', 250, 200),
           (2, '2026-10-01', 'Tap', 'Product', 'App Store browse', 'iPhone', 'iOS 18', 'US', 60, 50)
  `).run();

  const funnel = queryEngagementFunnel({ packageName: 'com.test.ios', database: db });
  assert.strictEqual(funnel.totals.impressions, 1000);
  assert.strictEqual(funnel.totals.pageViews, 200);
  assert.strictEqual(funnel.totals.installs, 50);
  assert.strictEqual(funnel.totals.tapThroughRate, 20);
  assert.strictEqual(funnel.totals.conversionRate, 25);
  assert.strictEqual(funnel.bySource.length, 2);
  assert.strictEqual(funnel.daily.length, 1);

  db.prepare(`
    INSERT INTO fact_daily_dim (app_id, date, dimension, dim_value, user_installs, active_devices)
    VALUES (1, '2026-10-01', 'app_version', '2.0.0', 20, 500),
           (1, '2026-10-01', 'app_version', '1.9.0', 5, 300),
           (1, '2026-10-02', 'app_version', '2.0.0', 30, 620),
           (1, '2026-10-02', 'app_version', '1.9.0', 2, 220)
  `).run();

  const dimSeries = queryDimensionSeries({ packageName: 'com.test.play', platform: 'google', dimension: 'app_version', database: db });
  assert.deepStrictEqual(dimSeries.dates, ['2026-10-01', '2026-10-02']);
  assert.strictEqual(dimSeries.series[0].label, '2.0.0');
  assert.deepStrictEqual(dimSeries.series[0].values, [500, 620]);
}

// 3. Top-N + Other rollup in formatDimensionSeriesRows
{
  const shaped = formatDimensionSeriesRows([
    { date: '2026-10-01', label: 'v4', activeDevices: 100 },
    { date: '2026-10-01', label: 'v3', activeDevices: 50 },
    { date: '2026-10-01', label: 'v2', activeDevices: 20 },
    { date: '2026-10-01', label: 'v1', activeDevices: 10 }
  ], 2);
  assert.strictEqual(shaped.series.length, 3);
  assert.strictEqual(shaped.series[2].label, 'Other');
  assert.deepStrictEqual(shaped.series[2].values, [30]);
}

console.log('✓ Analytics visualization query tests passed!');
