# AGENTS.md — Progress Graph Engineering Guide

This repository is a TypeScript `pnpm` monorepo for **Progress Graph** (Fullstack Web on Vercel + Native Android/iOS Expo App with Home Screen Widgets + Neon Postgres). Every coding agent (Antigravity, Claude, Codex, Cursor, etc.) working in this repo MUST follow these conventions.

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
│   ├── web/                     # @progress-graph/web — Next.js 16 App Router (Web UI + Serverless API)
│   │   └── src/
│   │       ├── db/              # Drizzle ORM schema (Neon Postgres) & lazy HTTP client
│   │       ├── lib/             # Auth (scrypt + jose JWT Cookie/Bearer), HTTP/CORS helpers, typed api-client
│   │       ├── app/api/         # REST API routes (shared by Web and Android)
│   │       ├── app/(auth)/      # Login & Register pages
│   │       ├── app/(app)/       # Authenticated views (Overview, Plans, Collections, Nutrition, Analytics, Profile)
│   │       ├── components/      # Reusable UI primitives, charts, drawers, navigation
│   │       └── __tests__/       # Backend auth, validation, OAuth & client helper tests
│   └── mobile/                  # @progress-graph/mobile — Expo React Native Android App
│       ├── app/                 # Expo Router tabs (Overview, Plans, Nutrition, Analytics) & modals
│       ├── src/lib/             # API client, SecureStore auth, theme, notifications, in-app APK updater
│       ├── src/features/        # Feature components (charts, goals, collections, nutrition, updates)
│       ├── src/widgets/         # Native Android Home Screen Widgets (react-native-android-widget)
│       └── plugins/             # Expo config plugins (e.g. withHighRefreshRate.js)
├── scripts/
│   └── regression-e2e.mjs       # Full end-to-end regression suite (exercises all old & new API + SSR flows)
├── .github/workflows/
│   ├── ci-regression.yml        # PR & push CI gate (typecheck, unit tests, web production build)
│   └── android-apk-release.yml  # Automated Android APK Gradle build & GitHub Release publisher
├── VERSIONING.md                # Semantic versioning & release rules
└── CHANGELOG.md                 # Human-readable release history
```

---

## 2. Non-Negotiable Engineering Rules

1. **Single Source of Truth (`@progress-graph/core`)**:
   - All scoring math, streak rules, period key logic, Zod schemas, and shared DTOs MUST live in `packages/core`. Never duplicate scoring math in `apps/web` or `apps/mobile`.
2. **Backwards Compatibility & Zero Regressions**:
   - Never break existing API response fields when adding new features — extend responses additively.
   - Every new database column on an existing table MUST be nullable or have a safe default so live Neon Postgres data migrates cleanly.
   - Every protected API route MUST authenticate via `authenticated(...)` and scope all DB queries/mutations to `userId`.
3. **Security Hygiene**:
   - Never commit `.env`, `.env.local`, `.vercel/`, keystores, or credentials.
   - Validate every request body and query param with Zod schemas from `@progress-graph/core`.
   - Use parameterized Drizzle ORM queries only.
4. **UI/UX Design Standard (Airbnb × Uber Minimalism — Zero AI Slop)**:
   - **Light Mode**: Pure `#FFFFFF` canvas, `#222222` primary ink, `#717171` secondary ink, `#EBEBEB` `1px` hairline dividers, soft real-world elevation shadows (`0 2px 8px rgba(0,0,0,0.06)`). No beige/milky tints, no purple gradients, no cluttered bento card-soup.
   - **Dark Mode**: True `#000000` obsidian canvas, `#FFFFFF` primary ink, `#A1A1AA` secondary ink, `#262626` hairlines.
   - **Color Discipline**: Monochrome structure; reserve semantic colors strictly for real progress/decline data (`#008A05`/`#22C55E` done/climbing, `#D97706`/`#F59E0B` semi/steady, `#C13515`/`#EF4444` miss/declining).
   - **Precision & Feel**: Strict `tabular-nums` on every metric, consistent radii (`12px` / `16px` / `9999px`), crisp tactile press states (`active:scale-[0.98]` / native haptics), edge-to-edge 4-tab bottom nav on mobile/Android.
   - **120Hz Mobile Animation Rule**: Always use critically damped `Animated.spring` (`useNativeDriver: true`) — never `Animated.timing` — for mobile UI animations, because React Native 0.76's `FrameBasedAnimationDriver` quantizes `Animated.timing` to 60fps whereas `SpringAnimation` steps on every native 120Hz/144Hz vsync.

---

## 3. Mandatory Verification Before Merging Any PR or Deploying

Run and verify ALL of the following before completing any feature or PR:

```bash
pnpm --filter @progress-graph/core typecheck
pnpm --filter @progress-graph/core test
pnpm --filter @progress-graph/web typecheck
pnpm --filter @progress-graph/web test
pnpm --filter @progress-graph/web build
pnpm --filter @progress-graph/mobile typecheck
```

When database changes or API changes are made:
1. Push schema cleanly: `pnpm --filter @progress-graph/web exec drizzle-kit push`
2. Run the full E2E regression suite (`node scripts/regression-e2e.mjs`) against the built Next.js server — it tests every old & new feature and automatically cleans up its test user.
3. Update `CHANGELOG.md` and bump version per `VERSIONING.md`.
