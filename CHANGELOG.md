# Changelog

All notable changes to **Progress Graph** are documented in this file.
Versioning follows [Semantic Versioning](VERSIONING.md).

## [Unreleased]
### Added
- **Streak and Hydration Widgets (Android)**: Two new home screen widgets. **Streak** (2×2) shows the day streak, today's check-ins and the Momentum Index with its 7-day trend. **Hydration** (4×2) shows water against today's target with a progress bar, plus calories left and protein, and opens Nutrition on tap.
- **`waterTargetMl` on `GET /api/widget/summary`**: Additive field so the Hydration widget can show the target before any water is logged.
### Changed
- **Notifications (Android)**: Reminders now post to three channels you can tune separately in system settings: **Daily check-in** (high priority), **Hydration** and **Meals & weigh-ins** (quiet). Each notification carries its category as a subtitle and the launcher mark as its large icon, and reminders without a custom message get clearer copy. The status bar icon uses a heavier cut of the mark so it stays legible at 24dp, and the asset generator now fails if that icon is anything but a white silhouette on transparency.

## [1.1.8] - 2026-12-03
### Added
- **Compact Today's Goals Check-In Rows (Android & iOS)**: Each goal on Overview now fits on one ~64dp row instead of a tall card. Lists of 8 or more goals fold to the first 5 behind **Show all**, with unanswered goals first. Row order stays fixed while you tap, so a check-in never moves the row under your finger.
- **Channel-Isolated Staging Auto-Updater (Android)**: Staging builds can now self-update. `GET /api/app/latest?channel=production|staging` returns only that channel's GitHub Release and APK: Production reads non-pre-release builds, and Staging reads `android-staging-*` pre-releases. A strict client guard in `updateChannel.ts` also checks the response's channel, package name, tag prefix, and APK file name. Production and Staging auto-update independently and can never install each other's APK.
- **ESLint 9 Flat Config (`core`, `web`, `mobile`)**: Added `pnpm lint` (`eslint.config.mjs`, `--max-warnings 0`), run in `Web CI`, `Android CI`, and `iOS CI`. It includes React Hooks and Next.js Core Web Vitals rules, plus a mobile rule that bans `Animated.timing` to protect 120Hz animations.

## [1.1.7] - 2026-12-03
### Added
- **Global 120Hz High-Refresh-Rate Enforcement (Android & iOS)**: Updated `withHighRefreshRate` to enforce both `preferredDisplayModeId` and `preferredRefreshRate` on app launch and every window focus return, enabled iOS 120Hz ProMotion (`CADisableMinimumFrameDurationOnPhone`), and documented the 120fps `Animated.spring` rule in `AGENTS.md`.
- **Side-by-Side Staging App Pipeline (`staging` branch)**: Configured `APP_VARIANT=staging` (`Progress Graph Staging`, `com.sanjaya.progressgraph.staging`) to publish pre-release APKs from the `staging` branch without touching `main` or production releases.
### Fixed
- **120fps Bottom Sheet Open & Close Animation**: Replaced 60fps-quantized `Animated.timing` (`FrameBasedAnimationDriver`) in `useDrawerMotion` with critically damped, zero-bounce `Animated.spring` (`SpringAnimation`) so every bottom sheet (**Log Workout**, **Profile**, **Reminders**, **What's New**) slides at true native 120fps.

## [1.1.6] - 2026-12-03
### Added
- **Slower, Smoother Bottom Sheet Animation (Android & iOS)**: Upgraded the shared `Sheet` and `ChangelogSheet` bottom drawers to use a native-driver `380ms` ease-out open and `260ms` ease-in close with an independent backdrop fade and measured-height slide, replacing the snappy OS default slide.
- **Unified Bottom Sheet Style for Profile & Reminders**: Profile and Reminders now open over the tabs as the exact same `28px`-rounded bottom drawer with dimmed top backdrop, backdrop tap-to-dismiss, and smooth slide-out on Close / Android Back.
### Fixed
- **Material You Top Status Bar Strip**: Set `StatusBar` `backgroundColor="transparent"` so the translucent status bar blends seamlessly into Material You tinted surfaces and dimmed bottom-sheet backdrops instead of showing a stark white strip at the top.
- **Workout Logger Inner Back Navigation**: Added `Sheet onBack` so going back from "Add machine" inside Log Workout returns cleanly to the logger without triggering a dismiss slide-out.

## [1.1.5] - 2026-12-03
### Added
- **In-App Update Changelog Sheet (Android)**: Added a crisp changelog icon beside the update notice on Overview and Profile that slides up a bottom drawer showing structured **Features** and **Bug Fixes** for the new release, with **Download & Install** available both directly on the banner and at the bottom of the drawer.
- **Experimental Material You Theme (Android)**: Added an opt-in **Material You (Experimental)** toggle in Profile → Appearance that adapts surfaces, primary accents, and the bottom navigation active pill to your Android 12+ wallpaper dynamic color palette (with a clean Material 3 tonal fallback on older Android versions).
- **Automated Release Notes**: GitHub Releases now automatically extract the latest `Added` and `Fixed` sections from `CHANGELOG.md` so the in-app What's New sheet always stays accurate.

## [1.1.4] - 2026-12-03
### Added
- **Offline Read Cache (Android & iOS)**: Per-account bounded LRU cache (`40` entries / `2 MB`) in `AsyncStorage` so Overview, Plans, Gym, Nutrition, Food Picker, and Analytics open instantly with zero internet.
- **FIFO Offline Auto-Sync Outbox (Android & iOS)**: Check-ins, daily notes, water (`+250/+500ml`), food logs, weigh-ins, and full Gym workouts save locally when offline, update the UI immediately, and replay automatically in order when signal returns (on foreground, reconnect, or exponential backoff) with a minimal hairline sync status strip (`Offline · X pending sync` / `Syncing…`).
- **Idempotent Client-UUID Backend Creates**: `POST /api/nutrition/logs`, `POST /api/nutrition/water`, and `POST /api/gym/workouts` (plus nested sets) accept optional client-generated UUIDs with `onConflictDoNothing` + user-scoped lookup + `409 Conflict` cross-account isolation, eliminating duplicate rows on flaky gym/airplane connections.
- **34 Mobile Offline Sync Unit Tests**: Wired into `Android CI` and `iOS CI` alongside concurrent replay & missing-set repair E2E checks in `scripts/regression-e2e.mjs`.
### Fixed
- **Timeout Duplicate Risk**: Replaying timed-out water, calorie, or gym workout requests can no longer create duplicate records.
- **Offline Session Expiry Protection**: A `401` response during sync pauses the outbox without wiping queued offline logs, resuming automatically once the same account signs back in.

## [1.1.3] - 2026-12-03
### Added
- **iOS Install Guide (`/ios`)**: Public page (no sign-in needed) walking through Safari *Add to Home Screen*, Expo Go QR, and standalone `.ipa` options, with theme-aware step illustrations, a `Copy link` button, and a checklist of what works on the iOS web app.
- **iOS Home Screen Web App**: `appleWebApp` metadata, a web app manifest (`standalone`), and the real Progress Graph icon as `apple-touch-icon.png` / `icon-512.png`, so the Home Screen install launches full-screen.
- **Entry Links**: "Using an iPhone? Install on iOS →" on Login/Register, and a **Mobile apps** section in Profile linking to `/ios` and the latest Android APK.

## [1.1.2] - 2026-12-03
### Added
- **Interactive Calendar Picker (Web + Android + iOS)**: Airbnb-style Monday-first calendar popover/modal wired into **Overview** (jump to any past day), **Nutrition** (jump directly to any day), and **Analytics** (inspect any specific day or Mon–Sun week window).
- **Scroll-Wheel Reminder Time Picker (Web + Android + iOS)**: Samsung-Clock-inspired snapping 3-column scroll-wheel (`01–12` : `00–59` + `AM/PM`) with quick preset pills (`7:00 AM`, `9:00 AM`, `1:00 PM`, `9:00 PM`) replacing manual hour/minute typing.
### Fixed
- **Gym Logger Direct Inputs & Selection Highlight**: Restored clean direct numeric inputs for Weight & Reps on Web and Mobile (removed slider tray) and fixed the solid-black Android text selection highlight across all mobile inputs (`selectionColor` soft translucent tint).

## [1.1.1] - 2026-12-03
### Added
- **Gym Weight & Reps Sliders (Web + Android + iOS)**: Smooth one-handed sliders in the Gym workout logger (`2.5 kg` / `5 lb` weight steps with auto-expanding max, `1–30` reps, fine `-`/`+` nudge buttons, and tap-to-type override).
- **Full iOS Expo Support**: Enabled `platforms: ['android', 'ios']` with `com.sanjaya.progressgraph` bundle ID, clean `Platform.OS === 'android'` guards for Android widgets and `.apk` updater, iOS `Info.plist` version fallback, and iOS error alerts.
- **iOS Setup & Expo Go QR Guide**: Added `docs/IOS_GUIDE.md` covering Expo Go QR code scanning, Safari Home Screen install, TestFlight/EAS, and AltStore unsigned `.ipa`.
- **Dedicated Per-Platform CI Workflows**: Split CI into separate `Web CI`, `Android CI`, and `iOS CI` PR/push checks plus `ios-ipa-release.yml`.

## [1.1.0] - 2026-12-03
### Added
- **Collections (Groups)**: Group goals into dedicated collections (e.g. *30-Day Reading Sprint*, *Gym Routine*) with optional sprint start/target dates (`Day X of Y`), isolated per-collection momentum/score graphs, and combined overall achievement tracking across Web and Android.
- **Streak Counters**: Honest Current Streak and Best Streak tracking overall, per collection, and on Android Home Screen Widgets.
- **Multi-Angle Analytics**: 90-day consistency heatmap, collection comparison chart, day-of-week performance pattern (`Mon–Sun`), and weighted outcome distribution (`Done` / `Semi` / `Miss`) across Web and Android.
- **Pro Gym Progress Tracker**: 76 curated gym machines & free-weight exercises across 6 muscle groups with custom vector equipment icons, custom machine creator, `kg`/`lb` lossless unit switcher, set-by-set workout logger with previous-session auto-fill & PR detection (Epley 1RM), per-machine strength progression charts, and weekly volume analytics across Web and Android.
- **Modular Feature Toggles**: Enable/disable **Gym** and **Nutrition** modules cleanly in Profile (`GET/PUT /api/preferences`), hiding disabled modules completely from navigation and dashboards.
- **Engineering Guardrails**: Added `AGENTS.md`, `CLAUDE.md`, `VERSIONING.md`, `scripts/regression-e2e.mjs`, and PR/push CI regression gate (`.github/workflows/ci-regression.yml`).

## [1.0.0] - 2026-12-02
### Added
- Monorepo with `@progress-graph/core` weighted Momentum Index + Period Score engine.
- Next.js 16 fullstack app deployed to Vercel (`https://progress-graph.vercel.app`) backed by Neon Postgres (Drizzle ORM) with Email/Password + Google OAuth.
- Airbnb × Uber minimal Web UI (Overview, Daily/Weekly/Monthly Plans, Hiatus Nutrition/Macros/Water/Weight, Analytics, Profile, Reminders & Browser Notifications).
- Native Android Expo app (`apps/mobile`) with 4-tab bottom navigation, 120Hz+ high refresh rate plugin, 2 native 4×2 Home Screen Widgets, local push reminders, in-app APK self-updater, and GitHub Actions APK release CI/CD (`android-v1.0.9`).
