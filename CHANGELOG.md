# Changelog

All notable changes to **AppRankly** are documented in this file.

---

## [v3.1.0] — Competitor Intelligence & App Linking (2026-12-29)

### Added
- **Competitor keyword gap analysis:** `POST /api/aso/competitors/gap` and MCP `competitors` (`action: "gap"`, `refresh: true` re-scrapes live listings) return `missing`, `underIndexed`, `covered`, and benchmark data.
- **Competitor changelog insights:** keyword diffs (`keywordDiff`) and release cadence (`cadence`) in changelog responses; new MCP `competitors` (`action: "scan"`) triggers a live changelog scan (`packageName` optional).
- **Link App modal:** manually pair Apple/Google apps from app cards and the details header (`POST /api/pairings/link`); `ignore: true` blocks auto-pairing.

### Changed
- MCP server (v1.3.0) groups tools by domain: `list_apps`, `keywords`, `research_keywords`, `ranks`, `competitors`, `store_metadata`. Legacy tool names still resolve.
- MCP normalizes platform aliases (`google`/`android` → `play`, `ios` → `apple`) so ASO data is not split across platform names.
- README, Config, and Glossary docs updated for the new MCP tool surface and auto-scan schedule.

### Fixed
- Deduplicated alias entries in App Momentum Leaderboard and Combined Installs chart.
- `StoreASO` `loadAsoOverview` ReferenceError and stale state on app switch.
- Shared competitor upsert/gap logic between REST routes and MCP.

---

## [v3.0.0] — The Growth, Screenshot Studio & AI Agent Release (2026-12-08)

**AppRankly 3.0.0** is our biggest release yet — transforming AppRankly from a self-hosted analytics dashboard into a complete **end-to-end App Store & Google Play growth command center** with a built-in Screenshot Studio, zero-dependency MCP server for AI agents, smart anti-spam alerting, and a redesigned portfolio overview.

### Visual Showcase

| Unified Portfolio Overview & Revenue Pulse | Screenshot Studio (Store Screenshot Maker) |
| :---: | :---: |
| ![AppRankly Overview Dashboard](https://raw.githubusercontent.com/zmsp/AppRankly/main/images/screenshot/overview.png) | ![AppRankly Screenshot Studio](https://raw.githubusercontent.com/zmsp/AppRankly/main/images/screenshot/screenshot_studio.png) |

---

### Major Highlights in v3.0.0

#### 🎨 Built-in Screenshot Studio (Store Screenshot Maker)
- **Device-Framed Store Creatives:** Design App Store (iPhone/iPad) and Google Play promotional screenshots directly inside AppRankly — no Figma or third-party SaaS required.
- **Multiple Layouts & Bezels:** Switch between *Top + Centered*, *Bottom + Bleed*, *Tilted Hero*, and *Frameless Card* layouts with adjustable device scale and bezel toggles.
- **AI Copy & 1-Click Localization:** Pull live store context and ASO keywords to generate high-converting headlines/subheadlines, then translate across target languages in one click.
- **Live Store Preview & Export:** Preview how your creatives look in store search/product pages and export crisp PNGs or a full localized ZIP bundle.

#### 🤖 Zero-Dependency MCP Server for AI Agents (`app/mcp.js`)
- Connect Claude, Cursor, Antigravity, or any Model Context Protocol (MCP) client directly to your live AppRankly SQLite database, ASO tools, and store metrics.
- Includes updated Gemini model options alongside OpenAI and Anthropic providers.

#### 🔍 Full-Stack ASO Intelligence & Rank Tracking
- **Keyword Difficulty & Volume Radar:** Zero-auth autocomplete mining + difficulty estimation and local keyword suggestions.
- **Scheduled Rank Tracker & Swing Alerts:** Track keyword positions across countries (`asoWatchCountries`) with historical charts and automatic rank-swing alerts.
- **Localization Matrix & Competitor Changelog:** Spot metadata localization gaps and monitor competitor title, subtitle, price, version, icon, and screenshot changes.

#### 🔔 Smart Notification Rules & Anti-Spam Controls
- **Single-Digest Store Alerts:** Combined Apple App Store and Google Play Store install/uninstall updates into one unified ntfy/webhook digest per poll instead of per-app pings.
- **Configurable Filtering & Thresholds (`config.notifications`):**
  - Master `enabled` pause/resume toggle without deleting your `ntfyTopic` or webhooks.
  - Per-event toggles for `statsDigest`, `churnAnomaly`, `negativeReviews`, `rankSwings`, and `githubGrowth`.
  - Anti-spam thresholds: `minDailyInstalls`, `minRankSwing`, `maxNegativeReviewRating` (1★–3★), and per-event `minCooldownMinutes`.

#### 📊 Unified Portfolio Overview, Revenue Pulse & UI Polish
- **Platform Scope Overview & Pulse Cards:** At-a-glance Combined/Apple/Google installs, Store Rating & Sentiment Pulse, App Store Revenue Pulse (subscriptions + IAP + paid), 7-day App Momentum Leaderboard, and Next Milestone & Pace ETA.
- **Desktop & Mobile Layout Upgrades:** Responsive 375px mobile support, scrollable deduplicated chart legends, cleaner logarithmic X-axis ticks, top-right sync toast, and improved Config & Notes ergonomics.

#### 🛡️ Stability, Auth & Data Accuracy Fixes
- Skip `/api/notifications` polling when unauthenticated and auto-reload once on stale dynamic chunk errors.
- Prevent `getNormalizedPairings` from treating `ignoredPackages`/`githubRepos` as `combinedApps`.
- Clamp dimension retention rates to 0–100%, resolve actual platform badges on Retention, and restrict mock version adoption fallback to demo mode.

---

## [v2.4.0] — ASO Enhancements, MCP Server, Single-Digest Alerts & UI Fixes (2026-12-08)

- **ASO Enhancements & Screenshots Studio:** Added keyword difficulty estimator, rank tracker, localization matrix, competitor changelog monitoring, local keyword suggestions, and automated store screenshot generator.
- **Zero-Dependency MCP Server:** Added `app/mcp.js` for AI agent integration alongside updated Gemini model options.
- **Single-Digest Stats Notifications:** Combined Apple App Store and Google Play Store install/uninstall alerts into one unified ntfy/webhook digest post per poll (`3dd5313`).
- **Bug & UI Fixes:** Auth/chunk resilience (`728faa2`, `0a8682c`, `1f97e8f`), data/retention/glossary fixes (`78bec33`, `4d34e85`, `0414693`, `1d02d8a`, `2123495`, `122ffe3`, `ed847d3`), and desktop/mobile layout polish (`6e35f79`, `a72e255`, `2883895`, `28cc456`, `70548dd`, `92dbb6d`, `f770ea6`, `69c39de`, `7d1731c`, `ac37808`).

---

## [v2.3.0] — Apple Store Revenue & Bundle Matching Fixes

- **Dashboard Improvements & Date Context Ranges:** Metric date context indicators, redesigned interactive demo popup, and `githubRepos` CLI/README docs.
- **Apple App Store Engine Fixes (by [@NullP0interEx](https://github.com/NullP0interEx)):**
  - Exact case-insensitive Bundle ID resolution (`#4`).
  - In-App Purchase (`IA1`) & Subscription (`IAY`) revenue matching via Parent Identifier (`#5`).
  - Negative cache bypass on HTTP 400/403 auth/vendor errors (`#6`).
- **Stability & Timezone Handling:** Fixed UTC offset date boundary shifts in `AppleAppStoreStatsViewer`.

---

## [v2.2.0] — GitHub Repository Tracking & AskRankly AI Intelligence

- **GitHub Repository & Package Download Tracking:** Monitor stars, forks, issues, PRs, and npm/PyPI/RubyGems package downloads alongside store apps.
- **Interactive Repository Detail Modal & Trend Charts:** Historical star growth, fork trajectories, and package download volume.
- **Floating AI Assistant (AskRankly 2.0):** Natural language Text-to-SQL analyst and 1-click executive briefs.

---

## [v2.1.0] — Zero-SDK Growth Tools, Store Policy Linter & PPP Pricing

- **Zero-SDK Campaign Link Builder:** Dynamic smart redirect shortlinks (`/c/:slug`) with iOS/Android/web routing and SQLite click attribution.
- **Pre-Flight Store Policy & Metadata Linter:** Byte-limit checks, spam/emoji detection, duplicate keyword audit, and 1-click sanitize.
- **Purchasing Power Parity (PPP) Pricing Calculator:** Localized pricing recommendations across 30+ countries.
- **Zero-Auth Keyword Hints & Volume Radar:** Real-time autocomplete keyword mining and scoring.
- **AskRankly 2.0 Text-to-SQL Analyst & Executive Digest:** Read-only SQLite query generation and portfolio KPI summaries.

---

## [v2.0.0] — Portfolio ASO, Review Monitoring & Multi-Platform Upgrades

- **Portfolio ASO & Audit Intelligence:** Scheduled portfolio ASO jobs, grid/table view switcher, expanded AI models, and improved app filtering.
- **Metrics & Review Tracking:** Automated negative review watcher, revenue parsing/aggregations, and modular statistical utilities.
- **Architecture:** SQLite migrations, scraper caching, and resolver improvements.

---

## [v1.4.1] & [v1.4.0] — Integrated Notes & AI

- Integrated per-app Markdown notes with Git auto-sync (`gitNotes`), AI note assistant, and stability improvements.

---

## [v1.2.0] — [v1.0.0] — Initial Releases

- **v1.2.0:** Multi-platform dashboard refinements and retention analytics.
- **v1.1.0:** Apple App Store Connect integration, ntfy.sh push alerts, and scheduled polling.
- **v1.0.0:** Initial self-hosted Google Play Store analytics dashboard with GCS ingestion and Docker support.
