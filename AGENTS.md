# AGENTS.md — Progress Graph Engineering Guide

This repository contains the **Progress Graph** Android and iOS app (Expo, with Home Screen Widgets), its TypeScript core, and the Rust desktop client (GPUI). The website and REST API live in [`sanjaya999/progress-graph-web`](https://github.com/sanjaya999/progress-graph-web) (Next.js on Vercel + Neon Postgres). Every coding agent (Antigravity, Claude, Codex, Cursor, etc.) working in this repo MUST follow these conventions.

---

## 0. Default Agent Plugin: `pstack` (`/poteto-mode`)

- **`pstack`** (`cursor/plugins/pstack`, MIT) is installed **locally** (gitignored) in `.pstack/` and symlinked to `.agents/skills`, `.claude/skills`, and `.cursor/skills`.
- If `.pstack/` is missing on a fresh clone, install it locally with `bash scripts/install-pstack.sh` (or `pnpm setup:pstack`) before starting work. Do NOT commit `.pstack/` into Git.
- **Mandatory Default**: Every agent, spawned subagent, and PR contributor MUST read `.pstack/skills/poteto-mode/SKILL.md` before working on non-trivial features, bugs, refactors, or reviews, and apply `pstack` principles (boundary discipline, blast-radius checks, verification-first, zero AI slop).

---

## 1. Repository Architecture & Folder Structure

```text
progress-graph/
├── packages/
│   └── core/                    # @progress-graph/core — pure TypeScript domain logic
│       └── src/
│           ├── types.ts         # Shared domain & API DTO types
│           ├── schemas.ts       # Strict Zod v4 request/payload schemas
│           ├── periods.ts       # Timezone-safe YYYY-MM-DD / ISO week / YYYY-MM helpers
│           ├── scoring.ts       # Weighted Momentum Index, Period Score, Streaks, Multi-Angle Analytics
│           ├── foods.ts         # Curated starter food nutrition catalog
│           └── __tests__/       # Vitest unit tests (must stay 100% green)
├── apps/
│   ├── desktop/                 # Rust and GPUI for Linux, Windows and macOS
│   └── mobile/                  # @progress-graph/mobile — Expo React Native Android App
│       ├── app/                 # Expo Router tabs (Today, Plans, two chosen ones, All) & modals
│       ├── src/lib/             # API client, SecureStore auth, theme, notifications, in-app APK updater
│       ├── src/features/        # Feature components (charts, goals, collections, nutrition, updates)
│       ├── src/widgets/         # Native Android Home Screen Widgets (react-native-android-widget)
│       └── plugins/             # Expo config plugins (e.g. withHighRefreshRate.js)
├── .github/workflows/
│   ├── ci-android.yml           # PR & push gate on main and staging (typecheck, lint, tests, Android bundle)
│   ├── ci-ios.yml               # The same gate with an iOS bundle
│   ├── android-apk-release.yml  # Android APK Gradle build & GitHub Release publisher
│   ├── ios-ipa-release.yml      # Manual unsigned iOS IPA build
│   └── mobile-ota-update.yml    # Android OTA update publisher (JS & assets)
├── VERSIONING.md                # Semantic versioning & release rules
└── CHANGELOG.md                 # Human-readable release history
```

### API servers

Every APK, IPA, and OTA build bakes in `EXPO_PUBLIC_API_URL` by branch. A `workflow_dispatch` `api_url` input overrides it.

| App branch | API server | Deployed from |
|---|---|---|
| `main` | `https://progress-graph.vercel.app` | `progress-graph-web` `main` |
| `staging` | `https://progress-graph-staging.vercel.app` | `progress-graph-web` `staging` |

A server URL the user saved in **Profile → Server URL** overrides the built-in default.

---

## 2. Non-Negotiable Engineering Rules

1. **Single Source of Truth (`@progress-graph/core`)**:
   - All scoring math, streak rules, period key logic, Zod schemas, and shared DTOs MUST live in `packages/core`. Never duplicate scoring math in `apps/mobile`.
   - This repo owns its copy of `packages/core`, and `progress-graph-web` owns another. When you change a shared type or schema, make the same change in both repos.
2. **API Changes Ship Server First**:
   - API, database, and auth changes belong in `progress-graph-web` and follow its rules.
   - Ship an API change to the web repo's `staging` before the Staging app depends on it, and to its `main` before the Production app does.
   - Installed apps keep running older builds, so the app must tolerate responses from the server version before and after a change.
3. **Security Hygiene**:
   - Never commit `.env`, `.env.local`, keystores, or credentials.
4. **UI/UX Design Standard (Airbnb × Uber Minimalism — Zero AI Slop)**:
   - **Light Mode**: Pure `#FFFFFF` canvas, `#222222` primary ink, `#717171` secondary ink, `#EBEBEB` `1px` hairline dividers, soft real-world elevation shadows (`0 2px 8px rgba(0,0,0,0.06)`). No beige/milky tints, no purple gradients, no cluttered bento card-soup.
   - **Dark Mode**: True `#000000` obsidian canvas, `#FFFFFF` primary ink, `#A1A1AA` secondary ink, `#262626` hairlines.
   - **Color Discipline**: Monochrome structure; reserve semantic colors strictly for real progress/decline data (`done` climbing, `semi` steady, `miss` declining). They come only from `statusColors()` in `apps/mobile/src/lib/palette.ts`: calm, low-chroma tones of fixed hues (tone 40 in light mode, 80 in dark), harmonized toward the wallpaper's hue (at most 15°) under Material You, and at least 4.5:1 on every surface. Never hard-code a status hex or add a per-component status color. No tinted status badges: show a change as a colored arrow and number with the word in secondary ink, on a hairline pill if it needs a container.
   - **Switches**: Use `Toggle` from `src/components/ui.tsx`, never React Native's `Switch`.
   - **Precision & Feel**: Strict `tabular-nums` on every metric, consistent radii (`12px` / `16px` / `9999px`), crisp tactile press states (`active:scale-[0.98]` / native haptics), floating bottom bar with Today, Plans, two tabs the person chooses, and All.
   - **120Hz Mobile Animation Rule**: Always use critically damped `Animated.spring` (`useNativeDriver: true`) — never `Animated.timing` — for mobile UI animations, because React Native 0.76's `FrameBasedAnimationDriver` quantizes `Animated.timing` to 60fps whereas `SpringAnimation` steps on every native 120Hz/144Hz vsync.

---

## 3. Mandatory Verification Before Merging Any PR or Deploying

For desktop-only changes, use the Desktop and Desktop media workflows. Keep Cargo lockfiles in Git and run desktop builds and tests on GitHub-hosted runners. Use synthetic accounts on a local mock server. Both hosted APIs contain real data.

For mobile or shared TypeScript changes, run and verify ALL of the following before completing any feature or PR:

```bash
pnpm install --frozen-lockfile
pnpm lint
pnpm --filter @progress-graph/core typecheck
pnpm --filter @progress-graph/core test
pnpm --filter @progress-graph/mobile typecheck
pnpm --filter @progress-graph/mobile test
(cd apps/mobile && CI=1 npx expo export --platform android --output-dir .expo-ci-android && rm -rf .expo-ci-android)
```

Then update `CHANGELOG.md` and bump the version per `VERSIONING.md`.
