# Friends, messages, calls and compare

People add friends by username, message them one to one or in groups, call them, and can compare one progress line each. Shared code: `packages/core/src/social` (types, schemas, encryption, duel scoring). The app repo holds an identical copy of that folder.

## Rules that must hold

1. **The server never sees content.** Message text, media, group names, reactions and call descriptions are sealed on the device. The server stores and forwards ciphertext and never logs request bodies.
2. **Progress stays private.** The only progress data another person can receive is `DuelPlayer`: a line and a percentage. Never a goal, title, check-in, count, streak, note, email or time zone. Both people must have Compare on in a conversation they share.
3. **Membership is checked in the database on every request.** A person who is not a current member gets `404`, the same as for an id that does not exist.
4. **Blocking wins.** Either side's block hides both from lookup, ends the friendship, refuses DMs and calls between them and stops their DM compare. They stay in shared groups.
5. **No dedicated icon.** The feature's way in is people's faces.

## Where things run

```
app / web ── HTTPS ──► Vercel /api/social (auth, membership, Neon) ──signed POST /publish──┐
          ── WSS ───► Worker progress-graph-live ◄─────────────────────────────────────────┘
          ── PUT/GET sealed files ──► same Worker ──► R2 progress-graph-media
          ◄═ audio and video, device to device (WebRTC), through Cloudflare TURN when needed ═►
```

- One Worker serves staging and production, as with Documents: both share a database, so user ids match.
- **Tokens.** Vercel signs with an Ed25519 key derived from `AUTH_SECRET` (HKDF, info `pg-live/v1`). The Worker holds only the public key (`LIVE_PUBLIC_KEYS`, comma-separated), so it needs no shared secret. `workers/live/src/tokens.ts` signs and verifies for both sides. A token is `base64url(JSON).base64url(signature)`; every token has `k` (kind) and `exp` (Unix seconds, at most a day ahead).

| `k` | Claims | Lifetime | Use |
|---|---|---|---|
| `connect` | `u` user, `d` device, `o` shows online | 60 s | `GET /connect?ticket=` upgrade |
| `ice` | `u` | 1 h | `GET /ice?ticket=` → `{ iceServers: IceServer[] }` |
| `pass` | `u`, `c` conversation, `m` current member ids | 1 h | typing, presence and call signals on the socket |
| `publish` | `h` = base64url SHA-256 of the body | 60 s | `POST /publish`, header `X-Live-Token` |
| `put` | `key`, `size`, `type` | 10 min | `PUT /m/{key}?t=` |
| `get` | `key` | 1 h | `GET /m/{key}?t=` |
| `del` | `key` | 60 s | `DELETE /m/{key}?t=` |

- `{key}` is the whole object key, so a sealed file is at `/m/m/<owner>/<media id>?t=`.
- Object keys: `m/<owner>/<media id>` for sealed files (type `application/octet-stream`), `a/<user>/<random 128-bit id>` for avatars (WebP or JPEG, magic bytes checked). `GET /a/{user}/{id}` is public and immutable: the address is unguessable and avatars are not secret from friends. Sealed files need a `get` token.
- The Worker keeps **one Durable Object per user** (`Inbox`, SQLite class, WebSocket Hibernation). `ping` is answered by `setWebSocketAutoResponse`, so an idle phone costs nothing. `/publish` takes `{ deliveries: [{ to: string[], event: LiveServerEvent }] }` and answers `202` before it delivers.
- **Socket rules.** `watch` adds people, each until its pass expires: send it again with a fresh pass within the hour, and after every reconnect. `o` applies to all of a person's devices as soon as any device connects with a new value; with `o` off, neither status nor typing crosses in either direction. Offline is announced 8 seconds after the last socket closes. A frame that is malformed or carries a bad pass is ignored. Close codes: `4001` this device connected again, `4002` more than ten devices, `1008` too many messages, `1009` over 256,000 characters.
- A failed publish or push never fails the request that caused it. Clients refetch on reconnect.
- Vercel reads the Worker's address from `LIVE_WORKER_URL`, defaulting to `https://progress-graph-live.progress-graph-docs.workers.dev`.

## Encryption

| Thing | How |
|---|---|
| Identity | X25519, derived from a 32-byte seed made on the first device |
| Conversation key | Random 256 bits per epoch, sealed to each member with static X25519 + HKDF-SHA256 + XChaCha20-Poly1305, so it also proves who sealed it |
| Message, title, reaction, call signal | XChaCha20-Poly1305 under a key derived per purpose. Padded to 64 bytes. Bound to conversation, epoch, sender and id |
| File | Its own random key, carried inside the message |
| Call media | WebRTC DTLS-SRTP. The certificate fingerprint travels sealed, so the relay cannot listen |

**A new device** gets the seed by typing the 28-character recovery code, or by approval on a signed-in device after both show the same 30 digits. The digits cover the new device's one-time key and the account's public key, so the server can swap neither, and the new device refuses a seed of any other account. **Without either**, the person starts a new identity: old messages stay unreadable and friends see "security code changed".

**Epochs** move when someone is added, removed, leaves or replaces their identity. Adding and removing send the whole next epoch in the same request. Leaving and identity changes set `needsRotation`; the next sender moves it first (`POST …/keys`). Newcomers get no earlier epoch.

**What it does not do.** The server knows who talks to whom, when, message sizes, and that a call happened. There is no forward secrecy inside an epoch: whoever steals a device's keys can read that conversation's past. A dishonest server could hand out a false public key; clients pin the first key they see for a person, warn when it changes, and show a security code to compare. In a group, a member colluding with the server could forge another member's message. Say this plainly wherever the feature is explained; never write "unbreakable".

## Database (`0009_social.sql`)

Additive only: new tables, no change to an existing one. Idempotent, `lock_timeout` 5 s. Every table cascades from `users`, except that a group outlives its maker, an envelope outlives the person who sealed it, and `media_objects` rows stay (their references become null) until the file is deleted.

| Table | Columns |
|---|---|
| `social_profiles` | `user_id` pk, `username` unique, `name`, `bio`, `avatar_key`, `read_receipts` true, `show_online` true, timestamps |
| `social_keys` | `user_id` pk, `version`, `public_key`, `recovery`, `updated_at` |
| `social_links` | `id`, `user_id`, `public_key`, `box`, `expires_at` (10 min), `created_at` |
| `friendships` | `user_a` < `user_b` pk, `requested_by`, `accepted_at`, `created_at` |
| `social_blocks` | `blocker_id`, `blocked_id` pk, `created_at` |
| `social_reports` | `id`, `reporter_id`, `reported_id`, `reason`, `note`, `created_at` |
| `conversations` | `id`, `kind`, `dm_key` unique (`a:b`, null for groups), `title_ciphertext`, `title_epoch`, `epoch`, `needs_rotation`, `last_seq`, `rev`, `created_by`, timestamps |
| `conversation_members` | `conversation_id`, `user_id` pk, `role`, `joined_seq`, `first_epoch`, `delivered_seq`, `seen_seq`, `compare` false, `muted` false, `hidden_seq` (a cleared DM is listed again once `last_seq` passes it), `left_at` |
| `conversation_keys` | `conversation_id`, `epoch`, `user_id` pk, `sender_id`, `sender_public_key`, `recipient_public_key`, `sealed` |
| `messages` | `id` pk, `conversation_id`, `seq`, `rev`, `sender_id`, `epoch`, `ciphertext`, `system` jsonb, `created_at`, `edited_at`, `deleted_at`; unique (`conversation_id`, `seq`); index (`conversation_id`, `rev`) |
| `message_reactions` | `id`, `message_id`, `user_id`, `epoch`, `ciphertext`, `created_at`; pk (`message_id`, `id`) |
| `media_objects` | `id`, `owner_id`, `conversation_id` (null for an avatar), `message_id` null until sent, `r2_key` unique, `size_bytes`, `created_at` |
| `calls`, `call_participants` | the call and its `outcome`, one running per conversation; `call_id`, `user_id` pk, `device_id`, `joined_at` (null for someone who declined), `left_at` |
| `push_devices` | `token` pk, `user_id`, `device_id`, `platform`, `updated_at` |
| `social_rate_limits` | `user_id`, `action` pk, `window_start`, `hits` |

- `seq` and `rev` come from one statement that updates `conversations` and inserts the message, so parallel sends cannot collide. The Neon HTTP driver has no interactive transactions: use one CTE statement or `db.batch`.
- Sending the same id twice returns the first message. An id already used elsewhere is `409`.
- Every write to a conversation first locks its row, so the statements after it see the members, epoch and `seq` as they are (`apps/web/src/lib/social/sql.ts`, which also gives the order locks are taken in).
- Edits, deletes and reactions raise the message's `rev`. An edit is allowed for 24 hours. A delete clears the ciphertext and reactions and removes its files from R2.
- A member reads only messages after their `joined_seq` and keys from their `first_epoch`.

## API (`/api/social/*`)

All `authenticated(...)`. Bodies use the schemas in core. A refusal may carry `code: SocialErrorCode` beside `error`. A route that names no answer below gives `{ ok: true }`, and every change to a conversation, its key or its members gives `{ conversation }`.

| Route | Purpose |
|---|---|
| `GET /me`, `PUT /me` | `SocialMe`. `PUT` creates the profile (username required the first time) or changes it |
| `POST /me/avatar` | `{ mime, sizeBytes }` → `{ key, uploadUrl }`; then `PUT /me { avatarKey }` |
| `PUT /keys` | First key, or a replacement identity → `{ publicKey, version }`. The same key again only stores a new recovery code |
| `GET /keys/recovery` | `{ recovery, publicKey, version }`; 10 reads an hour |
| `POST /links`, `GET /links` | A new device asks → `{ id, publicKey, createdAt, expiresAt }`; signed-in devices list `{ links: { id, publicKey, createdAt }[] }` |
| `GET /links/{id}`, `PUT /links/{id}`, `DELETE /links/{id}` | Poll for `{ box }`, null while waiting · approve with a box · refuse. The row is deleted once read |
| `GET /people?username=` | Exact match only → `{ person, state: FriendState }`. No list, no partial search; 30 a minute. `404` for a block either way |
| `GET /friends`, `POST /friends` | `FriendsList` · request (accepts one waiting the other way) → `{ state }` |
| `PUT /friends/{userId}`, `DELETE /friends/{userId}` | Accept · decline, cancel or unfriend → `{ state }` |
| `GET /blocks`, `PUT /blocks/{userId}`, `DELETE /blocks/{userId}` | `{ blocked: SocialPerson[] }` · block · unblock |
| `POST /reports` | |
| `GET /conversations`, `POST /conversations` | `{ conversations }` newest first · create. A second DM with the same person returns the first. Members must be the caller's friends |
| `GET /conversations/{id}`, `PATCH`, `DELETE` | One · mute, compare, title (any member) · leave (a group; a DM only disappears for the caller until the next message) |
| `GET /conversations/{id}/keys`, `POST …/keys` | `{ keys: KeyEnvelope[] }` · move the epoch (`EpochInput`) |
| `GET /conversations/{id}/pass` | `{ pass, expiresAt }`. In a DM with someone who is no longer a friend it names only the caller |
| `POST /conversations/{id}/members` | Admin adds friends, with the next epoch |
| `PUT`, `DELETE /conversations/{id}/members/{userId}` | Admin sets a role · removes, with the next epoch in the body |
| `GET /conversations/{id}/messages` | `MessagePage`: latest, `before`, or `sinceRev` |
| `POST /conversations/{id}/messages` | `{ message }` |
| `PATCH`, `DELETE /messages/{id}` | Sender edits · sender deletes (an admin may delete in a group) |
| `PUT`, `DELETE /messages/{id}/reactions/{reactionId}` | Both, like edits and deletes, → `{ message }` |
| `POST /receipts` | Positions only move forward. Conversations the caller is not in are skipped |
| `POST /media` | → `{ id, uploadUrl }`, sent as `application/octet-stream`. Per-user and global quota behind an advisory lock |
| `GET /media/{id}` | `{ url, expiresAt }` for a member of its conversation |
| `GET /compare?range=&dateKey=` | `Duel` with the caller and every friend whose DM has Compare on for both (the 100 most recent). `dateKey` is kept within a day of the server's date, so nobody can walk back through a friend's past |
| `GET /conversations/{id}/compare` | The same for one conversation, with `record` in a DM |
| `POST /calls` | Starts and rings, or returns the one already running → `{ call }` |
| `POST /calls/{id}/join`, `/leave`, `/decline` | `{ call }`. The last one leaving ends it and writes the `call` system message |
| `POST /live` | `{ deviceId }` → `LiveSession` |
| `PUT /push`, `DELETE /push` | Register `{ token, platform, deviceId }` or forget `{ deviceId }` |
| `GET /gifs?q=` | Search proxy → `{ gifs: { id, previewUrl, url, width, height }[] }`, trending without `q`, `404` unless `GIPHY_API_KEY` is set. The device downloads the small rendition, encrypts and sends it like any file, so friends never contact the GIF service |
| `GET /live-key` | Public. `{ publicKey }`, the value for the Worker's `LIVE_PUBLIC_KEYS` |
| `GET /api/cron/social-cleanup` | Bearer `CRON_SECRET`. Unsent media past an hour, expired links, calls left ringing or empty |

**DMs need a friendship.** Once two people are no longer friends, sending, editing, reacting, uploading and calling in their DM are `403 not_friends`, and Compare is switched off on both sides, so being friends again shares nothing until each turns it on.

**Compare.** Each person's line uses their own today: `user_preferences.time_zone`, else the caller's `dateKey`. Load goals (archived included) and check-ins for the range, pass them to `computeDuelLine`, and return only its result.

**Push.** `FCM_SERVICE_ACCOUNT` (a service account JSON) turns on Firebase Cloud Messaging. Messages are data-only: `{ t: 'message' | 'call', conversationId, callId? }`, never a name or text. The phone fetches, decrypts and writes the notification itself. A `call` push also goes out when an unanswered call ends, and to the person's own phones when they answer: a phone that then finds no ringing call it could answer stops ringing. Muted chats get none. Without it the app relies on the socket while open and a background check about every 15 minutes.

## Calls

Full mesh, up to six people. Between each pair, the larger user id is the polite peer (perfect negotiation). Capture is 1280×720 at 30 fps with a 2.5 Mbps ceiling for two people, 480p for three, 360p for more; the browser and phone lower it when the network or heat demands. A device that joins stops the person's other devices ringing. Ringing ends after 45 seconds; the server gives up on it after 60. A DM call ends when either person leaves. In a group it goes on until the last one leaves, and someone who declines gets `call` with `status: 'ended'` on their own devices only, then `conversation`, which brings back the call they can still join. One device per person: joining from another moves them.

## Media budget

Pictures are resized, stripped of metadata and compressed **before** encryption, on the device: `MEDIA_LIMITS` in core. Try WebP at quality 0.72 and step down (0.72, 0.6, 0.5, 0.4, then a smaller edge) until under `targetBytes`; refuse above `maxBytes`. A blurred preview of at most 24 px travels inside the message.
