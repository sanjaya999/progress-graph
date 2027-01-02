# Client architecture

## Desktop

The Rust client in `apps/desktop` uses GPUI Kit for windowing and controls. The API adapter reads and writes credentials through Secret Service on Linux, Credential Manager on Windows and Keychain on macOS. It sends HTTPS requests on a background executor. Overview uses the server’s analytics points and summary. Check-ins use the local calendar day, ISO week or month. A failed write requires a manual retry.

The desktop social client uses the same envelopes, recovery codes and device approval flow as the phone. It stores the account seed and trusted public keys in the system keychain. It keeps conversation keys and decrypted history in memory and drops them on sign-out. The WebSocket receives presence and typing events and triggers a refresh after message changes or a reconnect. A failed send can be retried with its original ID while the client remains open.

The reader loads whole-message GIF links directly from hosts allowed by the core GIF rules. Those hosts receive the reader’s IP address. The sender resolves supported page links through the GIF page endpoint. For other HTTPS GIF addresses, the sender fetches the file and uploads it encrypted. If the file cannot be sent, the message stays a plain link requiring a click. The client disables redirects and sends no referrer or session header. Local attachments go through the encrypted media flow. Voice notes use the bundled audio helper through pipes, with Opus in WebM for recordings.

The Desktop workflow runs the Rust client against loopback HTTP and WebSocket fixtures and a TypeScript core peer. In these tests credentials stay in memory. The host keychain, real microphone, speaker and notification permissions still need native desktop checks. Screenshot fixtures are only available in debug builds.

The separate media crate exercises native WebRTC with synthetic audio and video on runners. The client does not yet expose calls.

## Mobile

The Expo Router screens call the typed REST client in `apps/mobile/src/lib/api.ts`. The website and API use Next.js and Neon Postgres in the web repository. The app stores its session token in Expo SecureStore and sends it in the API's Bearer authorization header. Shared types, schemas, and scoring live in `packages/core`. [Website and API repository](https://github.com/sanjaya999/progress-graph-web)

### Today

`app/(tabs)/index.tsx` holds the graph on its ribbon, the goals, water and the day's note, from `src/features/today`. One native-driven scroll value moves and fades the ribbon. React renders while scrolling only when the ribbon changes between open, moving and folded.

- **Answers** move the graph at once. `lib/indexMoves.ts` adds what they are worth to any chart that was confirmed before the server had them, so a cached range is right offline too.
- **The note** saves itself 800 ms after the last key, and when the field, the page, the app or the day is left. `lib/noteDrafts.ts` keeps a draft per date and entry until exactly that text is in the outbox.
- **Goals** are ordered when the list appears: those without an answer first. An answer never moves a row.

## Offline sync

The read cache and mutation outbox use AsyncStorage. Both are scoped to the signed-in account and API server. Supported mutations, including check-ins and workout logs, can queue in the outbox while offline. The app retries queued work on foregrounding or when it can reach the server. Sync status shows pending changes and failures that need attention.

## Feature preferences

Profile preferences control which modules the app shows. Gym and Nutrition can be toggled under **Modules & Units**. Documents starts disabled and can be enabled under **Miscellaneous**. The Assistant shortcut opens chat, which requires a configured provider. The server sends opted-in reminder emails, while the app schedules local device notifications.
