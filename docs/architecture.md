# Mobile app architecture

The Expo Router screens call the typed REST client in `apps/mobile/src/lib/api.ts`. The website and API use Next.js and Neon Postgres in the web repository. The app stores its session token in Expo SecureStore and sends it in the API's Bearer authorization header. Shared types, schemas, and scoring live in `packages/core`. [Website and API repository](https://github.com/sanjaya999/progress-graph-web)

## Offline sync

The read cache and mutation outbox use AsyncStorage. Both are scoped to the signed-in account and API server. Supported mutations, including check-ins and workout logs, can queue in the outbox while offline. The app retries queued work on foregrounding or when it can reach the server. Sync status shows pending changes and failures that need attention.

## Feature preferences

Profile preferences control which modules the app shows. Gym and Nutrition can be toggled under **Modules & Units**. Documents starts disabled and can be enabled under **Miscellaneous**. The Assistant shortcut opens chat, which requires a configured provider. The server sends opted-in reminder emails, while the app schedules local device notifications.
