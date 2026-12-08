-- Migration 009: Competitor changelog, rank swing alerts, and localization status
ALTER TABLE aso_competitor ADD COLUMN version TEXT;
ALTER TABLE aso_competitor ADD COLUMN screenshots_hash TEXT;

CREATE TABLE IF NOT EXISTS aso_competitor_changelog (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  package_name TEXT NOT NULL,
  competitor_key TEXT NOT NULL,
  store TEXT NOT NULL DEFAULT 'play',
  field TEXT NOT NULL,
  old_value TEXT,
  new_value TEXT,
  detected_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_competitor_changelog_app
  ON aso_competitor_changelog(package_name, competitor_key, detected_at DESC);

CREATE TABLE IF NOT EXISTS aso_rank_alert (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  package_name TEXT NOT NULL,
  platform TEXT NOT NULL DEFAULT 'google',
  keyword_id INTEGER NOT NULL REFERENCES aso_keyword(id) ON DELETE CASCADE,
  term TEXT NOT NULL,
  country TEXT NOT NULL,
  prev_rank INTEGER,
  new_rank INTEGER,
  delta INTEGER NOT NULL,
  alerted_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_rank_alert_pkg
  ON aso_rank_alert(package_name, country, alerted_at DESC);

CREATE TABLE IF NOT EXISTS aso_localization_status (
  package_name TEXT NOT NULL,
  platform TEXT NOT NULL DEFAULT 'google',
  locale TEXT NOT NULL,
  country TEXT NOT NULL,
  is_localized INTEGER NOT NULL DEFAULT 0,
  title TEXT,
  short_desc TEXT,
  description TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (package_name, platform, locale)
);
