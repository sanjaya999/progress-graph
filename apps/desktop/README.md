# Progress Graph desktop preview

The GPUI client uses the production HTTP API. Both hosted environments share a database with real accounts. Keep automated testing on the loopback fixtures in the Desktop workflow. Do not sign in to either service for screenshot or smoke tests.

## Reviewing a build

The Desktop workflow runs the app on Linux, Windows, Apple Silicon and Intel Mac. Its screenshot fixtures bypass session restoration, the keychain and the network. The Linux artifact contains wide and narrow PNGs in both themes. Other hosts export only application windows that the OS lets the runner read.

Use Ctrl on Linux and Windows, or Command on Mac, with 1 for Overview, 2 for Chats, 3 for People and R to refresh. Select a message bubble for reply and reaction controls. Select your own message for edit and delete. Click the profile circle to change theme, approve another device or sign out.

The client requires an unlocked system credential store. Linux uses Secret Service. Windows uses Credential Manager. macOS uses Keychain. The audio-only pg-voice helper must be shipped beside the executable. The workflow builds it from pinned FFmpeg 8.1.4 and Opus 1.6.1 sources and tests the copy installed beside the application.

## What the automated checks cover

- The Rust HTTP fixture exercises email registration, login, Overview reads, check-ins and logout.
- The Node fixture validates requests with the core schemas. Two Rust messaging engines use separate in-memory identities. A TypeScript peer opens their encrypted messages and returns its own. The tests cover receipts, WebSocket events, a forced disconnect, history, edits, reactions, pictures, retries, GIF links and group key changes.
- The Desktop interoperability workflow checks both directions of the Rust and TypeScript crypto formats with fresh synthetic vectors. The separate Desktop media workflow exercises WebRTC independently of the application.

## Before distribution

Check real keychain prompts and persistence, system notification permissions, microphone capture and speaker playback on each platform with approved test accounts. Check that muted conversations stay silent and a locked session never shows decrypted previews. Verify GIF playback on the target window system. The synthetic tests do not exercise third-party GIF services.

Keep the Roboto Flex OFL notice with the bundled static font instances. The host-specific licenses artifacts list Cargo dependencies by version and license. Include applicable third-party notices and source information with packages. Ship the separate LGPL helper with its notices, build script and corresponding source archives.
