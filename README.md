<img src="images/logo.png" alt="AppRankly Logo" width="128">

# AppRankly — Open-Source Mobile App Analytics & ASO Dashboard

> **Self-hosted iOS & Android analytics toolkit.** A private, unified alternative to App Store Connect and Google Play Console — keep 100% of your data and credentials on your own server.

<p align="center">
  <a href="https://zmsp.github.io/AppRankly/#demo"><img src="https://img.shields.io/badge/demo-live%20interactive-success?style=flat-square" alt="Live Demo"></a>
  <a href="https://github.com/zmsp/AppRankly/pkgs/container/apprankly"><img src="https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fghcr-badge.elias.eu.org%2Fapi%2Fzmsp%2FAppRankly%2Fapprankly&query=%24.downloadCount&label=docker%20pulls&style=flat-square&color=blue&logo=docker&logoColor=white" alt="Docker Pulls"></a>
  <a href="https://ca.unraid.net/apps/apprankly-1bdjnw60t14ouy"><img src="https://img.shields.io/badge/unraid-community%20apps-orange?style=flat-square" alt="Unraid Template"></a>
  <a href="https://github.com/zmsp/AppRankly/releases"><img src="https://img.shields.io/github/v/release/zmsp/AppRankly?style=flat-square" alt="Latest Version"></a>
  <a href="https://github.com/zmsp/AppRankly/blob/main/LICENSE"><img src="https://img.shields.io/badge/License-AGPL_v3-blue.svg?style=flat-square" alt="License: AGPL v3"></a>
  <a href="https://github.com/zmsp/AppRankly/stargazers"><img src="https://img.shields.io/github/stars/zmsp/AppRankly?style=flat-square" alt="GitHub Stars"></a>
</p>

---

### Privacy-First Cross-Platform Analytics & Keyword Intelligence

Stop context-switching between App Store Connect and Google Play Console. **AppRankly** unifies your iOS and Android app performance into a single, sleek, self-hosted dashboard. Monitor **installs, uninstalls, active devices, retention cohorts, user survival curves, and release markers** side-by-side.

Features an **AI-Assisted ASO Studio** for zero-cost store autocomplete keyword discovery, keyword ranking checks, competitor comparisons, and metadata listing audits using your choice of OpenAI, Anthropic, or Gemini — with 100% of your analytics and API keys remaining securely on your server.

**[▶ Try the Live Interactive Demo](https://zmsp.github.io/AppRankly/#demo)** — no installation required, pre-loaded with sample data.

### Video Walkthrough

<p align="center">
  <a href="https://youtu.be/EZmjTz64r7I">
    <img src="https://img.youtube.com/vi/EZmjTz64r7I/maxresdefault.jpg" alt="Watch the AppRankly Demo on YouTube" width="760">
  </a>
  <br>
  <a href="https://youtu.be/EZmjTz64r7I"><strong>▶ Watch the AppRankly Video Demo on YouTube</strong></a>
</p>

---

## 📖 Table of Contents
* [Screenshots](#screenshots)
* [Quick Start](#quick-start)
* [Key Features](#key-features)
* [Authentication & Credentials Setup](#authentication--credentials-setup)
* [Configuration Reference](#configuration-reference)
* [Headless CLI Utility](#headless-cli-utility)
* [MCP Server (Antigravity / AI Agents)](#mcp-server-antigravity--ai-agents)
* [Architecture & Tech Stack](#architecture--tech-stack)
* [Troubleshooting & FAQ](#troubleshooting--faq)
* [Contributing & Support](#contributing)

---

## Screenshots

![AppRankly Dashboard Showcase Carousel](images/screenshot/carousel.gif)

<details>
<summary>**📷 Click to view individual full-resolution screenshots**</summary>

### Unified Analytics Dashboard
Installs, uninstalls, active devices, and country breakdowns across Google Play & Apple App Store in one glassmorphic interface.
![Overview Dashboard](images/screenshot/overview.png)

### Detailed App Metrics
Per-app drill-down: version performance, daily trends, retention, and country-level distribution.
![App Details View](images/screenshot/app_details.png)

### Retention & User Survival Analytics
Cohort retention heatmaps, active retention proxies, survival curves, stickiness index, and churn risk intelligence.
![Retention Analytics](images/screenshot/retention.png)

### AI-Powered ASO Studio
Mine store autocomplete for zero-cost keyword discovery, check keyword ranks, audit listing health, and generate metadata variants with your choice of AI provider (OpenAI, Anthropic, or Gemini).
![AI-Powered ASO Studio](images/screenshot/aso_screenshot.png)

### Screenshot Studio
Design App Store & Google Play promotional screenshots with device bezels, AI-generated copy, multi-language localization, live store previews, and 1-click PNG/ZIP export.
![Screenshot Studio](images/screenshot/screenshot_studio.png)

### Reports & Data Exports
Export overview stats, daily trends, dimension breakdowns, or full raw data archive bundles for offline analysis.
![Reports & Data Exports](images/screenshot/reports.png)

### Configuration Editor
Form editor, raw JSON manager, test connection tools, and built-in setup guide for credentials and data sources.
![Configuration Editor](images/screenshot/config.png)

### Metrics Glossary & Formulas
Authoritative mathematical formulas, interpretation guides, platform origins, and data lag disclosures used to compute metrics.
![Metrics Glossary & Formulas](images/screenshot/glossary.png)

</details>

---

## Quick Start

Pick your preferred deployment method. Note where `config.json` lives for each ecosystem:

| Deployment Method | Directory for `config.json` | Default Dashboard URL |
| :--- | :--- | :--- |
| **Docker Compose** | `./config/` | `http://localhost:3000` |
| **Pre-built Image (`docker run`)** | `./data/config/` | `http://localhost:3000` |
| **Unraid** | `/mnt/user/appdata/AppRankly/config/` | `http://[SERVER-IP]:3020` |
| **Docker Compose (Source Build)** | `./config/` | `http://localhost:3000` |
| **Local Node.js Development** | `./data/config/` | `http://localhost:3000` |

> [!IMPORTANT]
> **Prerequisite:** AppRankly fetches data directly from official store APIs (Google Cloud Storage reports and Apple App Store Connect API) to ensure complete privacy. Before launching, configure your access keys following the [Credentials Setup](#authentication--credentials-setup) guide.

### Option 1: Docker Compose (Recommended)

```bash
# 1. Clone the repository
git clone https://github.com/zmsp/AppRankly.git
cd AppRankly

# 2. Setup config files (mounts ./config into the container)
mkdir -p config/keys
cp example.config.json config/config.json
# Edit config/config.json and place API key files (.json for Google, .p8 for Apple) in config/keys/

# 3. Launch the container stack
docker compose up -d
```

Access the dashboard at **http://localhost:3000**.

### Option 2: Pre-built Docker Image

```bash
# 1. Pull the container
docker pull ghcr.io/zmsp/apprankly:main

# 2. Prepare data directory mappings
mkdir -p data/config/keys
cp example.config.json data/config/config.json
# Edit data/config/config.json and place API keys in data/config/keys/

# 3. Spin up the container
docker run -d \
  --name AppRankly \
  -p 3000:3000 \
  -v $(pwd)/data:/app/data \
  -e JWT_SECRET="your-secure-random-secret" \
  ghcr.io/zmsp/apprankly:main
```

### Option 3: Unraid

AppRankly is available natively via [Unraid Community Applications](https://ca.unraid.net/apps/apprankly-1bdjnw60t14ouy).

1. Search for **AppRankly** in your Unraid **Apps** tab and click Install.
2. *Alternative Manual Setup:* Download the XML template directly:
```bash
curl -o /boot/config/plugins/dockerMan/templates-user/apprankly.xml https://raw.githubusercontent.com/zmsp/AppRankly/main/unraid/apprankly.xml
```

3. Set appropriate permissions for the mapped directory: `chown -R 1000:1000 /mnt/user/appdata/AppRankly/`
4. Access via `http://[YOUR-SERVER-IP]:3020`.

*(See the detailed [unraid/README.md](unraid/README.md) for deeper customization options).*

### Option 4: Local Node.js Development

Requires Node.js 20+ (**Node 22.5+ highly recommended** — the SQLite caching layer relies on native `node:sqlite` features and safely degrades on older versions).

```bash
git clone https://github.com/zmsp/AppRankly.git
cd AppRankly

# Setup local workspace configuration
mkdir -p data/config/keys
cp example.config.json data/config/config.json

# Install workspace & UI dependencies, then launch development hot-reload
cd app && npm install
npm --prefix frontend install
npm run dev
```

---

## Key Features

* 🎯 **Unified Cross-Platform Core**: Access installs, uninstalls, active devices, software upgrades, revenue, and country/device breakdowns across Google and Apple under one cohesive UI.
* 🤖 **AI-Powered ASO Studio & AskRankly 2.0**: Autocomplete keyword mining, keyword difficulty & rank checks, competitor changelog monitoring, localization matrix, metadata policy linter, and Text-to-SQL analyst. Use **OpenAI, Anthropic, or Gemini** natively.
* 🎨 **Built-in Screenshot Studio**: Design App Store & Google Play promotional screenshots with device bezels, AI-generated copy, 1-click localization, live store previews, and PNG/ZIP export.
* 📈 **Zero-SDK Growth Tools**: Smart redirect campaign links (`/c/:slug`) with click attribution and Purchasing Power Parity (PPP) pricing calculator across 30+ countries.
* ⚡ **Zero-Dependency SQLite Cache**: Store historical metrics, aggregates, and expensive AI results safely inside `node:sqlite` so you never pay double API bills or redundant fetch times.
* 📝 **Contextual Notebooks**: Save persistent notes per application (with optional `gitNotes` auto-sync) to mark feature additions or marketing campaigns directly inline with data trends.
* 🔔 **Smart Alerts & Webhooks**: Automated cron sync cycles with single-digest store updates, anti-spam thresholds (`notifications`), and multi-channel delivery via [ntfy.sh](https://ntfy.sh/), Discord/generic webhooks, Slack, or Telegram.
* 🚀 **Release Tracking**: Tag specific application releases or let the app auto-detect updates to trace impact visually across data timelines.
* 🐙 **GitHub Repository & Ecosystem Tracking**: Monitor stars, forks, watchers, and open issues/PRs alongside daily package downloads (npm, PyPI, RubyGems, Docker) with historical trend modals and automated daily delta snapshots.
* 🔌 **Zero-Dependency MCP Server**: Connect Antigravity, Claude Desktop, or Cursor directly to your AppRankly instance via stdio MCP ([app/mcp.js](app/mcp.js)).
* 🛠 **Headless CLI Companion**: Pull data payloads, migrate states, or perform manual historical database backfills over custom chron ranges using a scriptable terminal tool.

---

## Authentication & Credentials Setup

### 1. Google Play (via GCS reports)

Google Play exports structured performance metrics into a private Google Cloud Storage bucket daily. AppRankly authenticates against this bucket securely.

1. **Generate a GCP Service Account Key**:
* Visit the [Google Cloud IAM Console](https://console.cloud.google.com/iam-admin/serviceaccounts) and create a service account (e.g., `playstore-stats-reader`).
* Navigate to **Keys** → **Add Key** → **Create New Key (JSON)**. Save this file to your mapped volume as `keys/google_key.json`.

2. **Assign Play Console Access**:
* Navigate to the [Google Play Console](https://play.google.com/apps/publish) → **Users and Permissions** and invite the newly created service account email.
* Assign the **"View app information and download bulk reports (read-only)"** permissions.
* *Note: Permissions across GCS can sometimes take up to 24 hours to replicate completely.*

3. **Capture Your Bucket Endpoint**:
* In the Play Console, head to **Download reports** → **Statistics** and select **Copy Cloud Storage URI** (e.g., `gs://pubsite_prod_12345678/stats/installs/`).
* Your target bucket name is the unique string value located between `gs://` and the subsequent forward slash.

### 2. Apple App Store Connect (via API)

1. Navigate to [App Store Connect](https://appstoreconnect.apple.com/) → **Users and Access** → **Integrations (Keys)**.
2. Generate an API Key with the **Sales and Reports** access role.
3. Download the provided `.p8` credential token into your designated `keys/` directory mapping.
4. Record the **Issuer ID** listed at the top of the interface and the specific 10-character **Key ID**.

### 3. GitHub (for Notes Sync)

AppRankly can sync your application notes and marketing records to a private GitHub repository, ensuring your annotations are versioned and backed up.

1. **Create a Repository**: Create a private repository on GitHub (e.g., `my-app-notes`).
2. **Generate a Personal Access Token**:
   * Visit [GitHub Token Settings](https://github.com/settings/tokens).
   * Click **Generate new token (classic)**.
   * Scope: Select **'repo'** (Full control of private repositories).
   * Copy the generated token (this will be used as your `password` in the config).
3. **Configure in AppRankly**: Add the `gitNotes` block to your `config.json` as shown in the [Configuration Reference](#configuration-reference).

---

## Configuration Reference

Duplicate `example.config.json` inside your designated configuration target directory and adjust the payload schema values:

```json
{
  "name": "Production Apps",
  "projectID": "your-gcp-project-id",
  "bucketName": "pubsite_prod_12345678",
  "keyFilePath": "keys/google_key.json",
  "appleIssuerId": "xxxx-xxxx-xxxx-xxxx",
  "appleKeyId": "XXXXXXXXXX",
  "appleVendorId": "85000000",
  "keyFilePath_apple": "keys/apple_key.p8",
  "PlaystoreConsoleUrl": "https://play.google.com/console/u/0/developers/123456",
  "ntfyTopic": "",
  "notifications": {
    "enabled": true,
    "events": {
      "statsDigest": true,
      "churnAnomaly": true,
      "negativeReviews": true,
      "rankSwings": true,
      "githubGrowth": true
    },
    "minDailyInstalls": 0,
    "minRankSwing": 5,
    "maxNegativeReviewRating": 2,
    "minCooldownMinutes": 0
  },
  "webhookUrl": "",
  "slackWebhookUrl": "",
  "telegram": {
    "botToken": "",
    "chatId": ""
  },
  "refreshIntervalHours": 1,
  "statsCheckRangeDays": 30,
  "activeStartHour": 9,
  "activeEndHour": 20,
  "timezone": "America/New_York",
  "asoWatchCountries": ["us"],
  "appMetadata": {
    "com.example.app": { "consoleAppId": "123456" }
  },
  "combinedApps": [
    {
      "name": "My Cross-Platform App",
      "android": "com.example.app",
      "ios": "com.example.app.ios"
    }
  ],
  "ignoredPackages": ["com.example.testapp"],
  "ai": {
    "defaultProvider": "openai",
    "providers": {
      "openai":    { "apiKey": "sk-...", "model": "gpt-4o-mini" },
      "anthropic": { "apiKey": "sk-ant-...", "model": "claude-3-5-haiku-latest" },
      "gemini":    { "apiKey": "...", "model": "gemini-2.5-flash-lite" }
    }
  },
  "githubRepos": [
    "https://github.com/youruser/your-repo"
  ],
  "gitNotes": {
    "remoteUrl": "https://github.com/youruser/your-notes-repo.git",
    "username": "your-github-username",
    "password": "your-personal-access-token",
    "branch": "main"
  }
}
```

### Configuration Fields

| Field | Context Ecosystem | Purpose and Definition | Mandate |
| --- | --- | --- | --- |
| `name` | Core Environment | Human-readable identity tag for the accounts dashboard. | Required |
| `projectID` | Google Play | The target identifier matching your Google Cloud Console project. | Optional |
| `bucketName` | Google Play | Extracted Cloud Storage ID value containing metric exports. | Optional |
| `keyFilePath` | Google Play | Relative directory reference parsing your Google IAM `.json` token file. | Optional |
| `PlaystoreConsoleUrl` | Google Play | Base Play Console URL for deep-linking to app dashboards from the UI. | Optional |
| `appleIssuerId` | App Store Connect | Universal API UUID extracted from your Connect keys management area. | Optional |
| `appleKeyId` | App Store Connect | Explicit 10-character reference code matching your downloaded key token. | Optional |
| `appleVendorId` | App Store Connect | 8-digit Apple Vendor Number for downloading sales and financial reports. | Optional |
| `keyFilePath_apple` | App Store Connect | Relative directory reference parsing the generated `.p8` access key. | Optional |
| `ntfyTopic` | Alert Framework | Unique secret path defining your ntfy.sh subscription string. Leave empty `""` to turn off. | Optional |
| `notifications` | Alert Framework | Master `enabled` switch, per-event toggles (`statsDigest`, `churnAnomaly`, `negativeReviews`, `rankSwings`, `githubGrowth`), and anti-spam thresholds (`minDailyInstalls`, `minRankSwing`, `maxNegativeReviewRating`, `minCooldownMinutes`). | Optional |
| `webhookUrl` | Alert Framework | Discord or generic webhook URL for daily briefs and alerts. | Optional |
| `slackWebhookUrl` | Alert Framework | Dedicated Slack Incoming Webhook URL for channel alerts. | Optional |
| `telegram` | Alert Framework | Object with `botToken` and `chatId` for Telegram bot alerts. | Optional |
| `refreshIntervalHours` | Worker Lifecycle | Defines the lookup intervals checking for fresh metrics upstream. | Default: `1` |
| `statsCheckRangeDays` | Data Aggregation | Window depth processing past timeline metrics during cron sync updates. | Default: `30` |
| `activeStartHour` / `activeEndHour` | Worker Lifecycle | Local hours (`0`–`23`) when background checks and alerts are active. | Default: `9` / `20` |
| `timezone` | Worker Lifecycle | Optional IANA timezone string (e.g. `America/New_York`, `UTC`) for active hours. | Server local time |
| `asoWatchCountries` | ASO Scheduler | Array of 2-letter storefront codes checked during scheduled keyword rank tracking. | Default: `["us"]` |
| `appMetadata` | Google Play | Per-package map storing `consoleAppId` for Play Console deep links. | Optional |
| `combinedApps` | Cross-Platform | Array of `{ name, android, ios }` pairings to merge Android and iOS app stats. | Optional |
| `ignoredPackages` | Filtering | Array of package names or bundle IDs excluded from metrics and alerts. | Optional |
| `githubRepos` | Ecosystem Tracking | Array of GitHub repository URLs to poll and monitor for stars, forks, and package download volume. | Optional |
| `gitNotes` | Version Control | Configuration for syncing local notes to a remote Git repository (GitHub/GitLab). | Optional |
| `ai` | Optimization Lab | Object mappings storing `defaultProvider`, API keys, and model IDs across OpenAI, Anthropic, and Gemini. | Optional |

---

## Headless CLI Utility

Run maintenance operations, sync metrics, or handle migrations cleanly via the integrated command interface:

```bash
# Sync + verify configuration against index position zero
node app/cli.js -s 0

# Target historical sync tasks by custom environment name
node app/cli.js -s "Production Apps"

# Fully decoupled ingestion parameters bypassing file configurations
node app/cli.js \
  --key="data/config/keys/google_key.json" \
  --projectID="your-gcp-project-id" \
  --bucketName="pubsite_prod_12345678" \
  --packageName="com.example.app"

# Poll all configured GitHub repositories and record snapshot deltas
node app/cli.js github-poll

# Print summary metrics for tracked repositories and ecosystem downloads
node app/cli.js github-stats
```

### Internal Engine Maintenance Targets

Execute these utilities directly from inside the localized `/app` path workspace:

```bash
npm run db:migrate    # Force target and process outstanding schema changes
npm run db:backfill   # Pull file archives historically (e.g., cli.js backfill --since YYYY-MM)
npm run db:status     # Output active table indices, row weight, and localized scope coverage
npm run cache:clear   # Drop cached timeline states to force total downstream cache regeneration
```

---

## MCP Server (Antigravity / AI Agents)

AppRankly includes a zero-dependency stdio MCP server ([app/mcp.js](app/mcp.js)) that connects AI agents (Antigravity, Claude Desktop, Cursor) to your AppRankly server over HTTP or local SQLite.

### Exposed Tools (6)

Grouped by domain to keep MCP schema token usage low. Legacy tool names remain accepted by `tools/call`.

| Tool | Actions (`action`) | Required | Key Optional Args |
|---|---|---|---|
| `list_apps` | — | — | — |
| `keywords` | `list`, `add`, `remove`, `track`, `prune` | `action`, `packageName` | `platform`, `keywords`, `tracked`, `trackedOnly`, `keywordId`, `term`, `cluster`, `unrankedDays`, `mode`, `dryRun` |
| `research_keywords` | `difficulty`, `suggest` | `action` | `keyword`, `packageName`, `country`, `lang`, `limit`, `includeAutocomplete` |
| `ranks` | `check`, `history` | `action` | `packageName`, `countries`, `country`, `keywordId`, `days`, `topN`, `swingThreshold` |
| `competitors` | `add`, `remove`, `scan`, `changelog`, `gap` | `action` (`packageName` for all except `scan`) | `packageName`, `platform`, `competitorPackage`, `competitorKey`, `competitorKeys`, `refresh` (`true` re-scans live listings in `gap`), `limit` |
| `store_metadata` | `lint`, `matrix`, `translate` | `action`, `packageName` | `platform`, `title`, `subtitle`, `shortDescription`, `keywords`, `description`, `promoText`, `days`, `targetLocales`, `sourceMetadata`, `provider`, `model` |

#### Auto-Scan Schedule & Manual Triggers
- **Background schedule**: Periodic scheduler ticks every `refreshIntervalHours` (`STATS_REFRESH_HOURS`, default `1h`) and runs batched ASO scans (`ranks` + competitor changelog diff checks) once per `asoCheckIntervalHours` (`ASO_CHECK_INTERVAL_HOURS`, default `24h`).
- **On competitor add**: Performs 1 initial baseline store scrape; does not auto-run keyword gap extraction or rank checks.
- **Trigger manually via MCP**:
  - `competitors` (`action: "scan"`): Run live changelog diff scan (`packageName` optional; omits = all apps).
  - `competitors` (`action: "gap"`, `refresh: true`): Re-scrape live competitor listings and extract `missing` / `underIndexed` / `covered` keywords.
  - `ranks` (`action: "check"`): Run tracked keyword rank scan immediately.

### Antigravity Configuration (`~/.gemini/antigravity/mcp_config.json`)

**Option 1 — Download standalone MCP client from your running server (zero repo clone, zero `npm install`):**
```bash
curl -fsSL https://your-apprankly-server.com/mcp.js -o ~/.apprankly-mcp.js
```

Then add to `~/.gemini/antigravity/mcp_config.json` (single-password admin auth — omit `APPRANKLY_USERNAME`):

```json
{
  "mcpServers": {
    "apprankly-aso": {
      "command": "node",
      "args": [
        "/Users/YOUR_USER/.apprankly-mcp.js"
      ],
      "env": {
        "APPRANKLY_URL": "https://your-apprankly-server.com",
        "APPRANKLY_PASSWORD": "your-admin-password"
      },
      "trust": true
    }
  }
}
```

**Option 2 — Run via `npx` without cloning:**
```json
{
  "mcpServers": {
    "apprankly-aso": {
      "command": "npx",
      "args": ["-y", "github:zmsp/AppRankly"],
      "env": {
        "APPRANKLY_URL": "https://your-apprankly-server.com",
        "APPRANKLY_PASSWORD": "your-admin-password"
      },
      "trust": true
    }
  }
}
```

- **Team User Auth**: Also set `"APPRANKLY_USERNAME": "your-username"` if using a multi-tenant team account.
- **Pre-issued JWT**: Set `"APPRANKLY_TOKEN"` instead of `"APPRANKLY_PASSWORD"`.
- **Direct Local DB**: Omit `APPRANKLY_URL` to read/write local SQLite directly.

---

## Architecture & Tech Stack

* **Backend Application Core**: Node.js 20+ alongside Express. Secured with JWT tokens. Employs zero-native dependency performance pipelines like `node:sqlite`, raw UTF-16 streaming buffers using Fast-CSV, and native cryptographic integrations signing asymmetric ES256 tokens for Apple integrations.
* **User Interface Engineering**: React 18 powered alongside Vite. Implements fully dynamic visual charting using `react-chartjs-2` running over an adaptive Tailwind CSS engine optimized for fluid dark environments.
* **Scraping, Optimization & LLM Adapters**: Integrates multi-channel store hooks parsing active listings data concurrently while standardizing multi-tenant inference models cleanly across the native SDK layers of OpenAI, Anthropic, and Google Gemini.

### Flow Architecture

```mermaid
graph TD
    User([Browser]) --> SPA["React SPA"]
    SPA <-->|"JWT API"| API["Express Server"]

    subgraph Backend["Node.js Backend Engine"]
        direction TB
        API --> Resolver["Data Resolver"]
        API --> ASO["ASO Studio"]
        API --> Notes["Notes Module"]
        
        DB[("SQLite Cache")] <--> Resolver
        DB <--> Notes
        
        Scheduler["Cron Sync"] --> Resolver
        CLI["CLI Utility"] --> Resolver
    end

    %% Grouping External Integrations Vertically
    subgraph Integrations["Subsystems & Integrations"]
        direction TB
        
        subgraph Metrics["Metric Sources"]
            GCS[("Google Play GCS")] <--> Resolver
            ASC[("App Store API")] <--> Resolver
        end

        subgraph Intelligence["AI & Intelligence"]
            Scrape["Store Scrapers"] <--> ASO
            AI{{"AI: LLM Models"}} <--> ASO
        end

        subgraph Persistence["Notes & Sync"]
            Git[("GitHub Remote")] <--> Notes
            FS[("Markdown Files")] <--> Notes
        end
    end

    SPA -.->|"static"| Pages[("GitHub Pages")]
```

---

## Troubleshooting & FAQ

- **Google Play GCS 403 / Empty Reports:** Newly invited service accounts in Google Play Console can take up to **24 hours** for Cloud Storage permissions to propagate. Verify `bucketName` is only the ID after `gs://` (without trailing slashes).
- **Apple App Store Connect Auth / Missing Revenue:** Ensure your API key has the **Sales and Reports** role, `appleVendorId` is set (8-digit Vendor Number from *Payments and Financial Reports*), and `keyFilePath_apple` points to the `.p8` file inside `config/keys/`.
- **Docker / Unraid Permission Errors (`EACCES`):** The container runs as UID `1000`. Run `chown -R 1000:1000` on your mapped `config/` and `data/` directories.
- **Node.js SQLite Errors Locally:** Local Node.js development requires Node 20+, with **Node 22.5+ recommended** for native `node:sqlite`.

---

## Contributing

We love contributions! Review our detailed [CONTRIBUTING.md](CONTRIBUTING.md) to learn how to prepare local tracking environments, map diagnostic test workflows, and open up performance patches inside our pipelines cleanly.

For security concerns, vulnerabilities, and disclosures, please see our [Security Policy](SECURITY.md).

---

## ☕ Support & Ecosystem

Discover additional utilities and self-hosted tools on my homepage at **[apps.shahadat.us](https://apps.shahadat.us/)** or support ongoing open-source maintenance here:

---

## License

AppRankly is distributed as open-source software protected under the terms of the **[GNU Affero General Public License v3.0 (AGPL-3.0)](LICENSE)**.
