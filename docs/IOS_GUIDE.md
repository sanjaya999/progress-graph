# Running Progress Graph on iOS (iPhone / iPad)

Progress Graph's mobile app (`apps/mobile`) runs natively on both **Android** and **iOS** using React Native + Expo and connects to the same live backend (`https://progress-graph.vercel.app`).

---

## Option 1 — Instant Native App via Expo Go QR Code (Free, No Apple Dev Account)

This is the fastest way to run the real native iOS app on your iPhone in under 2 minutes:

1. **Install Expo Go** on your iPhone from the [Apple App Store](https://apps.apple.com/app/expo-go/id982107779).
2. Make sure your **iPhone and computer are on the same Wi-Fi** (or use `--tunnel` if on different networks).
3. From the repository root on your computer, run:
   ```bash
   pnpm install
   pnpm dev:mobile
   ```
   *(If your Wi-Fi blocks local connections, run `pnpm --filter @progress-graph/mobile exec expo start --tunnel` instead.)*
4. A **QR code** appears in your terminal.
5. Open your **iPhone Camera app** and point it at the QR code → tap **"Open in Expo Go"**.
6. Sign in with your Progress Graph account (Email/Password or Google) — all your goals, collections, gym workouts, nutrition, and streaks sync live with `https://progress-graph.vercel.app`.

> **Note on Expo Go**: All core features (Overview, Momentum Graphs, Collections, Streaks, Multi-Angle Analytics, Gym Tracker with Weight/Reps Sliders, Nutrition, Reminders) work natively inside Expo Go.

---

## Option 2 — Safari "Add to Home Screen" (Zero Computer Needed)

1. Open **[https://progress-graph.vercel.app](https://progress-graph.vercel.app)** in Safari on your iPhone.
2. Tap the **Share** button (bottom center).
3. Tap **Add to Home Screen** → **Add**.
4. Launches full-screen with the mobile bottom navigation bar and dark/light mode.

---

## Option 3 — Standalone Installed iOS App (`.ipa`)

Apple does not permit Android-style in-app `.apk` sideloading, so standalone iOS installs use one of two paths:

### A. TestFlight / App Store (Recommended for Permanent Install)
Requires an **Apple Developer Account ($99/year)**.
```bash
cd apps/mobile
npx eas-cli login
npx eas-cli build --platform ios --profile production
npx eas-cli submit --platform ios
```
Once installed via TestFlight, you can also push instant over-the-air UI updates via `eas update`.

### B. Free Sideload via AltStore / SideStore (No $99 Fee)
1. Trigger the **`Build & Release iOS IPA (Unsigned)`** workflow in GitHub Actions (Actions tab → Run workflow).
2. Download `progress-graph-ios-unsigned.ipa` from the workflow artifact / GitHub Release.
3. Install it on your iPhone using [AltStore](https://altstore.io) or [SideStore](https://sidestore.io) (Apple requires a quick refresh every 7 days on free Apple IDs).
