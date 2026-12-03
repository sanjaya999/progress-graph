<p align="center">
  <img src="assets/icon.svg" width="64" height="64" alt="Progress Graph" />
</p>

<h1 align="center">Progress Graph</h1>

<p align="center">
  <strong>Open-source fitness, gym, calorie &amp; weighted habit progress tracker for Web, Android, and iOS.</strong>
</p>

<p align="center">
  <a href="https://github.com/sanjaya999/progress-graph/actions/workflows/ci-web.yml"><img src="https://github.com/sanjaya999/progress-graph/actions/workflows/ci-web.yml/badge.svg" alt="Web CI" /></a>
  <a href="https://github.com/sanjaya999/progress-graph/actions/workflows/ci-android.yml"><img src="https://github.com/sanjaya999/progress-graph/actions/workflows/ci-android.yml/badge.svg" alt="Android CI" /></a>
  <a href="https://github.com/sanjaya999/progress-graph/actions/workflows/ci-ios.yml"><img src="https://github.com/sanjaya999/progress-graph/actions/workflows/ci-ios.yml/badge.svg" alt="iOS CI" /></a>
  <a href="https://github.com/sanjaya999/progress-graph/releases/latest"><img src="https://img.shields.io/github/v/release/sanjaya999/progress-graph?label=Android%20APK&color=111111" alt="Latest Android APK" /></a>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/license-MIT-111111.svg" alt="MIT License" /></a>
</p>

<p align="center">
  <a href="https://progress-graph.vercel.app"><strong>Live Web App</strong></a> ·
  <a href="https://github.com/sanjaya999/progress-graph/releases/latest"><strong>Download Android APK</strong></a> ·
  <a href="./docs/IOS_GUIDE.md"><strong>iOS Setup (Expo QR &amp; IPA)</strong></a> ·
  <a href="./CHANGELOG.md"><strong>Changelog</strong></a> ·
  <a href="./VERSIONING.md"><strong>Versioning</strong></a>
</p>

---

## Preview

<table>
  <tr>
    <td><strong>Web Dashboard (Light Mode)</strong></td>
    <td><strong>Web Dashboard (Dark Mode)</strong></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/web-overview-light.png" alt="Web Overview Light" /></td>
    <td><img src="docs/screenshots/web-overview-dark.png" alt="Web Overview Dark" /></td>
  </tr>
  <tr>
    <td><strong>Period Completion View (Dark Mode)</strong></td>
    <td><strong>Mobile Layout</strong></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/web-period-score-dark.png" alt="Period Score Dark" /></td>
    <td align="center"><img src="docs/screenshots/mobile-overview-light.png" width="240" alt="Mobile Overview Light" /></td>
  </tr>
</table>

---

## Core Features

### 1. Weighted Progress & Decline Engine
- Create **Daily**, **Weekly**, and **Monthly** plans with custom impact **weights (`1–10`)**.
- 1-tap check-ins with **3 honest states**:
  - **Done (`+weight`)** — pushes your Momentum Index up
  - **Semi-done (`0`)** — holds steady (50% period score without faking a full win)
  - **Not done (`-weight`)** — pulls your curve down proportionally to goal importance
- Toggle seamlessly between **Momentum Index** (cumulative progress/decline trajectory starting at `100.0`) and **Period Score (`0–100%`)** across `7D / 30D / 90D / All`.

### 2. Collections (Groups) & Streak Counters
- Organize goals into focused **Collections** (e.g. *IELTS 20-Day Sprint*, *Gym Routine*, *Deep Work*) with optional sprint start/target dates (`Day X of Y`).
- Every collection has its own **isolated graph, streak, and sprint tracker**, while **Overall Combined** tracks all active plans together so skipping one area honestly reflects on total achievement.
- Tracks both **Current Streak** and **Best Streak** overall and per collection.

### 3. Multi-Angle Analytics
- **Momentum Trajectory & Period Score** charts
- **90-Day Consistency Heatmap** (5-level daily intensity grid)
- **Collection Comparison** (net momentum & completion % side by side)
- **Day-of-Week Performance Pattern (`Mon–Sun`)**
- **Weighted Outcome Distribution (`Done` / `Semi` / `Miss`)**

### 4. Pro Gym Progress Tracker (Modular Enable/Disable)
- **Modular Toggles (`Profile → Modules & Units`)**: Enable or disable **Gym** and **Nutrition** anytime — disabled modules disappear completely from navigation and dashboards.
- **`kg` / `lb` Unit Switcher**: Canonical storage in `kg` converts all weights, PRs, volume totals, and charts losslessly.
- **76 Curated Gym Machines & Exercises** (Chest, Back, Shoulders, Legs, Arms, Core) with crisp custom vector equipment icons + **Custom Machine Creator**.
- **Set-by-Set Workout Logger**: Split presets (`Push`, `Pull`, `Legs`, `Upper`, `Lower`), auto-filled previous-session sets, warmup flags, automatic **Estimated 1RM (Epley)** & **PR** detection, **Per-Machine Strength Progression**, and **Weekly Volume** charts.

### 5. Hiatus-Grade Nutrition & Body Tracker
- Daily calorie & macro targets (**Protein / Carbs / Fat**), 61 curated whole foods + custom foods + favorites, **Saved Meals** (1-tap combo logging), **Copy Yesterday**, `+250ml / +500ml` water tracking, and **Body Weight** with a **7-day moving average** curve.

### 6. Native Android App, Home Screen Widgets & Self-Updater
- **Expo React Native** Android app with edge-to-edge bottom tab navigation, native haptics, Hermes engine, and **120Hz/144Hz high-refresh-rate** display support.
- **2 Resizable 4×2 Android Home Screen Widgets**: `MomentumWidget` and `TodaySnapshotWidget`.
- **Synced Reminders**: In-app notification bell + browser notifications on Web, and scheduled native Android push notifications (`expo-notifications`).
- **In-App APK Self-Updater**: Checks GitHub Releases via `/api/app/latest`, downloads with a live progress bar, and launches Android's native installer directly.

---

## Architecture

```text
progress-graph/
├── packages/core/         # Shared TypeScript types, Zod schemas, scoring/gym/nutrition math & unit tests
├── apps/web/              # Next.js 16 App Router (Web UI + Serverless REST API + Drizzle ORM for Neon Postgres)
├── apps/mobile/           # Expo React Native Android app, Home Screen Widgets, Push Reminders & In-App Updater
├── scripts/               # End-to-end regression suite (scripts/regression-e2e.mjs)
└── .github/workflows/     # PR regression CI gate & automated Android APK GitHub Releases
```

- **Auth & Security**: Salted `scrypt` password hashing, signed HS256 JWTs (`HttpOnly` cookies for Web, `Authorization: Bearer` in Android SecureStore), PKCE Google OAuth, strict Zod validation, and user-scoped Drizzle ORM queries.

---

## Local Development

### Prerequisites
- Node.js `>= 22` and `pnpm >= 10`
- A PostgreSQL database (e.g. [Neon](https://neon.tech))

### Setup
```bash
pnpm install
cp apps/web/.env.example apps/web/.env.local
# Fill DATABASE_URL and AUTH_SECRET (plus optional GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET)
pnpm --filter @progress-graph/web exec drizzle-kit push
pnpm dev:web
```

### Verification & Regression Suite
```bash
pnpm --filter @progress-graph/core test
pnpm --filter @progress-graph/web test
pnpm --filter @progress-graph/core typecheck
pnpm --filter @progress-graph/web typecheck
pnpm --filter @progress-graph/mobile typecheck
pnpm --filter @progress-graph/web build
node scripts/regression-e2e.mjs
```

---

## License

MIT
