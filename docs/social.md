# Friends, messages, calls and compare

People add friends by username, message them one to one or in groups, call them, can compare one progress line each, and share steps on two weekly lists: friends, and everyone. Shared code: `packages/core/src/social` (types, schemas, encryption, duel scoring, step ranks). The app repo holds an identical copy of that folder.

## Rules that must hold

1. **The server never sees content.** Message text, media, group names, reactions and call descriptions are sealed on the device. The server stores and forwards ciphertext and never logs request bodies.
2. **Progress stays private.** The only progress data another person can receive is `DuelPlayer`: a line and a percentage. Never a goal, title, check-in, count, streak, note, email or time zone. Both people must have Compare on in a conversation they share. Apart from that, friends who both take part in the step list (on by itself, off with one switch) see each other's `StepBoardRow`: a person, one number of steps for a whole week, and a rank. On the list of everyone (`GlobalStepRow`, also on by itself with its own switch) a stranger is a short name such as "Mira S.", the same number and a rank: no id, username, photo or key, so nobody can be looked up or written to from there.
3. **Membership is checked in the database on every request.** A person who is not a current member gets `404`, the same as for an id that does not exist.
4. **Blocking wins.** Either side's block hides both from lookup, ends the friendship, refuses DMs and calls between them and stops their DM compare. They stay in shared groups, where each still sees the other’s name, picture and messages.
5. **One way in.** The chats button at the top of Today opens every chat, and from there people and requests. A dot on it means something new. It also leads to setup and to unlocking messages, and is hidden when the server has no social features.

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
| `relay` | `u` | 1 h | `GET /api/social/ice?ticket=` on the web API: `LiveSession.iceUrl` |
| `ice` | `u` | 60 s | Vercel’s own `GET /ice?ticket=` to the Worker → `{ iceServers: IceServer[] }` |
| `pass` | `u`, `c` conversation, `m` current member ids, `iat` when it was issued | 1 h; 120 s when `m` names only the caller | typing, presence and call signals on the socket |
| `publish` | `h` = base64url SHA-256 of the body | 60 s | `POST /publish`, header `X-Live-Token` |
| `put` | `key`, `size`, `type` | 10 min, checked again once the body has arrived | `PUT /m/{key}?t=` |
| `get` | `key` | 1 h | `GET /m/{key}?t=` |
| `del` | `key` | 60 s | `DELETE /m/{key}?t=` |

- `{key}` is the whole object key, so a sealed file is at `/m/m/<owner>/<media id>?t=`.
- Object keys: `m/<owner>/<media id>` for sealed files (type `application/octet-stream`), `a/<user>/<random 128-bit id>` for avatars (WebP or JPEG, magic bytes checked). `GET /a/{user}/{id}` is public and immutable: the address is unguessable and avatars are not secret from friends. Sealed files need a `get` token.
- The Worker keeps **one Durable Object per user** (`Inbox`, SQLite class, WebSocket Hibernation). `ping` is answered by `setWebSocketAutoResponse`, so an idle phone costs nothing. `/publish` takes `{ deliveries: [{ to: string[], event: LiveServerEvent }], revokes?: Revoke[], ends?: string[] }`. Deliveries alone are answered `202` before they are delivered. With `revokes` or `ends` it answers only when every inbox has them, `502` if one fails, and Vercel then sends those once more.
- **Taking back passes.** `Revoke` is `{ to, c, u, before }`: the inboxes in `to` refuse passes for conversation `c` issued before `before` (Unix seconds) that belong to or name `u`, or every such pass when `u` is null. `before: 0` lifts it. Vercel sends one when someone is removed or leaves, when a friendship ends and on a block, and lifts it when they are added or friends again. The sender’s inbox, the receiver’s inbox and the one being watched all check, a watch that rested on such a pass ends at once, and whoever loses their last watch of a person is told that person is offline. Clients do nothing.
- `ends` closes every socket those users have. Only a Google takeover sends it.
- **Socket rules.** `watch` adds people, each until its pass expires: send it again with a fresh pass within the hour, and after every reconnect. `o` applies to all of a person's devices as soon as any device connects with a new value; with `o` off, neither status nor typing crosses in either direction. Offline is announced 8 seconds after the last active socket closes or goes away. A socket starts active; `activity` with `active: false`, or `&away=1` on the `/connect` address, means nobody is at that device. It still gets every event, and a person with only such sockets is not shown as online. The desktop app uses it while hidden or idle. A frame that is malformed or carries a bad pass is ignored. A `typing` frame counts as one message for each member its pass names. A socket lives an hour: the first frame or event after that closes it, and the client reconnects with a new ticket. Close codes: `4001` this device connected again, `4002` more than ten devices, `4003` this socket is over an hour old or its session has ended (ask `POST /live` again), `1008` too many messages, `1009` over 256,000 characters.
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

**What it does not do.** The server knows who talks to whom, when, message sizes, and that a call happened. There is no forward secrecy inside an epoch: whoever steals a device's keys can read that conversation's past. A dishonest server could hand out a false public key; clients pin the first key they see for a person, warn when it changes, and show a security code to compare. In a group, a member colluding with the server could forge another member's message. A dishonest server could also:

- show the text from before an edit, or go back to it: an edit is sealed like a new message and carries no counter,
- leave out, reorder or redate messages, since order and time are its own,
- write the plain lines ("left", "added", a call) itself,
- list an extra member. That person can read nothing sent before, but the next device that moves the key would seal it to them. The member list shows them.

Say this plainly wherever the feature is explained; never write "unbreakable".

## Database (`0009_social.sql`, `0010_social_hardening.sql`)

Run `0010` before deploying the code that uses it, and deploy the Worker before the web app. Both are additive only: new tables, no change to an existing one. Idempotent, `lock_timeout` 5 s. Every table cascades from `users`, except that a group outlives its maker, an envelope outlives the person who sealed it, and `media_objects` rows stay (their references become null) until the file is deleted.

| Table | Columns |
|---|---|
| `social_profiles` | `user_id` pk, `username` unique, `name`, `bio`, `avatar_key`, `read_receipts` true, `show_online` true, timestamps |
| `social_keys` | `user_id` pk, `version`, `public_key`, `recovery`, `updated_at` |
| `social_links` | `id`, `user_id`, `public_key`, `box`, `expires_at` (10 min), `created_at` |
| `friendships` | `user_a` < `user_b` pk, `requested_by`, `accepted_at`, `created_at` |
| `social_blocks` | `blocker_id`, `blocked_id` pk, `created_at` |
| `social_reports` | `id`, `reporter_id`, `reported_id`, `reason`, `note`, `created_at` |
| `conversations` | `id`, `kind`, `dm_key` unique (`a:b`, null for groups), `title_ciphertext`, `title_epoch`, `epoch`, `needs_rotation`, `last_seq`, `rev`, `created_by`, timestamps, `spare_moves` and `spare_moves_since` (key moves nobody needed, this hour) |
| `conversation_members` | `conversation_id`, `user_id` pk, `role`, `joined_seq`, `first_epoch`, `delivered_seq`, `seen_seq`, `compare` false, `muted` false, `hidden_seq` (a cleared DM is listed again once `last_seq` passes it), `left_at`, `compare_since` (when Compare was last turned on, null while off), `parted_name` (the name each knew the other by when a friendship ended) |
| `conversation_keys` | `conversation_id`, `epoch`, `user_id` pk, `sender_id`, `sender_public_key`, `recipient_public_key`, `sealed` |
| `messages` | `id` pk, `conversation_id`, `seq`, `rev`, `sender_id`, `epoch`, `ciphertext`, `system` jsonb, `created_at`, `edited_at`, `deleted_at`; unique (`conversation_id`, `seq`); index (`conversation_id`, `rev`) |
| `message_reactions` | `id`, `message_id`, `user_id`, `epoch`, `ciphertext`, `created_at`; pk (`message_id`, `id`) |
| `media_objects` | `id`, `owner_id`, `conversation_id` (null for an avatar), `message_id` null until sent, `r2_key` unique, `size_bytes`, `created_at` |
| `calls`, `call_participants` | the call and its `outcome`, one running per conversation; `call_id`, `user_id` pk, `device_id`, `joined_at` (null for someone who declined), `last_seen_at`, `left_at` |
| `push_devices` | `token` pk, `user_id`, `device_id`, `platform`, `updated_at` |
| `social_rate_limits` | `user_id`, `action` pk, `window_start`, `hits` |
| `step_board_members` | `user_id` pk, `joined_day` (the Monday of the week before they joined), `created_at`, `is_global` (null: an app from before the list of everyone, so not on it). No row, no part in either list |
| `step_board_left` | `user_id` pk, `created_at`. Turned it off, so the app does not start it by itself again |
| `step_board_days` | `user_id`, `date_key` pk, `steps` 0 to 100,000. Belongs to the member's row, so leaving deletes it |

- `seq` and `rev` come from one statement that updates `conversations` and inserts the message, so parallel sends cannot collide. The Neon HTTP driver has no interactive transactions: use one CTE statement or `db.batch`.
- Sending the same id twice returns the first message. An id already used elsewhere is `409`, also when both arrive at the same moment.
- Every write to a conversation first locks its row, so the statements after it see the members, epoch and `seq` as they are (`apps/web/src/lib/social/sql.ts`, which also gives the order locks are taken in).
- Edits, deletes and reactions raise the message's `rev`. An edit is allowed for 24 hours. A delete clears the ciphertext and reactions and removes its files from R2. Edits, reactions and new titles are refused with `needs_rotation`, like messages, while the key has to move.
- An upload link outlives the delete of its file, so the `media_objects` row stays, still counted, until the link has expired. Files are attached to a message and let go by the cleanup under the same row lock, so a message never points at a file that is going.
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
| `GET /blocks`, `PUT /blocks/{userId}`, `DELETE /blocks/{userId}` | `{ blocked: SocialPerson[] }`, with only `id` and `name` filled in · block · unblock |
| `POST /reports` | |
| `GET /conversations`, `POST /conversations` | `ConversationPage`: `{ conversations, hasMore, next }` newest first; see Pages · create. A second DM with the same person returns the first. Members must be the caller's friends |
| `GET /conversations/{id}`, `PATCH`, `DELETE` | One · mute, compare, title (any member) · leave (a group; a DM only disappears for the caller until the next message) |
| `GET /conversations/{id}/keys`, `POST …/keys` | `KeyPage`: `{ keys, hasMore }`, the newest 500 epochs in ascending order; `?before={epoch}` gives the ones below · move the epoch (`EpochInput`). `not_friends` in a closed DM. Ten moves an hour that nobody needed, per conversation |
| `GET /conversations/{id}/pass` | `{ pass, expiresAt }`. In a DM with someone who is no longer a friend it names only the caller |
| `POST /conversations/{id}/members` | Admin adds friends, with the next epoch |
| `PUT`, `DELETE /conversations/{id}/members/{userId}` | Admin sets a role · removes, with the next epoch in the body |
| `GET /conversations/{id}/messages` | `MessagePage`: latest, `before`, or `sinceRev`. A page also ends at 1 MB, so ask on while `hasMore` whatever its length |
| `POST /conversations/{id}/messages` | `{ message }` |
| `PATCH`, `DELETE /messages/{id}` | Sender edits · sender deletes (an admin may delete in a group) |
| `PUT`, `DELETE /messages/{id}/reactions/{reactionId}` | Both, like edits and deletes, → `{ message }` |
| `POST /receipts` | Positions only move forward. Conversations the caller is not in are skipped |
| `POST /media` | → `{ id, uploadUrl }`, sent as `application/octet-stream`. Per-user and global quota behind an advisory lock, and at most 20 MB not yet sent (`429`) |
| `GET /media/{id}` | `{ url, expiresAt }` for a member of its conversation |
| `GET /compare?range=&dateKey=` | `Duel` with the caller and every friend whose DM has Compare on for both (the 100 most recent). `dateKey` only says which week the caller is in, and is kept within a day of the server's date, so nobody can walk back through a friend's past |
| `GET /conversations/{id}/compare` | The same for one conversation, with `record` in a DM |
| `GET /step-board?dateKey=` | `StepBoard`: `{ joined, thisWeek, lastWeek }`, each list `{ person, steps, rank }` for the caller and accepted friends who joined. Both lists are empty until the caller joins. With `&scope=global`, `GlobalStepBoard`: `{ isShown, thisWeek, lastWeek }`, the first 50 of everyone and the caller; empty unless the caller is on it |
| `POST /step-board`, `DELETE /step-board` | Join with `{ dateKey, auto?, global? }`, the caller's local day; `global` puts them on the list of everyone or takes them off · leave, which deletes every stored total and answers `{ joined }`. Joining answers `{ joined, isShown }`. The app joins by itself with `auto`, once the phone may count steps; `joined: false` then means the person turned it off |
| `PUT /step-board` | `{ days: { [dateKey]: steps } }`, 1 to 14 days → `{ joined }`. Without having joined nothing is stored |
| `POST /calls` | Starts and rings, or returns the one already running → `{ call }` |
| `POST /calls/{id}/join`, `/leave`, `/decline` | `{ deviceId }` → `{ call }`. The last one leaving ends it and writes the `call` system message |
| `POST /calls/{id}/here` | `{ deviceId }`, every minute while in a call. `200 { call }` when this device is the one in it, `409 call_moved` when another of the person's devices is, `409 call_ended` when the call is over or the person is not in it any more. It never adds, moves or announces anyone |
| `POST /live` | `{ deviceId }` → `LiveSession` |
| `GET /ice?ticket=` | The `iceUrl` of a `LiveSession`, no session needed → `{ iceServers }`. `403` unless its owner is in a call now, which they are from the answer to `POST /calls` or `/join` on |
| `PUT /push`, `DELETE /push` | Register `{ token, platform, deviceId }` or forget `{ deviceId }`. The ten newest devices are kept |
| `GET /gifs/page?url=` | A Tenor page or a `tenor.com` or `gph.is` short link → `{ url }` of the GIF's file, null when there is none. Asks only those two services, by id |
| `GET /gifs?q=` | Search proxy → `{ gifs: { id, previewUrl, url, width, height }[] }`, trending without `q`, `404` unless `GIPHY_API_KEY` is set. The device sends the GIF's address as the message; see GIFs |
| `GET /live-key` | Public. `{ publicKey }`, the value for the Worker's `LIVE_PUBLIC_KEYS` |
| `GET /api/cron/social-cleanup` | Bearer `CRON_SECRET`. Unsent media past an hour, expired links, step totals older than 35 days, calls left ringing, empty or silent. Works in batches of 500 until nothing is left or 40 seconds have passed. Vercel runs it once a day; have an outside timer call it hourly too. Every upload also clears up to 20 old files, so space comes back without it |

**DMs need a friendship.** Once two people are no longer friends, sending, editing, reacting, uploading, calling and moving the key in their DM are `403 not_friends`, and Compare is switched off on both sides, so being friends again shares nothing until each turns it on. In that DM the other person is only `id` and the name they had when it ended: `username` is `''`, `bio`, `avatarUrl` and `publicKey` are null, `keyVersion` is 0 and both positions are 0. Neither receives the other's receipts, profile changes or presence. A client keeps what it knows of a person from a shared group and does not overwrite it with this. Friends again, everything is back.

**Pages.** `GET /conversations` ends a page at 3 MB or 1,000 chats. While `hasMore`, ask again with `?before={next}`. A chat missing from one page is not gone: drop a local chat only after reading every page, or on a `404` for it. In the list, a `lastMessage` whose ciphertext is over 12,000 characters comes with `ciphertext: null` and `reactions: []` but no `deletedAt`; read it from `/messages` to show it. Leaving a chat needs only its id.

**Limits** (`429`, per person): lookups 30 a minute; profile changes 60 an hour; adding or removing members 60 an hour; roles 60 an hour; 20,000,000 characters of sealed messages and edits a day; joining, checking, leaving or declining calls 60 a minute; Compare 30 a minute, both routes together; reading, joining and leaving the step list 30 a minute, sending steps 60 an hour; `/live` 60 a minute; `/ice` 30 in 10 minutes; `/push` 60 an hour. The rest are in `sql.ts`.

**Compare** counts finished days only, the same days for everyone in the answer, the caller included. A day is finished once it is over in the time zone of every player (`user_preferences.time_zone`; without one, the last zone on earth), judged at the current time rounded down to 00:00, 06:00, 12:00 or 18:00 UTC. So a line never moves when someone checks in today, every player has the same number of points, and `endDateKey` is the last finished day. When none of a week's days is finished, `endDateKey` is the day before `startDateKey`, `points` is empty and everyone stands at 100. `points` and `percent` are whole numbers. Load goals (archived included) and check-ins for the range, each dated in its owner's own zone, pass them to `computeDuelLine`, and return only its result. The DM `record` covers up to eight finished weeks, and only weeks that began after both people had last turned Compare on (`compare_since`).

What can still be learned: which six-hour step a day ends on, so a rough band of the zone furthest behind; and a check-in added or changed later for a finished day, which moves that day's point.

**Steps this week.** The app sends its phone's own step counter's total for each local day (never walks, distance, Health Connect or anything typed in), at most about every 15 minutes, and only from people who take part. The app starts that by itself on a phone that may count steps, for a person with a profile; "Share my steps" turns it off, and the server remembers that.

- The server keeps the highest total it was sent for a day. Sending again, late or from a second phone neither lowers a day nor counts it twice; two phones are not added up.
- Weeks run from Monday to Sunday by the caller's date, which is kept within a day of the server's. Days count by each person's own calendar, so around midnight between Sunday and Monday friends in different zones can be in different weeks.
- Left out when they arrive: days before last week, and days that have begun nowhere on earth. Days before the person joined count, as far as the phone knows them. Last week lists only people with steps in it.
- Membership, friendship and blocks are part of the query, so leaving, unfriending, blocking or deleting an account takes effect at once.
- What can still be learned: a friend who looks often can see a total grow, so roughly when and how much someone walked. On a Monday the week's total is that day's.
- What the phone knows: Android's counter runs while the app is closed but has no dates. When the app opens again, steps from a time that spans several days are spread over their waking hours, 7 AM to 11 PM. A restart sets the counter to 0, so steps between the last reading and the restart are lost, never guessed. The very first reading only marks the start. A day the app has nothing for is not sent, and counts as nothing rather than as 0 steps walked.
- The app reports its own number. Someone who changes the app or shakes the phone can cheat.

**Google sign-in on an account someone else registered** (`takeover.ts`). Sign-up does not prove who owns an address. When Google first proves it, one transaction also clears what the earlier holder could read or be reached by: friends, their blocks, phones, link requests, identity, profile, their steps, and their place in every conversation. A group they leave gets an admin if it has none, asks for a new key and shows "left"; a group nobody else is in is deleted; files they sent stay with the message, others are cleaned up. A friend keeps the old DM to read, and a new friendship starts a new one. Then their sockets are closed and their passes taken back. Goals and check-ins stay. It happens once, when `google_id` is first set. The server cannot tell an impostor from an owner who registered with a password first, so that owner starts afresh in chats too.

**Push.** `FCM_SERVICE_ACCOUNT` (a service account JSON) turns on Firebase Cloud Messaging. Messages are data-only: `{ t: 'message' | 'call', conversationId, callId? }`, never a name or text. The phone fetches, decrypts and writes the notification itself. A `call` push also goes out when an unanswered call ends, and to the person's own phones when they answer: a phone that then finds no ringing call it could answer stops ringing. Muted chats get none; see Calls for who else a call leaves alone. Without it the app relies on the socket while open and a background check about every 15 minutes.

## Calls

Full mesh, up to six people. Between each pair, the larger user id is the polite peer (perfect negotiation). Capture is 1280×720 at 30 fps with a 2.5 Mbps ceiling for two people, 480p for three, 360p for more; the browser and phone lower it when the network or heat demands. A device that joins stops the person's other devices ringing. Ringing ends after 45 seconds; the server gives up on it after 60. A DM call ends when either person leaves. In a group it goes on until the last one leaves, and someone who declines gets `call` with `status: 'ended'` on their own devices only, then `conversation`, which brings back the call they can still join. One device per person: joining from another moves them, except within 5 seconds of the first one joining. Then both answered the same ring, the first keeps the call, and the second gets `409 call_moved` and releases its microphone.

**Who rings.** The `call` event goes to every member, so the chat can show the call and "Join". A client does not ring for it when the chat is muted, when the caller is blocked, or within 60 seconds of declining the same caller. A push goes only to phones that should ring: not to someone who muted the chat, who has a block with the caller either way (they can still share a group), or who declined the same caller in the 60 seconds before this call started.

`last_seen_at` is set by starting, joining and `/here`. Older clients repeat `/join` instead: from the device already in the call that does the same as `/here`, sends no event, wakes no phone and is never `call_full`. Someone silent for three minutes is dropped whenever the call is read, started, joined, checked with `/here` or cleaned up, so a call whose phones died ends by itself and the DM can ring again. Such a call lasted until someone was last heard. Calling a person in a DM while still in a call with them ends that call and rings again.

## Media budget

**GIFs** from the search, the keyboard or a pasted address are sent as a link, the whole text of an ordinary encrypted message, so the server stores nothing and cannot tell. A client draws a message that is only such a link as the GIF (`gifLink` in core) and loads it from the service itself, without a referrer. GIPHY forbids copies and proxies of its files. The price is that the service sees the reader's IP address. The services are GIPHY, Tenor and Klipy, and for `.gif` files Imgur, Reddit, Pinterest, Tumblr and Wikimedia; their player and video addresses are turned into the GIF. Only these hosts count, or a sender could learn who opened the chat and when. While sending, a Tenor page or a short link is exchanged for its file through `GET /gifs/page`, so our server learns that address but not who gets it, and stores nothing. A `.gif` on any other site, such as a Discord attachment, whose links expire, is fetched by the sender's device and sent as a file when the site allows it and it fits `MEDIA_LIMITS.gif`; else it stays a link to tap. A Klipy page does not name its file and stays a link. Clients from before show the link. A GIF that has no address, such as one from the gallery or from a keyboard that does not say, is sealed and uploaded like a photo.

Pictures are resized, stripped of metadata and compressed **before** encryption, on the device: `MEDIA_LIMITS` in core. Try WebP at quality 0.72 and step down (0.72, 0.6, 0.5, 0.4, then a smaller edge) until under `targetBytes`; refuse above `maxBytes`. A blurred preview of at most 24 px travels inside the message.

### Sign in on a computer

The computer generates an independent random 32-byte secret and a fresh X25519 pair in memory. POST /api/auth/device receives the SHA-256 of the raw secret, the public key (both unpadded base64url) and a display name. Only the ID and public key appear in `progressgraph:signin?v=1&i=ID&k=PUBLIC_KEY`. The phone uses camera input only, checks the GET response against the scanned key and requires a tap before PUT. DELETE refuses. The phone uses Bearer authentication exclusively.

The optional box uses the link packet format with HKDF info `pg-social/v1/signin` and JSON associated data `["pg-social/v1/signin",id,userId]`. The desktop checks the recovered identity against the account public key. POST /api/auth/device/{id}/token takes the base64url secret. After approval it consumes the request once and issues a session. Requests expire in two minutes. A photograph cannot redeem a session. Scan only your own computer, since a remote computer can show its own valid code.

### Approve messages after signing in

An authenticated POST to `/api/social/links` can include a plain-text device name of at most 60 characters. It is a hint only. GET lists the name and expiration with each pending request. An unlocked phone prompts on start, foreground and live link events. Compare all 30 digits before approving. Dismissal leaves the request in Profile. A data-only push with `t: "link"` wakes the account's phones at most once a minute, independent of chat mute settings. Older builds ignore it. The push carries no code or approval action. This flow transfers only the message identity and never issues a session.
