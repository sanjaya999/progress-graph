# Google Play Release Guide (Android)

This guide documents how Progress Graph builds for Google Play, what is removed or narrowed relative to the sideload APK, every remaining sensitive permission and its Play Console declaration, and the remaining server and manual Play Console steps.

## 1. Build Switch

One explicit environment variable selects the Play Store build in [apps/mobile/app.config.ts](../apps/mobile/app.config.ts):

```text
APP_DISTRIBUTION=play
```

When `APP_DISTRIBUTION` is unset (the default for all existing APK and OTA workflows), `app.config.ts`, native modules, permissions, `runtimeVersion`, self-updater, and OTA behave identically to `staging` and `main`.

When `APP_DISTRIBUTION=play`:
- `android.permissions` omits `REQUEST_INSTALL_PACKAGES`.
- `apps/mobile/plugins/withPlayStore.js` writes `progressGraphDistribution=play` to `gradle.properties`, refuses to build while `modules/screen-time/expo-module.config.json` exists (the workflow deletes it first; Expo ignores `exclude` for modules in `modules/`), and blocks unneeded/restricted permissions via `tools:node="remove"`.
- `updates.enabled` is `false` and `runtimeVersion` becomes `1.1.32-play`.
- `extra.distribution` is `'play'`, turning off APK self-update UI and Screen Time UI at runtime.
- `expo-build-properties` targets Android 16 (`compileSdkVersion: 36`, `targetSdkVersion: 36`).
- `.github/workflows/android-play-aab.yml` builds a release-signed `.aab`, dumps the final merged `AndroidManifest.xml` directly from inside the `.aab` with `bundletool`, enforces [apps/mobile/scripts/play-permissions-allowlist.json](../apps/mobile/scripts/play-permissions-allowlist.json) via [apps/mobile/scripts/check-play-manifest.ts](../apps/mobile/scripts/check-play-manifest.ts), and audits 16 KB ELF alignment of every `arm64-v8a` `.so` library.

## 2. What Was Removed or Narrowed (and What the User Loses)

| Feature | Status in Play build | Permissions / elements removed | Reason (Play policy) | User impact |
|---|---|---|---|---|
| **In-app APK self-updater** (`AppUpdate.tsx`, `updater.ts`) | Removed | `REQUEST_INSTALL_PACKAGES` | [Request Install Packages](https://support.google.com/googleplay/android-developer/answer/12085295) and [Device and Network Abuse](https://support.google.com/googleplay/android-developer/answer/9888379) prohibit downloading/installing APKs outside Google Play. | Users receive app updates through Google Play instead of in-app APK downloads. Profile shows the version row only. |
| **Self-hosted JS OTA** (`expo-updates`) | Disabled (`updates.enabled: false`, `runtimeVersion: 1.1.32-play`) | None (manifest `EXUpdatesEnabled=false`) | [Device and Network Abuse](https://support.google.com/googleplay/android-developer/answer/9888379) exempts interpreted JS running in a VM/interpreter only if it does not introduce policy violations. Because our current OTA pipeline publishes one sideload bundle per runtime version, disabling OTA and isolating the runtime version prevents the Play build from ever loading sideload code or triggering automated DCL review flags. | Play users get JS fixes via Play Store AAB updates instead of instant self-hosted OTA. Can be re-enabled later on a dedicated Play OTA channel with `runtimeVersion: *-play`. |
| **Screen Time & Focus Shield** (`modules/screen-time`) | Removed (not linked, and hidden in the UI) | `PACKAGE_USAGE_STATS`, `SYSTEM_ALERT_WINDOW`, `FOREGROUND_SERVICE_SPECIAL_USE`, `USE_EXACT_ALARM`, `SCHEDULE_EXACT_ALARM`, `FocusService`, `FocusReceiver`, and `<queries>` `ACTION_MAIN` | Broad app usage access, system overlays over other apps, special-use FGS, exact alarms, and querying all installed launchable apps (`ACTION_MAIN`) are high-risk / restricted permissions outside Progress Graph's core fitness/goal scope ([Permissions and APIs](https://support.google.com/googleplay/android-developer/answer/9888170), [Exact Alarms](https://developer.android.com/about/versions/14/changes/schedule-exact-alarms), [Foreground Services](https://support.google.com/googleplay/android-developer/answer/13392821)). | Screen Time tab, Focus Shield overlay, bedtime blocking, and phone-usage auto-goals (`screen`, `sleep`, `bedtime`) are absent in the Play build. |
| **Exact workout rest alarm** (`modules/workout-live`) | Narrowed to inexact alarm (`setAndAllowWhileIdle`) | `USE_EXACT_ALARM`, `SCHEDULE_EXACT_ALARM` | [Permissions and APIs](https://support.google.com/googleplay/android-developer/answer/9888170#exact_alarm) and [Android exact alarm guidance](https://developer.android.com/about/versions/14/changes/schedule-exact-alarms) restrict `USE_EXACT_ALARM` strictly to alarm clock, timer, and calendar apps. `WorkoutLive.kt` already falls back to `setAndAllowWhileIdle` when exact alarms are unavailable. | Ongoing workout notification chronometer still counts down accurately; the end-of-rest chime/alert may be delayed slightly when the phone is in deep Doze. |
| **Step leaderboard starting by itself** (`stepBoard`) | Off until the person taps Join | None | Showing health data to other people needs a clear yes first ([Developer Program Policy](https://support.google.com/googleplay/android-developer/answer/16933379)). | People tap Join once. The GitHub build still starts by itself. |
| **Unused Health Connect route read** (`modules/walk-tracker`) | Removed | `android.permission.health.READ_EXERCISE_ROUTES` | Declared in `walk-tracker` manifest but never requested by `HealthConnectBridge.kt`. [Health apps declaration](https://support.google.com/googleplay/android-developer/answer/14738291) rejects unused health permissions. | None (permission was never requested). |
| **Legacy broad storage permissions** (injected by libraries) | Removed | `READ_EXTERNAL_STORAGE`, `WRITE_EXTERNAL_STORAGE`, `READ_MEDIA_IMAGES`, `READ_MEDIA_VIDEO` | [Photo and Video Permissions policy](https://support.google.com/googleplay/android-developer/answer/14115180) requires using Android Photo Picker / SAF for one-off attachments instead of broad media storage permissions. The app uses Photo Picker (`expo-image-picker`), SAF (`expo-document-picker`), and app-private storage. | None on supported Android versions using Photo Picker and SAF. |

## 3. Remaining Sensitive Permissions & Required Play Console Declarations

Every permission remaining in the Play `.aab` merged manifest is enforced by [apps/mobile/scripts/play-permissions-allowlist.json](../apps/mobile/scripts/play-permissions-allowlist.json). The sensitive / restricted ones below require declarations or special handling in Play Console:

| Permission(s) | Feature & justification | Play Console declaration & proof required |
|---|---|---|
| `ACCESS_FINE_LOCATION`, `ACCESS_COARSE_LOCATION`, `FOREGROUND_SERVICE_LOCATION` | Foreground GPS recording during an active, user-started walk (`WalkRecordingService`). `ACCESS_BACKGROUND_LOCATION` is **not** declared. In-app prominent disclosure shown before requesting. | **Foreground service declaration (`location`)** under *App content* + short demo video showing the user tapping **Start walk**, seeing the disclosure/permission prompt, and the ongoing walk notification. ([Foreground services policy](https://support.google.com/googleplay/android-developer/answer/13392821)) |
| `ACTIVITY_RECOGNITION` | Hardware step counter for daily steps, walks, and opt-in step leaderboard. In-app prominent disclosure shown before requesting. | Declare fitness/activity data collection in the **Data safety** form and Privacy Policy. |
| `health.READ_STEPS`, `health.WRITE_STEPS`, `health.READ_DISTANCE`, `health.WRITE_DISTANCE`, `health.READ_EXERCISE`, `health.WRITE_EXERCISE`, `health.WRITE_EXERCISE_ROUTE` | 30-day step/distance/walk sync and opt-in "Save my walks to Health Connect" toggle (`HealthConnectBridge.kt`). | **Health apps / Health Connect declaration** under *App content* justifying each of the 7 read/write data types. Ensure the Health Connect privacy rationale intent (`withHealthConnect.js`) opens or links to the Privacy Policy. ([Health apps declaration](https://support.google.com/googleplay/android-developer/answer/14738291), [Health Connect guide](https://developer.android.com/health-and-fitness/guides/health-connect/develop/get-started)) |
| `FOREGROUND_SERVICE_PHONE_CALL`, `MANAGE_OWN_CALLS`, `FOREGROUND_SERVICE_MICROPHONE`, `FOREGROUND_SERVICE_CAMERA` | End-to-end encrypted WebRTC voice and video calls between friends (`OngoingCallService`), staying connected when backgrounded or screen locked. | **Foreground service declarations (`phoneCall`, `microphone`, `camera`)** under *App content* + demo video showing placing/answering a voice and video call and switching away from the app while the ongoing call notification runs. ([Foreground services policy](https://support.google.com/googleplay/android-developer/answer/13392821)) |
| `USE_FULL_SCREEN_INTENT` | Full-screen incoming call alert when the phone is locked (`IncomingCall.kt`). | **Full-screen intent declaration** under *App content* (calling use case). **Review risk:** Google Play grants `USE_FULL_SCREEN_INTENT` by default only when calling is core functionality ([Foreground services and full-screen intent policy](https://support.google.com/googleplay/android-developer/answer/13392821)). If reviewers decline default grant, incoming calls still degrade to high-priority heads-up notifications without crashing, or the permission can be dropped. |
| `CAMERA`, `RECORD_AUDIO` | Video/voice calls, voice messages, meal/vault photos, QR sign-in. Standard runtime permissions. | Disclose in **Data safety** form if media is uploaded (encrypted chat media, meal images to user-configured AI provider). |
| `POST_NOTIFICATIONS`, `POST_PROMOTED_NOTIFICATIONS` | Goal/task reminders, incoming call/chat alerts, and Android 16 promoted ongoing workout rest notification. | No restricted Play Console declaration required. |
| `USE_BIOMETRIC`, `USE_FINGERPRINT` | On-device Vault unlock. | No restricted Play Console declaration required. |

## 4. Technical Quality Requirements (Target API & 16 KB Page Size)

- **Target API level:** Google Play requires new apps and updates to target **Android 16 (API level 36)** starting August 31, 2026 ([Target API level policy](https://support.google.com/googleplay/android-developer/answer/11926878)). The Play build sets `compileSdkVersion: 36` and `targetSdkVersion: 36` via `expo-build-properties` (verified on CI).
- **16 KB memory page sizes:** Apps with native `.so` libraries targeting Android 15+ (API 35+) must support 16 KB page sizes on 64-bit devices ([16 KB page size guide](https://developer.android.com/guide/practices/page-sizes)). The Play workflow audits every `arm64-v8a` `.so` inside the `.aab` with `readelf -lW` and publishes the exact list in the job summary. The guide says updates without 16 KB support cannot be released from February 1, 2027. See the CI audit table below once verified on the runner.

- **Version code:** 100000 plus the workflow's run number, above every GitHub APK. With the same signing key, someone who has the GitHub app can move to the Play version in place. Going back needs an uninstall. The version name is the newest release in `CHANGELOG.md`.

## 5. Server & Web Blockers (in `progress-graph-web`, Not Built Here)

Before submitting to Google Play, the web/API repository (`progress-graph-web`) must ship:

1. **In-app & Web Account Deletion** ([Account deletion requirements](https://support.google.com/googleplay/android-developer/answer/13327111)):
   - Currently `apps/web/src/app/api/auth/me/route.ts` only implements `GET`.
   - **Server needed:** `DELETE /api/auth/me` (authenticated, re-confirming password or recent session). Most Postgres tables in `apps/web/src/db/schema.ts` cascade on `users.id` (`goals`, `check_ins`, `tasks`, `reminders`, `calorie_logs`, `water_logs`, `weight_logs`, `workout_sessions`, `walks`, `assistant_*`, `social_*`, `step_board_*`, `push_devices`, `auth_device_requests`), **except**:
     - Delete every user document blob from Cloudflare R2 (`documents.r2Key`) before deleting the `users` row (cascade removes the DB row without deleting R2 objects).
     - Delete or mark orphaned social avatars and media (`social_profiles.avatar_key`, `media_objects` where `owner_id = userId`) for R2 deletion.
     - Mark shared group `conversations.needs_rotation = true` where the deleted user was a member so group keys rotate.
     - Revoke/clear the session cookie/token and return `200`/`204`.
   - **Web page needed:** A public URL (e.g. `https://progress-graph.vercel.app/delete-account`) that lets signed-in users delete their account on the web (and explains what is deleted immediately vs any R2 cleanup/log retention window), for the Play Console Data Safety **Delete account URL** field.
   - **Mobile app follow-up (after server ships):** Add a **Delete account** row in `apps/mobile/app/profile.tsx` calling `DELETE /api/auth/me` with confirmation, then clearing local SQLite/AsyncStorage/SecureStore caches and signing out.
2. **Public Privacy Policy Page** ([User Data policy](https://support.google.com/googleplay/android-developer/answer/10144311), [Data safety section](https://support.google.com/googleplay/android-developer/answer/10787469)):
   - Currently `progress-graph-web` has no `/privacy` route.
   - **Web page needed:** A public, unauthenticated `https://progress-graph.vercel.app/privacy` page covering every data type the app actually collects:
     - Account identity (`users`: name, email, Google sign-in ID, avatar URL).
     - Goals, check-ins, daily notes, tasks, reminders (including optional email reminders and timezone), gym workouts/sets, nutrition/water/body weight logs, and uploaded Documents stored in Cloudflare R2.
     - Foreground GPS walk routes (encrypted `walks.data` backed up to the private account) and phone step counter readings (plus opt-in weekly step totals in `step_board_days` and global first-name + last-initial leaderboard visibility).
     - Health Connect data read/written (`READ_STEPS`, `WRITE_STEPS`, `READ_DISTANCE`, `WRITE_DISTANCE`, `READ_EXERCISE`, `WRITE_EXERCISE`, `WRITE_EXERCISE_ROUTE`), explicitly stating compliance with Google Play's Health Connect Limited Use requirements and that health data is never sold or used for advertising.
     - End-to-end encrypted social chat (`messages`, `media_objects`), WebRTC voice/video calls (peer IP address disclosure during calls), and FCM push tokens (`push_devices`).
     - On-device encrypted Vault data and on-device OCR/Gemma processing vs optional user-configured external AI assistant endpoints (`assistant_settings`, `assistant_messages`).
     - Data retention, account deletion (linking to `/delete-account`), and developer contact address.
   - **Health Connect rationale handler:** Point Android's `ACTION_SHOW_PERMISSIONS_RATIONALE` / `VIEW_PERMISSION_USAGE` handler in the mobile app to open `/privacy` (or an in-app Health Connect privacy screen) instead of landing on the main tab.
3. **Global Step Leaderboard Moderation** ([User-Generated Content policy](https://support.google.com/googleplay/android-developer/answer/9876937)):
   - Friends and chat already have in-app **Block** and **Report** (`PersonProfile.tsx` -> `/api/social/blocks`, `/api/social/reports`) plus a community guidelines notice in `Setup.tsx`.
   - On the Global step leaderboard, strangers' rows omit `userId` and photos (showing only first name and last initial). Because user-chosen display names are still UGC visible to strangers, the server should add a way to report or hide an offensive global leaderboard entry (for example via an opaque report token).

## 6. Owner Manual Checklist (Google Play Console)

1. **Signing & Play App Signing:** At the first upload, choose to use your own **app signing key** and give Play the existing GitHub release key (Play Console shows the PEPK export steps). This cannot be changed freely later. With a key made by Google, people with the GitHub app must uninstall it first. A separate upload key is optional; store it only in GitHub Actions secrets. Do not commit keystores.
2. **Store Listing & Privacy Policy URL:** Publish `https://progress-graph.vercel.app/privacy` and enter it in Play Console (*App content → Privacy policy*).
3. **Account Deletion URL:** Ship `DELETE /api/auth/me` + `https://progress-graph.vercel.app/delete-account` + in-app Delete Account button, and enter the URL in *App content → Data safety*.
4. **Data Safety Form:** Accurately declare account info, health/fitness data, approximate/precise location (walks), photos/audio (chat/assistant/vault), messages (E2EE), device/push tokens, encryption in transit, and account deletion.
5. **Health Apps Declaration:** Declare Health Connect usage for `READ_STEPS`, `WRITE_STEPS`, `READ_DISTANCE`, `WRITE_DISTANCE`, `READ_EXERCISE`, `WRITE_EXERCISE`, `WRITE_EXERCISE_ROUTE` and match the Privacy Policy text.
6. **Foreground Service Declarations + Demo Videos:** Submit declarations and short unlisted YouTube videos for:
   - `location` (starting a walk, foreground notification)
   - `phoneCall`, `microphone`, `camera` (making/receiving a voice and video call while backgrounded)
7. **Full-Screen Intent Declaration:** Submit the calling declaration for `USE_FULL_SCREEN_INTENT` (or remove it if Play declines default grant).
8. **UGC, Content Rating & Target Audience:** Complete the IARC content rating questionnaire, declare user-to-user messaging/calls with report/block controls, and set the appropriate target age group.
9. **App Access (Reviewer Credentials):** Provide demo credentials in *App content → App access* so Play reviewers can sign in and test walks, chat, calls, and account deletion (offline mode alone does not exercise social/calls).
10. **Closed Testing (Personal Developer Accounts):** If publishing under a personal Play developer account created after Nov 2023, run a closed test with at least 12 opted-in testers for 14 continuous days before requesting production access.
11. **16 KB Page Size Verification:** Review the CI `16 KB Page-Size Alignment Audit` artifact. If any bundled `.so` shows `< 16 KB`, upgrade the offending native dependency / Expo SDK before Google Play blocks non-16-KB updates.
