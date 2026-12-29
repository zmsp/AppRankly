const assert = require('assert');
const { analyzeCompetitorGap, upsertCompetitorFromStore, runCompetitorGapAnalysis } = require('../lib/aso/competitorGap');
const { formatAsoDigest } = require('../lib/scheduler');
const { diffCompetitorSnapshots, extractKeywordDiff, summarizeCompetitorCadence } = require('../lib/aso/competitorChangelog');

// 1. Competitor gap analysis: missing, underIndexed, covered, consensus, benchmarks
{
  const ownListing = {
    title: 'MyFocus: Timer & Habits',
    short_desc: 'Simple daily habit tracker',
    description: 'Stay productive with a clean timer and pomodoro sessions.',
    screenshots: ['s1.png', 's2.png'],
    score: 4.1
  };

  const competitors = [
    {
      competitor_key: 'com.comp.one',
      title: 'FocusFlow: Pomodoro & Kanban',
      short_desc: 'Deep work timer and task blocker',
      description: 'Boost focus with kanban boards, pomodoro timers, and streak tracking.',
      screenshots: ['1.png', '2.png', '3.png', '4.png'],
      score: 4.6
    },
    {
      competitor_key: 'com.comp.two',
      title: 'DeepWork: Pomodoro Blocker',
      short_desc: 'App blocker with kanban planner',
      description: 'Use distraction blocker and pomodoro cycles for study sessions.',
      screenshots: ['1.png', '2.png', '3.png', '4.png', '5.png', '6.png'],
      score: 4.8
    }
  ];

  const result = analyzeCompetitorGap({
    ownListing,
    trackedKeywords: ['habit tracker'],
    competitors
  });

  assert.strictEqual(result.competitorCount, 2);
  assert.strictEqual(result.benchmarks.own.screenshotsCount, 2);
  assert.strictEqual(result.benchmarks.competitorAvg.screenshotsCount, 5);
  assert.strictEqual(result.benchmarks.competitorAvg.rating, 4.7);

  const missingTerms = result.missing.map(m => m.term);
  assert.ok(missingTerms.includes('kanban'), `Expected 'kanban' in missing, got: ${missingTerms.slice(0, 10).join(', ')}`);
  assert.ok(missingTerms.includes('blocker'), `Expected 'blocker' in missing, got: ${missingTerms.slice(0, 10).join(', ')}`);

  const kanban = result.missing.find(m => m.term === 'kanban');
  assert.strictEqual(kanban.competitorCount, 2);

  // 'pomodoro' is in own description only, but competitors put it in title -> underIndexed
  const underTerms = result.underIndexed.map(m => m.term);
  assert.ok(underTerms.includes('pomodoro'), `Expected 'pomodoro' in underIndexed, got: ${underTerms.join(', ')}`);

  // 'timer' is in own title -> covered
  const coveredTerms = result.covered.map(m => m.term);
  assert.ok(coveredTerms.includes('timer'), `Expected 'timer' in covered, got: ${coveredTerms.join(', ')}`);
}

// 2. Empty competitor list returns empty buckets cleanly
{
  const empty = analyzeCompetitorGap({ ownListing: { title: 'Test' }, competitors: [] });
  assert.strictEqual(empty.competitorCount, 0);
  assert.deepStrictEqual(empty.missing, []);
  assert.strictEqual(empty.benchmarks.competitorAvg, null);
}

// 3. formatAsoDigest batches rank swings + competitor changelog events into 1 message
{
  assert.strictEqual(formatAsoDigest([], []), null);

  const rankAlerts = [
    { packageName: 'com.my.app', term: 'pomodoro', country: 'us', prevRank: 20, newRank: 5, delta: 15 },
    { packageName: 'com.my.app', term: 'habit', country: 'gb', prevRank: 4, newRank: 12, delta: -8 },
    { packageName: 'com.other.app', term: 'kanban', country: 'us', prevRank: null, newRank: 10, delta: 90 }
  ];
  const compEvents = [
    { packageName: 'com.my.app', competitorKey: 'com.comp.one', competitorTitle: 'FocusFlow', field: 'short_desc', oldValue: 'a', newValue: 'b' }
  ];

  const digest = formatAsoDigest(rankAlerts, compEvents, {
    maxPerApp: 1,
    appLabels: { 'com.my.app': 'MyFocus' }
  });

  assert.ok(digest !== null);
  assert.strictEqual(digest.totalChanges, 4);
  assert.ok(digest.title.includes('3 rank swings'));
  assert.ok(digest.title.includes('1 competitor update'));
  assert.ok(digest.message.includes('MyFocus'));
  assert.ok(digest.message.includes('pomodoro'));
  assert.ok(digest.message.includes('...and 1 more')); // capped per app
  assert.ok(digest.message.includes('FocusFlow: short desc updated'));
}

// 4. diffCompetitorSnapshots works for Apple listing fields
{
  const prev = {
    fetched_at: '2026-01-01T00:00:00Z',
    title: 'Old Title',
    short_desc: 'Old sub',
    price: 'Free',
    version: '1.0.0',
    icon_url: 'https://example.com/1.png',
    screenshots_hash: ''
  };
  const next = {
    title: 'Focus Title',
    summary: 'Old sub',
    priceText: 'Free',
    version: '1.1.0',
    iconUrl: 'https://example.com/1.png',
    screenshots: ['https://example.com/s1.png']
  };
  const { changes } = diffCompetitorSnapshots(prev, next);
  const fields = changes.map(c => c.field);
  assert.ok(fields.includes('title'));
  assert.ok(fields.includes('version'));
  assert.ok(fields.includes('screenshots_hash'));

  // Title keyword diff attached to title changes
  const titleChange = changes.find(c => c.field === 'title');
  assert.deepStrictEqual(titleChange.keywordDiff, { added: ['focus'], removed: ['old'] });
}

// 5. extractKeywordDiff & summarizeCompetitorCadence
{
  const kwDiff = extractKeywordDiff('Book Tracker: Reading Log', 'Book Tracker: Audiobook & TBR');
  assert.deepStrictEqual(kwDiff.added, ['audiobook', 'tbr']);
  assert.deepStrictEqual(kwDiff.removed, ['reading', 'log']);

  const cadence = summarizeCompetitorCadence([
    { competitor_key: '12345', field: 'version', old_value: '2.0', new_value: '2.1', detected_at: '2026-01-11T00:00:00Z' },
    { competitor_key: '12345', field: 'version', old_value: '1.9', new_value: '2.0', detected_at: '2026-01-01T00:00:00Z' },
    { competitor_key: '12345', field: 'price', old_value: 'Free', new_value: '$2.99', detected_at: '2026-01-05T00:00:00Z' }
  ]);
  assert.strictEqual(cadence['12345'].versionUpdates, 2);
  assert.strictEqual(cadence['12345'].avgDaysBetweenReleases, 10);
  assert.strictEqual(cadence['12345'].lastVersion, '2.1');
  assert.strictEqual(cadence['12345'].priceChanges, 1);
  assert.strictEqual(cadence['12345'].lastPrice, '$2.99');
  assert.strictEqual(cadence['12345'].lastPriceChange.from, 'Free');
}

// 6. upsertCompetitorFromStore + runCompetitorGapAnalysis (shared DB/scraper pipeline)
async function testSharedGapRunner() {
  const { DatabaseSync } = require('node:sqlite');
  const memDb = new DatabaseSync(':memory:');
  memDb.exec(`
    CREATE TABLE aso_listing_snapshot (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      package_name TEXT, platform TEXT, title TEXT, short_desc TEXT, subtitle TEXT, description TEXT, screenshots_json TEXT, fetched_at TEXT
    );
    CREATE TABLE aso_keyword (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      package_name TEXT, platform TEXT, term TEXT, tracked INTEGER
    );
    CREATE TABLE aso_competitor (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      package_name TEXT, platform TEXT, store TEXT, competitor_key TEXT, title TEXT, short_desc TEXT, description TEXT,
      rating REAL, installs_text TEXT, developer TEXT, category TEXT, icon_url TEXT, version TEXT, price TEXT, screenshots_json TEXT,
      pinned INTEGER, fetched_at TEXT,
      UNIQUE(package_name, platform, store, competitor_key)
    );
  `);

  let scrapeCalls = 0;
  const mockScraper = {
    async getAppleLookup(id) {
      scrapeCalls++;
      if (id === 'com.my.books') {
        return { title: 'MyBooks Tracker', subtitle: 'Reading journal', description: 'Track pages read daily.', screenshots: ['1.png'], score: 4.5 };
      }
      return {
        appId: id,
        title: 'StoryGraph: TBR & Audiobook',
        subtitle: 'Book club & reading tracker',
        description: 'Log audiobooks, tbr lists, and buddy reads.',
        screenshots: ['a.png', 'b.png', 'c.png'],
        score: 4.8,
        version: '3.2.0',
        priceText: 'Free'
      };
    },
    async getPlayListing() { throw new Error('Play not expected'); }
  };

  const added = await upsertCompetitorFromStore({
    db: memDb,
    scraper: mockScraper,
    packageName: 'com.my.books',
    platform: 'apple',
    competitorPackage: '999888'
  });
  assert.strictEqual(added.store, 'apple');
  assert.strictEqual(added.version, '3.2.0');
  assert.ok(added.description.includes('audiobooks'));

  const gap = await runCompetitorGapAnalysis({
    db: memDb,
    scraper: mockScraper,
    packageName: 'com.my.books',
    platform: 'apple',
    refresh: true,
    limit: 20
  });
  assert.strictEqual(gap.success, true);
  assert.strictEqual(gap.competitorCount, 1);
  assert.ok(gap.missing.some(m => m.term === 'audiobook' || m.term === 'audiobooks'));
  assert.ok(scrapeCalls >= 3);
}

testSharedGapRunner()
  .then(() => console.log('competitor_gap_and_batch_alerts.test.js: all assertions passed'))
  .catch((err) => { console.error(err); process.exit(1); });
