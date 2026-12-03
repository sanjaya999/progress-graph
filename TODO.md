# Progress Graph — TODO & Backlog

## Completed (`v1.1.1`)

- [x] **Gym Weight & Reps Sliders (Android + iOS + Web)**
  - Smooth one-handed tactile sliders for **Weight** (`2.5 kg` / `5 lb` steps) and **Reps** (`1–30`), plus fine `-`/`+` nudge buttons and tap-to-type override.
- [x] **iOS Support in Expo (`apps/mobile`)**
  - Enable `platforms: ['android', 'ios']` + `ios.bundleIdentifier`, guard Android-only widget & APK installer calls cleanly with `Platform.OS === 'android'`, verify iOS Metro bundle export.
- [x] **iOS Connection & Expo Go QR Guide (`docs/IOS_GUIDE.md`)**
  - Step-by-step instructions for Expo Go QR scanning, Safari Home Screen install, and standalone `.ipa` / TestFlight builds.
- [x] **Dedicated Per-Platform CI Workflows**
  - Separate `ci-web.yml`, `ci-android.yml`, and `ci-ios.yml` PR checks + `ios-ipa-release.yml` workflow.

## Future Ideas
- [ ] Rest timer between gym sets with haptic alert
- [ ] iOS WidgetKit home screen widget extension
- [ ] Optional registration invite-code lock for private self-hosted deployments
