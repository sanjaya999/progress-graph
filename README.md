<p align="center">
  <img src="assets/icon.svg" width="64" height="64" alt="Progress Graph" />
</p>

<h1 align="center">Progress Graph</h1>

<p align="center">
  <strong>Open-source fitness, gym, calorie &amp; weighted habit progress tracker for Web, Android, and iOS.</strong>
</p>

<p align="center">
  This repository holds the Android and iOS app. The website and API live in <a href="https://github.com/sanjaya999/progress-graph-web"><code>sanjaya999/progress-graph-web</code></a>.
</p>

<p align="center">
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

<p align="center">
  <img src="docs/screenshots/mobile-overview-light.png" width="240" alt="Mobile Overview Light" />
</p>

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
- Organize goals into focused **Collections** (e.g. *30-Day Reading Sprint*, *Gym Routine*, *Deep Work*) with optional sprint start/target dates (`Day X of Y`).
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
- **Expo React Native** Android app with edge-to-edge bottom tab navigation, native haptics, and the Hermes engine.
- **120Hz High Refresh Rate**: Android runs at the panel's top mode (120Hz/144Hz) and iOS uses ProMotion (`CADisableMinimumFrameDurationOnPhone`). Animations use critically damped `Animated.spring` with `useNativeDriver: true`, because `Animated.timing` is capped at 60fps on React Native 0.76.
- **2 Resizable 4×2 Android Home Screen Widgets**: `MomentumWidget` and `TodaySnapshotWidget`.
- **Synced Reminders**: In-app notification bell + browser notifications on Web, and scheduled native Android push notifications (`expo-notifications`).
- **In-App APK Self-Updater**: Checks GitHub Releases via `/api/app/latest?channel=production|staging`, downloads with a live progress bar, and launches Android's native installer directly. Each build updates only from its own channel (see [Branches & releases](#branches--releases)).

---

## Architecture

```text
progress-graph/
├── packages/core/         # Shared TypeScript types, Zod schemas, scoring/gym/nutrition math & unit tests
├── apps/mobile/           # Expo React Native app, Home Screen Widgets, Push Reminders & In-App Updater
└── .github/workflows/     # Android & iOS CI, APK/IPA builds, OTA updates
```

- **API**: The app talks to the REST API in [`sanjaya999/progress-graph-web`](https://github.com/sanjaya999/progress-graph-web). It sends the session token as `Authorization: Bearer`, stored in SecureStore.
- **`packages/core`**: This repo owns its copy. The web repo has its own. When you change a shared type or schema, make the same change in both repos.

---

## Branches & releases

Every push that touches `apps/mobile/**` or `packages/core/**` on `main` or `staging` builds an APK in `android-apk-release.yml`. The branch decides which app you get.

| | `main` — Production | `staging` — Staging / testing |
|---|---|---|
| App name | `Progress Graph` | `Progress Graph Staging` |
| Android package | `com.sanjaya.progressgraph` | `com.sanjaya.progressgraph.staging` |
| Deep-link scheme | `progressgraph` | `progressgraph-staging` |
| GitHub Release | **Latest** release (`android-v*`) | **Pre-release** (`android-staging-v*`, `make_latest: false`) |
| API server | `https://progress-graph.vercel.app` | `https://progress-graph-staging.vercel.app` |
| Update check | `/api/app/latest?channel=production` | `/api/app/latest?channel=staging` |

Staging builds use `APP_VARIANT=staging` and install side by side with Production on the same phone. Test changes on `staging` first, then merge them to `main` to ship.

The branch also picks the API server that APK, IPA, and OTA builds bake in as `EXPO_PUBLIC_API_URL`. The `main` branch of `progress-graph-web` deploys `https://progress-graph.vercel.app`, and its `staging` branch deploys `https://progress-graph-staging.vercel.app`. To build against another server, run the workflow by hand and set `api_url`. A server URL saved in the app under **Profile → Server URL** still wins over the built-in default.

Ship an API change to the web repo's `staging` before the Staging app depends on it, and to its `main` before the Production app does.

Three layers keep the channels apart, so neither app can install the other's APK:

1. **Android OS**: The package IDs differ. Android treats the two apps as separate installs and refuses to install one over the other.
2. **Backend** (`src/lib/app-release.ts` in `progress-graph-web`): `/api/app/latest?channel=…` returns Production only from non-pre-releases without the `android-staging-` tag. It returns Staging only from pre-releases with that tag. It also picks only APK assets of the requested channel. A missing `channel` means `production`, so older installs keep working.
3. **Client** (`apps/mobile/src/lib/updateChannel.ts`): The app offers an update only when the response's `channel`, `packageName`, tag prefix, and APK file name all match its own build. Staging also requires an explicit `channel: "staging"`, so a server that ignores `?channel=` can never push a Production APK to Staging.

---

## Local Development

### Prerequisites
- Node.js `>= 22` and `pnpm >= 10`

### Run the app
```bash
pnpm install
pnpm dev:mobile
```

The app uses `https://progress-graph.vercel.app` unless you set `EXPO_PUBLIC_API_URL`. To run the API locally, see [`progress-graph-web`](https://github.com/sanjaya999/progress-graph-web).

### Verification
```bash
pnpm lint
pnpm --filter @progress-graph/core typecheck
pnpm --filter @progress-graph/core test
pnpm --filter @progress-graph/mobile typecheck
pnpm --filter @progress-graph/mobile test
```

`pnpm lint` runs ESLint 9 (flat config in `eslint.config.mjs`) across `packages/core` and `apps/mobile` with `--max-warnings 0`, so any warning fails. `Android CI` and `iOS CI` run the same lint on `main` and `staging`. The mobile config bans `Animated.timing` so a 60fps animation can't slip back in.

---

## License

MIT
