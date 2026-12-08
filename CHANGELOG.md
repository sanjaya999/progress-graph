# Changelog

All notable changes to **Progress Graph** are documented in this file.
Versioning follows [Semantic Versioning](VERSIONING.md).

## [Unreleased]
### Added
- Upload and open EPUB books in Documents on Android and iOS.

### Changed
- **Android predictive back (planned for 1.5.0)**. Upgraded to Expo SDK 54 and React Native 0.81 with the New Architecture. Android now targets API 36 with predictive back and edge-to-edge layouts. Runtime `1.2.2` requires a new APK and keeps SDK 54 OTA updates isolated from older installations.

## [1.4.0] - 2026-12-08
### Added
- **Opening a document**: One loading screen from tap to first page. A page-shaped placeholder named after the file covers the viewer until the website's viewer reports the document on screen (or that it can't be shown), instead of a spinner on white, then a blank page, then the viewer's own placeholders. The viewer is told the file's kind up front, so it fetches the right renderer while it checks the ticket. The cover lifts by itself after 20 seconds.
- **Documents (Android & iOS)**: Keep PDF, Word (`.docx`), Excel (`.xlsx`) and PowerPoint (`.pptx`) files in folders. Off until you turn on **Profile → Miscellaneous → Documents** (`documentsEnabled` in preferences, off by default); while it is off nothing about documents shows. Once on, **Open Documents** in Profile and a folder button in the tab header open the browser: breadcrumbs, folders, search across every folder, upload, rename, move and delete, with each folder cached like the other screens. **Upload** picks one file of the four types, checks its type and the 50 MB limit on the phone, then sends it straight to document storage with a progress bar and **Cancel**. Clear messages explain a file over 50 MB or a full account (400 MB per person), a file that isn't really one of the four types, the 50-uploads-a-day limit and full storage. Opening a document shows the website's viewer full screen, signed in with a one-time ticket, with **Reload** and **Download** (Android hands the file to another app; iOS opens it in the in-app browser). Needs the server with Documents (`progress-graph-web` `/api/docs`).
- `expo-document-picker` 13.0.3 and `react-native-webview` 13.12.5 (native), so `runtimeVersion` is now `1.1.12`: OTA updates with Documents reach only APKs built from this change.
- `packages/core`: `documents.ts` (kinds, MIME types, limits, folder helpers and request schemas), `documentsEnabled` in `UserPreferences` and `updatePreferencesSchema`, the same as in `progress-graph-web`.
- **Email reminders (Android & iOS)**: The reminder editor has **Also email me**, which also sends the reminder's title and message to your account email at its time, even with the app closed. The server sends from its own Gmail account and adds what is still to do today. Reminder rows show `· Email` when it is on. **Send test email** at the top of **Reminders** checks the server's Gmail setup. Needs the matching `progress-graph-web` server; the app sends `email` and `dateKey` only when used, so an older server still accepts other edits.
- **One-time reminders (Android & iOS)**: The reminder editor offers **Repeat** (the weekday chips, as before) or **Once** with a date from the calendar, which now offers today and later dates in this mode. A one-time reminder also schedules one local notification on that date once it is within the 14-day window, and rows read `Once · Thu, Dec 24`. A time that has already passed is refused.
- **Time zone sync**: On launch and whenever the app comes back, it reports the device's time zone (such as `Asia/Kathmandu`) to preferences when it differs from the stored one, so email reminders go out on your local time. Servers before email reminders are left alone.
- **Today's machines on the Gym tab (Android & iOS)**: The top card shows today's split, such as **Monday · Pull**, its variation chips with the default picked, and that variation's machines right there. Each machine shows its progress (`2/4`) and last time's best (`Last 40 kg × 10`). Tap a machine to open its sets, prefilled from last time, and tick each one as you finish it. Every tick saves that one set straight away, offline too, into today's workout for the split: the first tick creates it, later ticks, unticks and edits update it, and the duration runs from the first tick to the latest. There is no **Finish** for the day. Ticking a set on one machine leaves the others alone, and closing the app, restarting or coming back hours later shows the same ticks. Typing a weight before ticking is kept on the device until you tick. Editing a ticked set saves when you leave the field. Unticking every set deletes the day's workout, so no empty workout is left in Recent workouts or the totals. Ticking still starts the rest countdown, shown under the open machine, and the live notification and its Rest, Stop and Reset buttons work as before. With no Finish, the notification shows from the first tick until every set is done or 2 hours pass without a tick. Tapping it opens the Gym tab.
- **Add machines to a day**: **Add machine** under today's list adds a machine to the day's variation, with last time's set count or 3 sets, and to today's list. **Edit** (or a long press on a machine) shows ↑, ↓ and remove for each planned machine, plus **Sets, warm-ups and variations** for the full editor. A split with no machines yet offers **Use last Pull session's machines**, or start from **Add machine**. Either creates **Pull A**. Removing a machine you already trained today keeps its ticked sets, marked **Today only**.
- **Machines per weekday**: In **Week** (the schedule editor), each training day shows its machines, such as `Pull A · 5 machines`, with **Edit machines** or **Add machines** to open them directly. Name a day, then add its machines, all in one place.
- **Rest days**: The card reads **Rest day**, with chips of your week's splits to **Train anyway**. Picking one shows its machines for the day.
- **Workout variations (Android & iOS)**: A split can have variations, such as **Pull A** and **Pull B**, each with its own machines and set counts. Today's card shows the split's variations as chips, the default marked ★, and the button reads **Start Pull A**. The logger opens with that variation's machines and a row per planned set, each showing **Prev** from the last time you trained that variation. Type what you did and tick ✓. **Machines** on the schedule card lists every split of your week: add, rename, delete, reorder and make a variation the default, and edit its machines with the machine picker, including sets per machine. Needs the matching `progress-graph-web` server. Against an older server the card works as before.
- **Save your history as a variation**: Before a split has variations, **Start Pull** still fills the logger from the last Pull day. **Save these machines as Pull A** turns those machines into the split's first variation in one tap.
- **Continue today's workout**: Once a workout for today's split is saved, the button reads **Continue Pull A** instead of showing **Done**. It reopens that workout with its sets ticked and the clock carried on from its saved duration. **Finish workout** saves it whole, replacing the saved sets, so continuing never adds a second workout. Offline, a continued workout whose save is still waiting goes up as one save with the latest sets, and repeated edits send only the last one.
- **Changed machines on finish**: Finishing a variation with machines it doesn't list, or without ones it does, asks whether to **Update Pull A**, **Save as new variation** or save it **Just this time**. Nothing is asked when the machines match.
- **Pull A vs Pull B**: When a split has two or more variations with sessions, the Gym tab compares them: sessions, average session volume, the change since each variation's first session and a small volume line. Volume is the comparison because the machines, and so the weights, differ. Weekly volume stays combined.
- **Variation marks in Strength progression**: Each point of the estimated 1RM line is marked with the variation it came from (dot, ring or square), with a legend under the chart.
- **Workout timer and rest countdown (Android & iOS)**: Ticking the first set starts the workout clock, shown beside **Log workout**. It is saved with the draft, so it keeps counting if Android closes the app. Every ticked set starts a rest countdown, 90 s by default. Choose 1:00, 1:30, 2:00 or 3:00 under **Rest between sets** in the logger. A bar above **Finish workout** shows the time left, what's next (`Next: Bench press · set 3 · 80 kg × 8`), and **−15 s**, **+15 s** and **Skip**. Ticking another set restarts the countdown, and un-ticking the set that started it cancels it. **Finish workout** fills an empty duration with the minutes since the first set.
- **Live workout notification (Android)**: While a workout is active, an ongoing notification on the lock screen and in the shade shows **Rest** with a countdown and the next set, or the workout title with the elapsed time and `8 sets done`. Android draws the clock itself, so it keeps counting with the screen off or the app closed. Its buttons work without opening the app (see **Rest from the island** below). When a rest ends, a **Rest over: Bench press set 3** alert plays a sound and vibrates. Tapping either notification reopens the logger. On Android 16 phones that support Live Updates, the notification also becomes a chip in the status bar. Saving or discarding the workout removes it. The notification uses two new channels, **Workout in progress** (silent) and **Rest over**, and needs notifications to be allowed. The app asks when you add your first exercise. Without that permission, the timer still runs in the app.
- **Rest from the island (Android)**: The workout notification shows up as soon as the logger has an exercise, not only after the first ticked set, so a rest is one tap away from the status-bar chip or HyperOS's island. Not resting, it has one button, **Rest 1:30** (your rest length), which starts the countdown. Resting, it has **Stop** (ends the rest now), **Reset** (starts the full rest again from now) and **+15 s**. None of them opens the app, the rest-over alert follows each one, and the logger picks the change up when you come back. A rest started from the notification before any ticked set also starts the workout clock. Expanded, the notification lists your exercises in order with sets done, such as `✓ Lat pulldown 4/4` and `▶ Seated cable row 1/3`, folding anything past 8 lines into `+N more`. The small chip and island show the rest countdown, or the workout time, as m:ss. Before the first set there is no clock, so they show the app icon.
- `apps/mobile/modules/workout-live`, a local Expo module (Kotlin) that posts the notification and schedules the end-of-rest alarm. It adds the `USE_EXACT_ALARM` permission (`SCHEDULE_EXACT_ALARM` up to Android 12L) and `POST_PROMOTED_NOTIFICATIONS`. It uses no foreground service.
- **Photos in the assistant chat (Android & iOS)**: The photo button left of the message box opens **Photo library** or **Camera**. Attach up to 2 photos, such as a meal or a nutrition label, and send them with or without text. Each photo is resized so its longest side is at most 1280 px and re-encoded as JPEG at quality 0.7, which also drops EXIF data such as location. Photos wait as thumbnails above the box, each with a remove button, and show in your message once sent. For a meal, the assistant estimates portions and proposes `log_food` changes for you to confirm. Needs the matching `progress-graph-web` server.
- `expo-image-picker` and `expo-image-manipulator`. The app asks for camera access only when you first take a photo, and never for the microphone.

### Fixed
- **Reps are whole numbers when you type them**: Some Android keyboards show a decimal point on the number pad, so a set could be ticked with `4.5` reps and only be refused at **Finish workout**. The reps box now drops anything that isn't a digit, and ticking a set with non-whole reps says **Reps must be a whole number** straight away.
- **Start a split brings back the whole day**: **Start Pull** (or any split) used to copy only the last workout titled exactly like the split. A gym visit saved one exercise at a time, as "Pull", "Workout", "Cable row" and so on, came back as one exercise. It now also brings every other workout saved that same day, in the order they were saved. A workout titled as a different split, such as a Push the same morning, is left out.

### Changed
- `packages/core`: new `reminders.ts` with `dueReminders`, `zonedInstant`, `zonedDateKey`, `reminderOccursOn`, `weekdayOf` and `isTimeZone`; `Reminder` gains optional `email`, `dateKey` and `lastEmailedAt`; `UserPreferences` gains `timeZone`; reminder schemas accept `email` and `dateKey`, and `updatePreferencesSchema` accepts `timeZone`. The same as `progress-graph-web`.
- **Goal priority instead of a 1–10 weight (Android & iOS)**: The goal editor asks for **Priority**, **Low**, **Medium** or **High**, instead of a weight from 1 to 10. New goals start at Medium. Goals still store a weight: Low saves 2, Medium 5 and High 8, and an existing weight reads as Low (1–3), Medium (4–6) or High (7–10). Editing a goal keeps its weight unless you pick a different priority, so a goal at 7 stays at 7. Goal rows on Today and Plans, and the Today widget, show **High** or **Low** in place of `W7`, and nothing for Medium. Plans no longer shows the total weight. `@progress-graph/core` adds `GOAL_PRIORITIES`, `PRIORITY_WEIGHT`, `PRIORITY_LABEL`, `priorityOfWeight` and `weightForPriority`, the same in `progress-graph-web`. No server change.
- **Today replaces Start, Continue and Finish for the scheduled split**: The card no longer opens the logger. **Log Workout** still opens it for anything off the plan or another day, and saves with **Finish workout** as before, without the **Update Pull A / Save as new variation / Just this time** step. Switching variation partway through a day keeps the sets already ticked: the other variation's machines show, followed by the machines you trained that it doesn't list, and the next tick saves the workout as that variation.
- The outbox has a new `workout.update` op, sent as `PATCH /api/gym/workouts/{id}` with every set and the duration. Older queued `workout.create` ops replay as before.
- `packages/core`: new workout variation types and schemas (`WorkoutVariation`, `VariationExercise`, `createWorkoutVariationSchema`, `updateWorkoutVariationSchema`, `reorderWorkoutVariationsSchema`, `variationListQuerySchema`, `variationComparisonQuerySchema`), `splitKey`, `computeVariationComparison`, an optional `variationId` on workouts and on strength progress points, and `updateWorkoutSessionSchema.sets` from the web repo. The web repo has the same change.
- **`runtimeVersion` 1.1.11**: The notification's Rest, Stop and Reset buttons and the exercise list are native code, so they need a new APK. Over-the-air updates for 1.1.11 do not reach APKs built with 1.1.10.
- **`runtimeVersion` 1.1.10**: The workout notification module is native code, so it needs a new APK. Over-the-air updates for 1.1.10 do not reach APKs built with 1.1.9.
- **`runtimeVersion` 1.1.9**: New native modules need a new APK. Over-the-air updates for 1.1.9 do not reach APKs built with 1.1.8.
- `packages/core`: new `assistantImageSchema`, `ASSISTANT_MAX_IMAGES`, `ASSISTANT_MAX_IMAGE_BYTES` and `AssistantImage`, an optional `images` field on `AssistantMessage` and on the send-message body, and photo support in the chat reducer's `local` event. The web repo has the same change.

## [1.3.1] - 2026-12-06
### Fixed
- **No dark flash when closing drawers (Android)**: Closing Reminders, Profile, Chat history or a bottom sheet, especially with the back gesture, could flash the dim backdrop at full strength for one frame. On React Native 0.76's renderer, an animated view that re-renders resets its opacity to 1 until the next frame. The backdrop and the sliding sheet no longer re-render while closing, and update checks no longer re-render the whole app. Touches that start within 48 dp of either screen edge (the back-gesture zone) no longer grab the drawer's swipe-down handle.
### Changed
- **Mobile-only repo**: The website, API, `Web CI` and the E2E regression suite moved to [`sanjaya999/progress-graph-web`](https://github.com/sanjaya999/progress-graph-web). This repo keeps `apps/mobile` and its own copy of `packages/core`.
- **Staging app uses the staging server**: APK, IPA and OTA builds from `staging` now use `https://progress-graph-staging.vercel.app`. Builds from `main` keep `https://progress-graph.vercel.app`. A manual run's `api_url` input overrides either, and a server saved under **Profile → Server URL** still wins. The repo variable `EXPO_PUBLIC_API_URL` is no longer read.
- **iOS builds from `staging` are Staging builds**: `ios-ipa-release.yml` sets `APP_VARIANT=staging` on `staging`, so the IPA gets the `com.sanjaya.progressgraph.staging` bundle id.
- **Chat-style Assistant (Android & iOS)**: Your message appears the instant you tap send, and replies stream in smoothly, drawn once per frame. Replies render bullets, numbered lists, bold and headings, and wrap to full lines instead of short, ragged ones. While a reply streams, the send button becomes **Stop**, and stopping keeps what was already written. The chat stays put when you scroll up to read. A new chat opens on **What can I help with?** with four starter tiles, and the header shows the model name.
- **Easier to find the AI chat (Android & iOS)**: The chat icon now sits beside the bell on every tab, not just Overview. Profile has a **Chat with assistant** row above **AI assistant settings**. Saving your provider opens the chat, and the settings screen shows **Open chat** once a model is connected.
- **Mobile CI on `staging`**: `Android CI` and `iOS CI` run on pushes and pull requests to `staging` as well as `main`.

## [1.3.0] - 2026-12-06
### Added
- **Gratitude Next to Your Reflection (Android, iOS & Web)**: The **Daily reflection** section on Overview has a **Reflection · Gratitude** switch. Each is its own entry for the day, so you can write either one or both, and swapping never loses what you typed. Analytics lists a day's gratitude under its reflection as `Grateful for: …`. `POST /api/notes` accepts `content`, `gratitude` or both, and only overwrites what it is sent; older apps that send only `content` keep working. New nullable column `daily_notes.gratitude` (migration `apps/web/src/db/migrations/0004_gratitude.sql`, additive only).
- **AI Assistant (Android, iOS & Web)**: Chat with an assistant that reads your goals, check-ins, momentum, nutrition, water, weight, workouts and reminders. Open it from the chat icon beside the bell on Overview (Android, iOS) or in the top bar (Web). Replies stream in, with a short caption for each thing it looked up. Past chats are listed so you can reopen or delete them.
- **Confirm Before Anything Changes**: When the assistant proposes a change, such as `Add goal “Writing” · daily · Craft · weight 10` or `Log 500 ml of water on 2026-12-05`, it shows a card with **Confirm** and **Cancel**, and nothing is saved until you confirm. The card text comes from the app, not the model. Unconfirmed changes expire after an hour, and one turn can propose at most 10. The assistant cannot delete anything or touch your account, password or AI settings.
- **Bring Your Own Model**: **Profile → AI assistant** connects any OpenAI-compatible endpoint with your own base URL, model and API key, with presets for OpenAI, OpenRouter, Groq, DeepSeek and Gemini. **Test connection** checks the key and suggests models. The key is encrypted on the server and only its last four characters are ever shown. The section also shows how much of the prompt was served from the provider's cache.
- **`/api/assistant/*`**: Settings (`GET`/`PUT`/`DELETE`, `POST …/test`), conversations (list, create, get, delete), and streaming NDJSON endpoints to send a message and to confirm or cancel proposed changes. New tables `assistant_settings`, `assistant_conversations`, `assistant_messages` and `assistant_actions` (migration `apps/web/src/db/migrations/0003_ai_assistant.sql`, additive only).

### Fixed
- **Deleted reminders stop firing (Android)**: Reminders were repeating alarms that an app rebuilt only when it was opened. A reminder deleted in one install, such as Staging, kept firing every day from another install, such as Production. Reminders are now one-shot alarms for the next 14 days, rebuilt on every sync, so a stale install goes quiet within two weeks.
- **E2E regression suite uses the real date**: `scripts/regression-e2e.mjs` checked in on a fixed `2026-12-03`, so goals created after that day fell outside the chart window and the momentum checks failed.

### Changed
- **Reminders know what you've done (Android)**: A goal reminder skips any day the goal is already marked done, and otherwise reads **Not done yet** · `You haven’t done this today`, or **Halfway there** for a semi-done goal. Weekly and monthly goals stay quiet for the rest of a period they're done. A check-in reminder lists what is still open (`Writing is still open. Mark what you got done.`) and skips a day where every goal is logged. Marking or clearing a check-in reschedules reminders as soon as it reaches the server.

## [1.2.0] - 2026-12-03
### Added
- **Ghost in the Graph (Android, iOS & Web)**: The Momentum and Period Score charts race this period against the one just before it. On 7D, 30D and 90D a dashed ghost line (Momentum) or a thin tick over each bar (Period Score) shows where you were at the same point last time. The readout under the headline says `Ghost 99.5 · +4.5 ahead` or `Ghost 65% · +7 pts ahead`, with only the lead in green or red. Weekly and monthly views compare whole weeks and calendar months.
- **Ghost Toggle (Android, iOS & Web)**: A **Ghost** pill beside the range pills turns the ghost on or off and remembers the choice (on by default). On **All**, or before you have a full range of history, the pill stays in place, faded, with a hint such as `Ghost needs 7D, 30D or 90D`.
- **Scrub Against the Ghost (Android & iOS)**: Dragging across the chart shows both dates and values, such as `Nov 14 vs Oct 15 · 104.2 vs 99.5 · +4.7 ahead`. A 2px green or red segment joins the ghost point to yours, and a light haptic marks the start of a scrub and every switch between ahead and behind. Web tooltips show the same pair with **Index**, **Ghost** and **Lead** rows.
- **`ghost` on `GET /api/analytics` and `GET /api/collections/{id}`** and **`summary.weightedCompletionRate`**: Additive fields. Older apps ignore them, and new apps handle cached responses that lack them.
- **Repeat-Split Routine Preload & No-Duplicate Machine Picker (Android & iOS)**: Starting a split from the Gym schedule card (e.g. **Start Pull**) pre-loads the machines and set counts from your last matching session with a quiet `From last Pull` + `Clear` strip, and marks already-added machines as `✓ Added` (disabled) in the exercise picker.
- **Synced Weekly Workout Schedule (Android, iOS & API)**: Weekly workout schedules now sync via `user_preferences.workout_schedule` on `GET`/`PUT /api/preferences` (auto-migrating existing on-device schedules once) so your routine stays in sync across Production, Staging, and new devices.

### Changed
- **Steadier Charts (Android & iOS)**: Each chart draws its axes and data once, fades the ghost on the native driver, and redraws only a small cursor layer while you scrub. Turning the ghost on or off never moves the Y axis. Scrubbing no longer sends duplicate updates on 120Hz screens.
- **Scroll Past Charts Freely (Android & iOS)**: A chart claims a drag only once it is clearly sideways, so vertical scrolls that start on a chart keep scrolling the page. Tap a point to inspect it and tap it again to clear.
- **Scrubbing Leaves the Controls Alone (Android & iOS)**: Only the headline and the chart redraw while you scrub, not the metric switch, range pills or streak.
- **Snappier Web Charts**: Charts no longer replay their draw-in animation on every update, the Momentum line is drawn straight between points as on mobile, the Y axis uses round ticks, and touch scrolling on phones passes through the chart.
- **One Period Score Everywhere**: The Period Score headline on Web and in collections now uses the same weighted completion as the mobile app.

## [1.1.9] - 2026-12-03
### Added
- **Android updates without an APK rebuild**. Staging and Production APKs with Expo Updates can download JavaScript and asset updates from their own GitHub Release. Select **Instant update ready · Restart** in Overview or Profile to apply the download. The first update-capable APK and later native changes still ship through the APK updater.

### Fixed
- **No Flicker on First Tab Visit (Android & iOS)**: Opening a tab for the first time no longer jumps by the status bar height for one frame, flashes a blank profile photo, or shows a spinner before the cached data. Overview, Plans, Analytics and the enabled Gym and Nutrition tabs now load in the background at launch and draw from the device cache. They still fetch from the server only when you open them, and switched-off tabs never load.

### Changed
- **Overview Header Matches Every Tab (Android & iOS)**: The date picker above the Overview greeting is gone, so the title, bell and profile photo sit at the same height on all five tabs. Overview always shows today. Pick earlier dates in Nutrition and Analytics.

## [1.1.8] - 2026-12-03
### Added
- **Compact Today's Goals Check-In Rows (Android & iOS)**: Each goal on Overview now fits on one ~64dp row instead of a tall card. Lists of 8 or more goals fold to the first 5 behind **Show all**, with unanswered goals first. Row order stays fixed while you tap, so a check-in never moves the row under your finger.
- **Weekly Workout Schedule (Android & iOS)**: Gym opens with today's split ("Today · Push") from a 7-day schedule you set once, with Push/Pull/Legs, Upper/Lower, Full Body 3x and 5-Day Split templates or a custom name and rest toggle per day. **Start Push** opens the logger titled with the split.
- **Body Weight Target (Android & iOS)**: Set a target weight to see percent complete, what is left, weekly pace and weeks to target, for losing, gaining or holding. Follows the kg/lb preference.
- **Streak and Hydration Widgets (Android)**: **Streak** (2×2) shows the day streak, today's check-ins and the Momentum Index with its 7-day trend. **Hydration** (4×2) shows water against today's target, plus calories left and protein, and opens Nutrition on tap.
- **`waterTargetMl` on `GET /api/widget/summary`**: Additive field so the Hydration widget can show the target before any water is logged.
- **Channel-Isolated Staging Auto-Updater (Android)**: `GET /api/app/latest?channel=production|staging` returns only that channel's GitHub Release and APK, and `updateChannel.ts` checks the channel, package name, tag prefix and APK file name. Production and Staging update independently and never install each other's APK.
- **ESLint 9 Flat Config (`core`, `web`, `mobile`)**: `pnpm lint` (`--max-warnings 0`) runs in Web, Android and iOS CI, with React Hooks and Next.js Core Web Vitals rules, a ban on `Animated.timing`, and a ban on literal corner radii and drop shadows in the mobile app.
- **Wide Desktop Web Layout**: Overview, collection, Nutrition and Analytics pages use more of the width on large screens, and Profile on web and mobile uses flat sections instead of cards.

### Changed
- **Instant Check-Ins (Android & iOS)**: A synced change now reloads only the screens it affects, and only on the visible screen: a Done / Semi / Miss tap no longer refetches food, weight, reflections or workouts, and hidden tabs catch up when you return to them. The server URL and session token are read from storage once per launch, and widget redraws after a burst of taps are coalesced into one.
- **No Layout Jumps While Syncing (Android & iOS)**: The sync notice floats above the bottom of the screen instead of pushing the page down, and now also shows on collection screens.
- **Screens Keep Their Layout While Loading (Android & iOS)**: Changing date, range, cadence, collection or exercise keeps the previous figures on screen until the new ones arrive, instead of collapsing to a spinner. A date you already opened this session appears in the same frame.
- **Charts Redraw Only When Their Data Changes (Android & iOS)**: The Overview chart and every line and bar chart skip redraws when a tap changes nothing they show.
- **0ms Writes (Android & iOS)**: Saving a reflection or weigh-in, removing a weigh-in, deleting a food log, and archiving, restoring or deleting a goal update the screen at once and put things back if the write fails. Food deletes go through the offline outbox, so they work offline and cancel a food log that never left the device.
- **Fixed-Height Controls (Android, iOS & Web)**: The **Save reflection** and **Remove this weigh-in** buttons, the Period Score legend, the water **Undo** button and the logged-weight line stay laid out when unused, so typing or toggling never shifts the page. Section titles stay on one line.
- **Web Check-Ins Land in Order**: Rapid clicks on one goal are sent one after another, and charts keep the previous range on screen while a new one loads.
- **Notifications (Android)**: Reminders post to three channels you can tune separately: **Daily check-in** (high priority), **Hydration** and **Meals & weigh-ins** (quiet). Each carries its category as a subtitle and the launcher mark as its large icon. The status bar icon uses a heavier cut of the mark so it stays legible at 24dp.
- **Mobile Design Tokens and Flat Check-In Track**: Spacing, corner radii, control heights and hairlines come from `src/lib/tokens.ts`. Done | Semi | Miss is a single sunken track like the kg | lb control, without outlines or shadows.
- **0ms Water Add and Undo (Android & iOS)**: Water taps update at once, an undo cancels an add that never left the device, the **Undo** button keeps a fixed slot, and a **Custom** sheet adds any amount or a named container.

### Fixed
- **Staging Widgets Open the Staging App (Android)**: Widget taps open the build they belong to (`progressgraph-staging://` on Staging) instead of Production.
- **Check-In Briefly Reverting (Android & iOS)**: A reload that started while a tap was still being stored could overwrite that tap with older server data.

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
