# Progress Graph mobile

Progress Graph is a personal progress tracker. This repository contains the Android and iOS app. The website and REST API live in [sanjaya999/progress-graph-web](https://github.com/sanjaya999/progress-graph-web).

- Set goals, record check-ins, and track streaks, Momentum Index, and period scores.
- Log gym sets by workout variation and use a rest timer with an Android live notification.
- Log food, water, and body weight. Schedule device reminders and opt in to email reminders.
- Set up an AI assistant with your own provider credentials or enable Documents in Profile. Both are off by default.

[Android APK releases](https://github.com/sanjaya999/progress-graph/releases) · [iOS setup](docs/IOS_GUIDE.md) · [Changelog](CHANGELOG.md)

## Stack and layout

The app uses TypeScript, Expo SDK 52, Expo Router, React Native 0.76 with Paper and Hermes, and a pnpm workspace. Android includes home screen widgets.

| Path | Contents |
| --- | --- |
| `apps/mobile/` | App routes, features, API client, Android widgets, and Expo config plugins |
| `apps/mobile/modules/workout-live/` | Local Kotlin Expo module for the Android live workout notification and rest alarm |
| `packages/core/` | Shared scoring, types, and Zod schemas. Keep this directory byte-identical to the web repo's copy. |
| `.pstack/` | Local, gitignored engineering skills installed by `scripts/install-pstack.sh` |

[App architecture and offline sync](docs/architecture.md)

## Environments and updates

| Branch | Android app and APK | OTA channel | Default API |
| --- | --- | --- | --- |
| `staging` | Progress Graph Staging, `android-staging-v*` prereleases | `staging` | `https://progress-graph-staging.vercel.app` |
| `main` | Progress Graph, `android-v*` releases | `production` | `https://progress-graph.vercel.app` |

The Android package IDs are different, so both apps can be installed on one device. APK, IPA, and OTA workflows set `EXPO_PUBLIC_API_URL` for the selected branch. Manual runs accept an `api_url` override. **Profile → Server URL** overrides the app's REST API base. The OTA manifest URL comes from the Expo build config.

Android OTA publishes JavaScript and assets for a specific channel and `runtimeVersion`. An installed app can load a compatible update for its channel and runtime. Changes to native code, native dependencies, plugins, or widgets require a new APK. Update `runtimeVersion` when the installed native runtime changes. [Versioning and release policy](VERSIONING.md)

## GitHub Actions

| Workflow | Trigger |
| --- | --- |
| [Android CI](.github/workflows/ci-android.yml) and [iOS CI](.github/workflows/ci-ios.yml) | PRs into and pushes to `staging` or `main` that match the workflow's app, core, or tooling paths. Each runs type checks, lint, mobile unit tests, and an Expo bundle for its platform. |
| [Android APK release](.github/workflows/android-apk-release.yml) | Manual runs or pushes to `staging` or `main` that touch the mobile package manifest, Expo config, plugins, assets, widget code, or APK workflow. Builds and publishes an APK to GitHub Releases. |
| [Android OTA publish](.github/workflows/mobile-ota-update.yml) | Manual runs or pushes to `staging` or `main` that touch mobile routes, mobile source, or core source. Publishes JavaScript and assets to the channel's runtime release. |
| [Unsigned iOS IPA](.github/workflows/ios-ipa-release.yml) | Manual runs. Uploads an unsigned device build as a workflow artifact. |

## Local development

Use Node.js 22 and pnpm 12.14.0.

```bash
corepack enable
pnpm install --frozen-lockfile
pnpm dev:mobile
```

`pnpm dev:mobile` starts Metro. Use `pnpm --filter @progress-graph/mobile android` or `pnpm --filter @progress-graph/mobile ios` to run a native build with the corresponding platform toolchain. Local runs default to the production API. Set `EXPO_PUBLIC_API_URL` to use staging or a local API.

## Contributing

Open feature and fix PRs against `staging`. By contributing you agree that your work is licensed under this repository's license, and that the owner may also publish it in app stores under other terms. The owner decides when to promote staging to `main` and release to production. Ship required API changes to the matching web branch before the app depends on them. Keep installed app versions compatible with the API during rollout.

## License

Copyright (C) 2026 Sanjaya. Progress Graph is licensed under the [GNU Affero General Public License v3.0 only](LICENSE) (AGPL-3.0-only). If you share a changed version, or run one for others over a network, you must offer its complete source under the same license and keep the copyright notices.

Additional permission under section 7 of the AGPL: you may combine this app with Google ML Kit, Google Play services and Firebase, and share the result, without those libraries being covered by the AGPL.

The license does not cover the Progress Graph name or icon. Publish a changed version under another name and icon.

Versions up to app v1.7.21 and desktop v0.1.2 were released under the MIT license and stay under it. Third-party code and fonts keep their own licenses.
