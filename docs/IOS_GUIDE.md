# Run Progress Graph on iOS

## Local native build

On a Mac with Xcode and CocoaPods set up, run these commands from the repository root.

```bash
pnpm install --frozen-lockfile
pnpm --filter @progress-graph/mobile ios
```

Add `--device` to target a connected iPhone or iPad. Configure an Apple development team in Xcode if the device build needs signing. Local builds use the production API unless you set `EXPO_PUBLIC_API_URL`.

## Unsigned IPA from GitHub Actions

1. Run **Build & Release iOS IPA (Unsigned)** from `staging` or `main`. The branch selects the default API and app identifier.
2. Download the `progress-graph-ios-unsigned-ipa` artifact from the workflow run.
3. Extract `progress-graph-ios-unsigned.ipa`. Sign it before installing it on a device. A sideloading tool such as AltStore or SideStore can sign it during installation.

[Unsigned iOS build workflow](../.github/workflows/ios-ipa-release.yml)

You can also open Progress Graph in Safari and add the website to your Home Screen. [Progress Graph website](https://progress-graph.vercel.app)
