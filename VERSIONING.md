# Versioning & Release Policy

Progress Graph follows **Semantic Versioning 2.0.0 (`MAJOR.MINOR.PATCH`)** across this repo, Git tags, and Android APK releases.

## Desktop releases

The desktop client has its own Cargo version, starting at `0.1.0`. Use `desktop-vMAJOR.MINOR.PATCH` tags. Publish as a prerelease with `make_latest: false`. Verify the Android release still owns `releases/latest` before and after publishing. Desktop updates must use a separate signed feed.

## Version Format: `vMAJOR.MINOR.PATCH`
- **`MAJOR` (`X.0.0`)**: Breaking API or schema changes requiring manual migration, or major platform rewrites. **Always ask the user before bumping `MAJOR`.**
- **`MINOR` (`1.X.0`)**: Significant new product milestones. **Always ask the user before bumping `MINOR`.**
- **`PATCH` (`1.1.X`)**: Default for incremental improvements, small feature additions, UI polish, bug fixes, and CI updates.

## Release Workflow
1. **Pull Requests (Required CI Gate)**:
   - Every PR and push to `main` or `staging` that touches the app runs `.github/workflows/ci-android.yml` and `.github/workflows/ci-ios.yml` (core and mobile typecheck, lint, mobile unit tests, and an Expo bundle).
   - Do not merge any PR with failing checks.
2. **Updating `CHANGELOG.md`**:
   - Every feature or fix PR appends an entry under the current version or `[Unreleased]` in `CHANGELOG.md`.
3. **Android APK Versioning & In-App Self-Updates**:
   - Pushing native mobile changes to `main` or `staging` triggers `.github/workflows/android-apk-release.yml`. You can also run it manually.
   - `APP_VERSION` uses `1.1.<run_number>` for branch builds, with `-staging` on `staging`. `ANDROID_VERSION_CODE` increases via `github.run_number` so Android recognizes newer releases as in-place upgrades.
   - `GET /api/app/latest` exposes the latest GitHub Release so installed Android apps detect and install newer APKs directly in-app.
   - `.github/workflows/mobile-ota-update.yml` publishes JavaScript and assets from `main` and `staging` to separate runtime releases. Update `runtimeVersion` in `apps/mobile/app.config.ts` when native dependencies, plugins, or widgets change. The installed APK and the manifest must use the same runtime version.
4. **API Servers**:
   - The website and API ship from `sanjaya999/progress-graph-web`, which has its own versioning. Its `main` deploys `https://progress-graph.vercel.app`, and its `staging` deploys `https://progress-graph-staging.vercel.app`.
   - App builds from `staging` use the staging server, and builds from `main` use the production server. A manual run's `api_url` input overrides either.
   - Ship an API change to the web repo's `staging` before the Staging app depends on it, and to its `main` before the Production app does.
