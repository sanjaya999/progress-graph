# Progress Graph desktop preview

The GPUI client uses the production HTTP API. Both hosted environments share a database with real accounts. Keep automated testing on the loopback fixtures in the Desktop workflow. Do not sign in to either service for screenshot or smoke tests.

## Reviewing a build

The Desktop workflow runs the app on Linux, Windows, Apple Silicon and Intel Mac. Its screenshot fixtures bypass session restoration, the keychain and the network. The Linux artifact contains wide and narrow PNGs in both themes. Other hosts export only application windows that the OS lets the runner read.

Use Ctrl on Linux and Windows, or Command on Mac, with 1 for Overview, 2 for Chats, 3 for People and R to refresh. Select a message bubble for reply and reaction controls. Select your own message for edit and delete. Click the profile circle to change theme, approve another device or sign out.

The client requires an unlocked system credential store. Linux uses Secret Service. Windows uses Credential Manager. macOS uses Keychain. Ship both helpers beside the executable. The progress-media process runs WebRTC and manages the system microphone and speakers. The pg-voice process encodes and decodes voice notes and captures the selected camera. The workflow builds it from pinned FFmpeg 8.1.4 and Opus 1.6.1 sources and tests the copy installed beside the application.

## What the automated checks cover

- The Rust HTTP fixture exercises email registration, login, Overview reads, check-ins and logout.
- The Node fixture validates requests with the core schemas. Two Rust messaging engines use separate in-memory identities. A TypeScript peer opens their encrypted messages and returns its own. The tests cover receipts, WebSocket events, a forced disconnect, history, edits, reactions, pictures, retries, GIF links and group key changes.
- The Desktop interoperability workflow checks both directions of the Rust and TypeScript crypto formats with fresh synthetic vectors. The Desktop media workflow measures decoded sound and motion between media processes and Chromium. The app contract test separately exchanges sealed signaling through a loopback WebSocket. Neither test uses live accounts or production relays.

## Call handoff checks

Use authorized test devices on different networks for these checks before distribution.

1. Call a phone and a browser from a desktop. Call back while the desktop window is closed. Confirm one tone, one call window, and that answering on another device clears both. Repeat with a muted chat, Do Not Disturb, a blocked caller and a recent decline.
2. Confirm the camera stays off when answering with audio only. Check echo, microphone mute, speaker selection, camera switching, permission denial and unplugging. Check the whole picture in the small and full-screen views.
3. Try a three-person group, then six people. Change Wi-Fi, sleep and resume, move a participant to another device and leave. Check a relay-only network. The update button must stay hidden while ringing or connected.
4. Sign out during the call and check that capture ends, the call window closes and the notification clears.

## Before distribution

Check real keychain prompts and persistence, system notification permissions, microphone capture and speaker playback on each platform with approved test accounts. Check that muted conversations stay silent and a locked session never shows decrypted previews. Verify GIF playback on the target window system. The synthetic tests do not exercise third-party GIF services.

Keep the Roboto Flex OFL notice with the bundled static font instances. The host-specific licenses artifacts list Cargo dependencies by version and license. Include applicable third-party notices and source information with packages. Ship the separate LGPL helper with its notices, build script and corresponding source archives.
