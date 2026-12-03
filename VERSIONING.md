# Versioning & Release Policy

Progress Graph follows **Semantic Versioning 2.0.0 (`MAJOR.MINOR.PATCH`)** across the monorepo, Git tags, and Android APK releases.

## Version Format: `vMAJOR.MINOR.PATCH`
- **`MAJOR` (`X.0.0`)**: Breaking API or schema changes requiring manual migration, or major platform rewrites. **Always ask the user before bumping `MAJOR`.**
- **`MINOR` (`1.X.0`)**: Significant new product milestones. **Always ask the user before bumping `MINOR`.**
- **`PATCH` (`1.1.X`)**: Default for incremental improvements, small feature additions, UI polish, bug fixes, and CI updates.

## Release Workflow
1. **Pull Requests (Required CI Gate)**:
   - Every PR targeting `main` automatically runs `.github/workflows/ci-regression.yml` (core + web + mobile typechecks, full unit test suites, and production `next build`).
   - Do not merge any PR with failing checks.
2. **Updating `CHANGELOG.md`**:
   - Every feature or fix PR appends an entry under the current version or `[Unreleased]` in `CHANGELOG.md`.
3. **Android APK Versioning & In-App Self-Updates**:
   - Pushing a SemVer tag (`git tag v1.1.0 && git push origin v1.1.0`) or pushing mobile/core changes to `main` triggers `.github/workflows/android-apk-release.yml`.
   - `APP_VERSION` matches the SemVer tag (or `1.0.<run_number>` for `main` snapshot builds) and `ANDROID_VERSION_CODE` monotonically increments via `github.run_number` so Android always recognizes newer releases as in-place upgrades.
   - `GET /api/app/latest` exposes the latest GitHub Release so installed Android apps detect and install newer APKs directly in-app.
4. **Web Production Deploys**:
   - Deployed from `main` to `https://progress-graph.vercel.app` only after all tests, typechecks, and E2E regression checks pass.
