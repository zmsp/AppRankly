const assert = require('assert');
const { db, migrate } = require('../lib/db');
const { scoreDifficultyFromResults } = require('../lib/aso/difficulty');
const { extractNgrams, getLocalKeywordSuggestions } = require('../lib/aso/suggestions');
const { computeRankSwing, runScheduledRankCheck, getRankHistory } = require('../lib/aso/rankTracker');
const { diffCompetitorSnapshots, checkCompetitorChangelogs, getCompetitorChangelog } = require('../lib/aso/competitorChangelog');
const { getLocalizationMatrix } = require('../lib/aso/localizationMatrix');

async function runTests() {
  console.log('Testing Local-Only Google/Android ASO Features...');
  migrate();

  // 1. Local Keyword Difficulty Estimator
  const diffEmpty = scoreDifficultyFromResults('', []);
  assert.strictEqual(diffEmpty.status, 'unavailable');
  assert.strictEqual(diffEmpty.reason, 'emptyKeyword');

  const mockResults = [
    { appId: 'com.a', title: 'Habit Tracker Daily', summary: 'Build daily habits', ratings: 120000, score: 4.8 },
    { appId: 'com.b', title: 'Habit Loop', summary: 'Track your habit streaks', ratings: 45000, score: 4.6 },
    { appId: 'com.c', title: 'Goal Planner', summary: 'Habit tracker & journal', ratings: 8000, score: 4.4 },
    { appId: 'com.d', title: 'Routine Builder', summary: 'Daily routine', ratings: 2500, score: 4.2 }
  ];
  const diffRes = scoreDifficultyFromResults('habit tracker', mockResults);
  assert.strictEqual(diffRes.status, 'estimated');
  assert(diffRes.score >= 1 && diffRes.score <= 100, 'Difficulty score must be 1..100');
  assert.strictEqual(diffRes.confidence, 'medium');
  assert.strictEqual(diffRes.exactTitleMatches, 1);

  // 3. Local Keyword Suggestions
  const grams = extractNgrams('Daily Habit Tracker & Mood Journal');
  assert(grams.includes('habit'));
  assert(grams.includes('habit tracker'));

  const testPkg = `com.test.localaso.${Date.now()}`;
  db.prepare(`
    INSERT INTO aso_listing_snapshot (package_name, platform, store, title, short_desc, description, fetched_at)
    VALUES (?, 'google', 'play', 'Focus Timer Pomodoro', 'Stay productive with deep focus sessions', 'Pomodoro timer and task tracker.', datetime('now'))
  `).run(testPkg);

  const suggestions = await getLocalKeywordSuggestions({
    packageName: testPkg,
    includeAutocomplete: false,
    limit: 10
  });
  assert(suggestions.length > 0, 'Should generate local suggestions from listing snapshot');
  assert(suggestions.some(s => s.term.includes('pomodoro') || s.term.includes('focus')), 'Should extract relevant terms');

  // 4. Scheduled Rank Tracker & +/-5 Swing Alert
  assert.strictEqual(computeRankSwing(20, 12, 5).triggered, true);
  assert.strictEqual(computeRankSwing(20, 12, 5).delta, 8);
  assert.strictEqual(computeRankSwing(10, 12, 5).triggered, false);

  const kwRes = db.prepare(`
    INSERT INTO aso_keyword (package_name, platform, term, normalized, source, tracked, added_at)
    VALUES (?, 'google', 'focus timer', 'focus timer', 'manual', 1, datetime('now'))
  `).run(testPkg);
  const kwId = Number(kwRes.lastInsertRowid);

  // Seed previous rank = 20
  db.prepare(`
    INSERT INTO aso_rank_history (package_name, platform, keyword_id, store, country, rank, top_n, checked_at)
    VALUES (?, 'google', ?, 'play', 'us', 20, 50, datetime('now', '-1 day'))
  `).run(testPkg, kwId);

  // Mock searchFn returning testPkg at rank #8 (+12 swing!)
  const rankRun = await runScheduledRankCheck({
    countries: ['us'],
    topN: 50,
    swingThreshold: 5,
    delayMs: 0,
    searchFn: async () => Array.from({ length: 10 }, (_, i) => ({
      appId: i === 7 ? testPkg : `com.other.${i}`
    }))
  });
  assert(rankRun.checked >= 1);
  assert(rankRun.alerts.some(a => a.keywordId === kwId && a.delta === 12), 'Should trigger +12 rank swing alert');

  const history = getRankHistory({ packageName: testPkg, country: 'us' });
  assert(history.series.length === 1 && history.series[0].points.length === 2);
  assert(history.alerts.length >= 1);

  // 5. Competitor Changelog Feed
  const compKey = 'com.competitor.focus';
  db.prepare(`
    INSERT INTO aso_competitor (package_name, platform, store, competitor_key, title, short_desc, price, version, icon_url, screenshots_hash, fetched_at)
    VALUES (?, 'google', 'play', ?, 'Old Title', 'Old Sub', 'Free', '1.0.0', 'https://icon/1.png', 'abc', datetime('now', '-1 day'))
  `).run(testPkg, compKey);

  const diffCheck = diffCompetitorSnapshots(
    { title: 'Old Title', short_desc: 'Old Sub', price: 'Free', version: '1.0.0', icon_url: 'https://icon/1.png', screenshots_hash: 'abc', fetched_at: '2026-01-01' },
    { title: 'New Title', summary: 'Old Sub', priceText: 'Free', version: '1.1.0', iconUrl: 'https://icon/1.png', screenshots: ['s1'] }
  );
  assert(diffCheck.changes.some(c => c.field === 'title'));
  assert(diffCheck.changes.some(c => c.field === 'version'));

  const clRun = await checkCompetitorChangelogs({
    packageName: testPkg,
    fetchFn: async () => ({
      title: 'New Title',
      summary: 'New Sub',
      priceText: '$1.99',
      version: '2.0.0',
      iconUrl: 'https://icon/2.png',
      screenshots: ['https://s/1.png', 'https://s/2.png']
    })
  });
  assert.strictEqual(clRun.checked, 1);
  assert(clRun.changesLogged >= 4, 'Should log title, short_desc, price_text, version, icon_url, screenshots_hash changes');

  const timeline = getCompetitorChangelog({ packageName: testPkg, competitorKey: compKey });
  assert(timeline.length >= 4);

  // 6. Localization Opportunity Matrix
  const appIns = db.prepare(`INSERT INTO app (package_name, platform, display_name) VALUES (?, 'google', 'Focus Test')`).run(testPkg);
  const appId = Number(appIns.lastInsertRowid);
  db.prepare(`
    INSERT INTO fact_daily_dim (app_id, date, dimension, dim_value, user_installs, install_events)
    VALUES (?, date('now', '-1 day'), 'country', 'br', 5000, 5000)
  `).run(appId);

  const matrix = getLocalizationMatrix({ packageName: testPkg });
  assert(matrix.length > 0);
  const brRow = matrix.find(m => m.country === 'br');
  assert(brRow && brRow.organicInstalls === 5000 && brRow.opportunityScore > 0, 'Brazil should rank with 5000 organic installs');

  // Cleanup test rows
  db.prepare('DELETE FROM aso_competitor_changelog WHERE package_name = ?').run(testPkg);
  db.prepare('DELETE FROM aso_competitor WHERE package_name = ?').run(testPkg);
  db.prepare('DELETE FROM aso_rank_alert WHERE package_name = ?').run(testPkg);
  db.prepare('DELETE FROM aso_rank_history WHERE package_name = ?').run(testPkg);
  db.prepare('DELETE FROM aso_keyword WHERE package_name = ?').run(testPkg);
  db.prepare('DELETE FROM aso_listing_snapshot WHERE package_name = ?').run(testPkg);
  db.prepare('DELETE FROM fact_daily_dim WHERE app_id = ?').run(appId);
  db.prepare('DELETE FROM app WHERE id = ?').run(appId);

  console.log('✓ All Local-Only Google/Android ASO tests passed!');
}

runTests().catch(err => {
  console.error('Local ASO test failed:', err);
  process.exit(1);
});
