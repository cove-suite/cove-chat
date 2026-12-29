# Cove Bot API

How to build a bot for a Cove server: accounts and tokens, installing bots in channels, receiving events (gateway or webhook), slash commands, buttons and the keyboard-replacing action menu, and what the server guarantees about encryption and privacy. The wire rules of the rest of the API (error envelope, paging, capabilities) are in [api-standard.md](api-standard.md); the field-by-field reference is the Swagger output (`backend/docs/`, tag `bots` for management and `bot-api` for what a bot calls). The design and its trade-offs are in [design/bot-api-plan.md](design/bot-api-plan.md).

Everything here is **additive** (`api_version` is unchanged) and advertised as the capability **`bots`**.

## 1. Concepts

| Term | Meaning |
|---|---|
| **Bot** | An account of kind `bot`. It has a username, an owner and a token, no password, and never signs in to the web client. Its messages carry a **BOT** badge. |
| **Token** | `<bot_id>.<secret>`. Shown **once** when the bot is created or the token is rotated; only a hash is stored. Sent as `Authorization: Bot <token>`. |
| **Install** | A channel admin adds a bot to a group channel and grants **scopes**. The bot becomes an ordinary member (never an admin). |
| **Scope** | `messages.send` (default), `messages.read`, `members.read`. What the bot may read or do in that channel. |
| **Gateway** | A WebSocket (`/gateway/bot`) that pushes events to a connected bot. |
| **Webhook** | An HTTPS endpoint the server POSTs events to when the bot has no open gateway connection. |
| **Interaction** | A user action addressed to a bot: a slash command, a button press, an action-menu key. The bot answers it with a one-time token. |

Access tiers (see the RBAC table in the backend rules): `Authorization: Bot` is its own tier. A bot token is accepted **only** on the routes listed in section 6; it is refused (401) everywhere else, and a person's session is refused on those routes.

## 2. Getting a bot

Who may create bots is an admin setting, **`bots.creation`**: `admins` (default, server admins and the owner), `users` (every signed-in account) or `disabled`. `bots.enabled` switches the whole API off, `bots.max_per_user` (default 5) caps the bots per account, `bots.max_sub_bots_per_bot` (default 5, 0 = off) caps the [sub-bots](#12-sub-bots) one bot may create, `bots.rate_limit_rps` (default 25) is the per-token request rate, and `bots.webhook_allow_private` (owner only, default off) lets webhooks target private addresses.

```http
POST /api/bots            (signed in)
{ "username": "pingbot", "description": "Replies to /ping", "public": false, "webhook_url": "" }

201 { "bot": { "id": "…", "username": "pingbot", … }, "token": "<id>.<secret>", "webhook_secret": "" }
```

- Names are 2-32 characters of `a-z 0-9 _ . -` (lower case only, so a bot cannot imitate a person) and must not be taken by any account.
- Lose the token? Rotate it: `POST /api/bots/{id}/token` returns a new one and the old one stops working at once, closing the bot's gateway connections. `PATCH /api/bots/{id}` with `disabled: true` does the same without a new token.
- The web client does all of this under **Settings > Bots**.

## 3. Authentication, errors, limits

- `Authorization: Bot <bot_id>.<secret>` on every bot request. Any malformed, unknown or wrong token is the same `401 unauthorized`. A disabled bot gets `403 forbidden`; a server with bots off gets `403 bots_disabled`.
- Errors use the standard envelope `{ "error", "code", "details" }`. Codes added for bots: `bots_disabled`, `bot_limit_reached` (409), `bot_install_required`, `bot_contact_required` (403), `command_invalid` (400), `command_not_allowed` (403), `webhook_url_invalid` (400), `interaction_expired` (404).
- A channel the bot has no access to is always **404**, never 403, so ids cannot be probed. A missing scope inside an installed channel is 403.

| Limit | Value |
|---|---|
| Requests per bot token | `bots.rate_limit_rps` per second, burst 2x (429 with `Retry-After`) |
| Messages per bot per channel | 5 per second |
| Message text | 4000 characters |
| Buttons on a message | 5 rows x 5, label 80 characters, `custom_id` 100 printable characters, URL 2048 (http/https only) |
| Action menu | 8 rows x 8, callback buttons only, placeholder 64 characters |
| Commands | 100 per scope, 25 options, 25 choices per option, names `a-z 0-9 _ -` up to 32 |
| Request body | 1 MB (commands 512 KB); rich message body 16 KB |
| Gateway connections | 3 per bot |
| Webhook queue | 200 deliveries per bot |
| Interactions | valid 15 minutes, two answers at most |

## 4. Installing a bot, scopes, DMs

`PUT /api/channels/{id}/bots/{bot_id}` with `{ "scopes": ["messages.send", "messages.read"] }` (channel admin). Public bots, the caller's own bots, or any bot for a server admin can be installed. `DELETE` uninstalls. Group channels only; a bot cannot be added through the member list or an invite link (`bot_install_required`).

| Scope | Lets the bot |
|---|---|
| `messages.send` | post, edit and delete **its own** messages; set the action menu; answer interactions |
| `messages.read` | receive every message of the channel and list its history. Without it the bot only receives messages that **mention** it (`@name`), **reply** to it, and everything in a **DM** with it, plus the interactions addressed to it |
| `members.read` | list and look up the members (id, username, `is_bot`, `chat_role`, `bot_role`) and receive `member_join` / `member_leave` |

A bot is always a plain member: it cannot kick, promote, ban or call any admin route.

**DMs and Explore.** Public bots are listed in **Explore > Bots** (`GET /api/bots/discover`, paged, searchable by name or description; private and disabled bots are never listed) with their description and `command_count`. Pressing **Message** calls `POST /api/bots/{id}/start`: the server opens (or finds) the DM, records the person as a **contact** and sends the bot a **`bot_start`** event, like Telegram's Start button. A person can also open a DM with a public bot (or one they own) like with any user. Starting, using one of its commands or buttons all make them a **contact**. A bot can write only to its contacts: `POST /api/bots/me/dm { "user_id" }` returns the DM channel, or `403 bot_contact_required` for someone who never used the bot. Blocking a bot (the normal block action) stops it from writing to that person. In a DM with a bot the person can **clear history** (`POST /api/channels/{id}/clear`: hides the messages for them only, the chat stays listed, DMs only, own side only, a bot token is refused) or **remove the conversation** (`DELETE /api/channels/{id}`, delete for me; Start in Explore brings the same DM back with the old messages still hidden). Bots cannot be befriended.

## 4a. Server bots: listing

Bots installed on a server (from the Marketplace or as an uploaded `.covebot`) are **listed** by default: every member can find them in search (the BOT tag and the verified badge show in results), open the profile and message them in a DM. A listed bot is still subject to the install rules in section 4 (listing never lets a channel admin add it). Disabled bots are never listed, and an unlisted bot answers `404` to members.

| Route | Who | Purpose |
|---|---|---|
| `GET /api/bots/{id}/profile` | any signed-in person | one bot: description, author, who added it, commands (with descriptions), `verified`, `can_add_to_chat`, `can_message` (`404` if not visible to the caller) |
| `GET /api/users/lookup?username=` | any signed-in person | resolve an `@username` to an account, even outside a shared chat. Blocked or hidden people and unlisted bots return `404` |
| `PUT /api/admin/bots/{id}/listed` `{ "listed": true\|false }` | server owner or admin | list or unlist a server bot (server bots only) |

The marketplace install body and the uploaded-bot approval accept an optional `listed` (default `true`). Admin bot list items carry `listed`. Bots installed before this feature stay unlisted until an admin lists them. Changes are audited as `bot.list` / `bot.unlist` and connected clients get a `bot_listed` WebSocket event (`{user_id, listed}`).

## 5. Events: gateway and webhook

### 5.1 Gateway

Connect a WebSocket to `/gateway/bot` with `Authorization: Bot <token>` (or, from a browser, the subprotocol `cove-bot.<token>`; tokens never go in the URL). Up to 3 connections per bot. The gateway is one-way: the bot acts through REST and the frames it sends are ignored. The server pings every 30 seconds.

Every frame is `{ "id", "type", "bot_id", "payload" }`. The first is `hello`:

```json
{ "type": "hello", "payload": { "session_id": "…", "heartbeat_ms": 30000, "bot": { "id": "…", "username": "pingbot", "is_bot": true }, "channels": ["<channel id>", …], "api_version": 2 } }
```

### 5.2 Webhook

Set `webhook_url` (HTTPS; plain `http://` only for loopback when the server runs with `server.dev`). The server generates a **signing secret** (`whsec_…`, shown once when it is created or rotated). While a bot has an open gateway connection events go there; otherwise they are POSTed to the webhook:

```
POST <webhook_url>
Content-Type: application/json
X-Cove-Event: message_create
X-Cove-Delivery: <uuid, the same on every retry>
X-Cove-Timestamp: <unix seconds>
X-Cove-Signature: sha256=<hex HMAC-SHA256(secret, timestamp + "." + body)>

{ "id": "<delivery uuid>", "type": "message_create", "bot_id": "…", "payload": { … } }
```

Verify the signature over the **raw body** with a constant-time compare and reject timestamps older than a few minutes. Any 2xx is success. 5xx, 408, 429 and network errors are retried after 1 s, 5 s, 30 s and 5 minutes (five attempts in total); other 4xx are not. The retry queue is in memory and bounded; events are lost if the server restarts, so a bot that must not miss anything should use the gateway and re-read history with `messages.read` after a reconnect. Redirects are not followed and the address is checked **at connect time**: private, loopback, link-local and carrier-grade-NAT targets are refused unless the owner enabled `bots.webhook_allow_private`.

### 5.3 Events

| `type` | Payload | Sent to |
|---|---|---|
| `message_create` / `message_update` | `{id, channel_id, author{id,username,is_bot,chat_role,bot_role?}, type, content, buttons?, reply_to_id?, group_id?, group_pos?, group_size?, sent_at, edited_at?, mentioned?}` | bots with `messages.read`, or when mentioned / replied to / in a DM |
| `message_delete` | `{channel_id, message_id}` | bots with `messages.read` |
| `interaction_create` | `{id, token, type, channel_id, message_id?, invocation_id?, user{id,username,is_bot,chat_role,bot_role?}, data, expires_at}` | the addressed bot only |
| `member_join` / `member_leave` | `{channel_id, user{id,username,is_bot,chat_role,bot_role?}}` | bots with `members.read` |
| `bot_install` / `bot_uninstall` | `{channel_id, scopes?}` | the bot that was added or removed |
| `bot_start` | `{channel_id, user{id,username,is_bot,chat_role,bot_role?}}` | the bot a person just started from Explore; `channel_id` is the DM, where the bot may write at once |

For a `location` message `content` is empty and the event carries `location: {lat, lng, acc?, name?, address?, live?}` instead. `live: true` means the person shares their position live; the bot only gets the first position, never the moving updates.

For a `contact` message `content` is empty and the event carries `contact: {user_id, username, domain, self, phone?, email?}`. `phone` and `email` are present only when `self` is true, that is when the person shared their own card and ticked them.

**Files sent together.** Each file is a message of its own, with its own event. Files that were sent as one message carry `group_id`, `group_pos` (0 to 9) and `group_size` (2 to 10, how many were sent). Order them by `group_pos`; the caption belongs to the lowest one. Do not wait for `group_size` of them: a part can fail, arrive later (within an hour) or be deleted, and a position can be `group_size` or higher when an earlier file failed. The history endpoint returns the same fields; a page is made longer than `limit` rather than cut a group, and parts that lie apart can appear on two pages, so merge by `id`. Bots cannot send groups.

A bot never receives its own messages. `content` is the plaintext for `text` and `bot` messages and empty for files, voice, video, stickers and invites (the `type` still tells you what it was). `mentioned` is true when the message mentions the receiving bot or replies to one of its messages. Events for one channel arrive in order. Unknown events must be ignored (a newer server may send more).

## 6. REST endpoints for bots

All under `Authorization: Bot`. `{id}` is a channel id.

| Route | Scope | Purpose |
|---|---|---|
| `GET /api/bots/me` | - | the bot's own profile |
| `GET` / `PUT /api/bots/me/commands`, `DELETE /api/bots/me/commands/{name}` | - | global slash commands (PUT replaces the whole set) |
| `GET /api/bots/me/channels` | - | channels and DMs the bot is in, with its scopes (paged) |
| `PUT /api/bots/me/channels/{id}/commands` | install | commands for one channel only |
| `POST /api/bots/me/channels/{id}/messages` | `messages.send` | send a message |
| `PATCH` / `DELETE /api/bots/me/channels/{id}/messages/{mid}` | `messages.send` | edit or delete one of its own messages (403 for anyone else's) |
| `GET /api/bots/me/channels/{id}/messages` | `messages.read` | history, newest first, plaintext (paged) |
| `GET /api/bots/me/channels/{id}/members` | `members.read` | members (paged) |
| `GET /api/bots/me/channels/{id}/members/{uid}` | `members.read` | one member with their current roles (404 for anyone else) |
| `PUT` / `DELETE /api/bots/me/channels/{id}/keyboard` | `messages.send` | show or remove the action menu |
| `POST /api/bots/me/dm` | contact | open a DM with a user who used the bot |
| `POST` / `GET /api/bots/me/sub-bots`, `GET` / `PATCH` / `DELETE /api/bots/me/sub-bots/{id}`, `POST /api/bots/me/sub-bots/{id}/token` | - | create, list, change, delete and re-token the bot's own [sub-bots](#12-sub-bots) |
| `POST /api/interactions/{id}/{token}/callback` | token | answer an interaction |

Management (a person's session; the bot's owner or a server admin): `POST/GET /api/bots`, `POST /api/bots/{id}/start` (any signed-in person, public bots), `GET/PATCH/DELETE /api/bots/{id}`, `POST /api/bots/{id}/token`, `GET /api/bots/discover` (public bots), `GET /api/channels/{id}/bots`, `PUT/DELETE /api/channels/{id}/bots/{bot_id}`. Used by the web client: `GET /api/channels/{id}/commands`, `GET /api/channels/{id}/keyboards`, `POST /api/channels/{id}/interactions`.

## 7. Messages and buttons

```http
POST /api/bots/me/channels/{id}/messages
{ "text": "Pick one", "reply_to_id": "", "format": "markdown", "buttons": [ [ { "label": "Yes", "custom_id": "yes", "style": "primary" },
                                                        { "label": "Docs", "url": "https://example.com" } ] ] }
```

- Without `buttons` the message is a normal `text` message. With buttons it is a message of type **`bot`**: an encrypted JSON body `{"v":1,"text":"…","buttons":[[…]]}`. Older clients show their "needs a newer version" placeholder for it. People cannot send the `bot` type.
- `format` is `markdown` (the default) or `plain`. Markdown text renders like a person's message: `**bold**`, `*italic*`, `++underline++`, `~~strikethrough~~`, `||hidden text||` (covered until the reader taps it, and left out of previews and notifications), `` `code` ``, fenced code blocks with a language (`` ```go ``, coloured by the client), inline maths `$x^2$`, display maths `$$\frac{1}{n}$$` and `> quotes`. Write `\$` for a literal dollar sign; prices like "$5 and $10" stay text. Formulas use a LaTeX subset (fractions, scripts, roots, Greek letters, sums and integrals with limits, matrices); a formula outside it is shown as its source. `plain` is shown exactly as sent, and is stored as a `bot` message with `"format":"plain"` even without buttons. The field exists on edits too, and on interaction callbacks (`message` and `update_message`). An unknown value is a `400`.
- A button can also **ask for something**: `request: "location"` with a `label` and nothing else (no `custom_id`, no `url`; the request values are an enum that will grow). Pressing it opens a consent dialog, "Share your location with <bot>?", with "Send my current location" and Cancel. Confirming sends a normal, visible `location` message into the chat, so everyone sees exactly what was shared; Cancel sends nothing. The bot then receives that message like any other (see the `location` object below). Request buttons work in messages and in the action menu.
- A button can also ask for a **contact**: `request: "contact"` (again with only a `label`). Pressing it opens a consent dialog, "Share your contact with <bot>?", where the person ticks which of their saved phone and email to include (both off by default). Confirming sends a normal, visible `contact` message with their own card; Cancel sends nothing. A person with no saved details can still share the account alone. This suits a bot that needs to reach someone, for example a lost-people board: the bot posts "Found someone? Press Share my contact" and the finder's card, with only what they chose, lands in the chat for the bot and the family to see.
- A button is a **callback** (`custom_id`; pressing it creates an interaction for the bot) or a **link** (`url`, http/https only, opens in a new tab with `noopener`). `style` is `primary`, `secondary` or `danger`. The bot can edit the message (new text and buttons, or none) when an interaction comes in.
- To send a place, use `location` instead of `text`: `{ "location": { "lat": 41.0082, "lng": 28.9784, "name": "Galata Tower", "address": "Istanbul" } }` (`name` and `address` are optional; latitude -90..90, longitude -180..180, name at most 200 and address at most 300 characters). Send exactly one of `text` and `location`; buttons and `format` are not allowed with a location. It is stored as a message of type `location` that clients draw as a map. Bots cannot send a live location. A `location` is refused in channels shared with another server (`federation_unsupported_type`).
- To send a contact card, use `contact` instead of `text`: `{ "contact": { "user_id": "..." } }`. The card is for the bot itself, for an active member of the channel or for a person who started the bot; any other account is refused with 403 `contact_not_allowed`, and an unknown or deleted one with 400 `contact_invalid`. A bot's card never carries phone or email. Send exactly one of `text`, `location` and `contact`; buttons and `format` are not allowed with a card. It is refused in channels shared with another server (`federation_unsupported_type`).
- Buttons and the action menu are drawn in a subtle translucent "glass" style that follows the active theme, in light and dark.

## 8. Slash commands

Register them (global, or per channel):

```http
PUT /api/bots/me/commands
{ "commands": [ { "name": "roll", "description": "Roll a die",
    "options": [ { "name": "sides", "description": "Number of sides", "type": "integer", "required": true,
                   "choices": [ { "name": "d6", "value": "6" }, { "name": "d20", "value": "20" } ] },
                 { "name": "note", "description": "Say something", "type": "string" } ] } ] }
```

Option types: `string`, `integer`, `number`, `boolean`, `user` (a user id; the web client resolves `@name`). Required options come first. Choices are fixed lists (dynamic autocomplete is not part of v1).

In the composer, typing `/` lists the commands of the bots installed in the channel; `/roll 20 note:"hello"` (positional or `name:value`) is parsed by the client and sent as an interaction. The server also posts a normal text message from the person (`/roll 20 note:hello`) so everyone in the chat sees what was used; bots do not receive that message as a `message_create` event (they get the interaction, so a command never runs twice), and your answer to the interaction automatically replies to it. A command option with `"sensitive": true` is shown as `•••` in that message; the bot still receives the real value. The server validates it against your definition (types, required options, choices, unknown options), so the bot only sees well-typed input:

```json
{ "type": "interaction_create", "payload": {
  "id": "…", "token": "…", "type": "command", "channel_id": "…",
  "user": { "id": "…", "username": "alice" },
  "data": { "name": "roll", "options": { "sides": 20, "note": "hello" } }, "expires_at": "…" } }
```

Button presses and action-menu keys arrive the same way with `type: "button"` (plus `message_id`) or `"keyboard"` and `data: { "custom_id": "…" }`.

### Command names in other languages

A command can carry a name and a description in `en`, `fa`, `ar`, `ru` and `tr`. Servers that support this list the capability `command_labels`.

```json
{ "name": "task", "description": "Add a task",
  "labels": { "fa": { "name": "کار", "description": "افزودن کار" },
              "ru": { "name": "задача" },
              "tr": { "description": "Görev ekle" } } }
```

- `name` and `description` inside a label are both optional, but one of them must be there.
- A label name is 1 to 32 letters, combining marks, digits, `_`, `-` or zero width non-joiners (ZWNJ). A ZWNJ is not first, last or doubled. Spaces, control, direction and invisible characters are not allowed. A label description is 1 to 100 characters.
- Names are compared after folding: lower case (a dotted capital `İ` becomes `i`), Arabic yeh `ي` and alef maksura `ى` as Persian `ی`, Arabic kaf `ك` as Persian `ک`, ZWNJ removed, NFC.
- In one `PUT`, a label name may not equal another command's name, or another command's label name in the same language.
- Your bot always receives the a-z `name` in `data.name`. Clients send that name in interactions; a label is not accepted there.
- Labels come back wherever commands are listed: your own command list, `GET /api/channels/{id}/commands` and the bot's profile.

A set that breaks a rule is refused with `command_invalid`. The shared test cases for folding and valid names are in [command-label-cases.json](command-label-cases.json). Labels are set through this API only: bot packages (`.covebot`) and marketplace definitions do not take them yet.

**Answer** with `POST /api/interactions/{id}/{token}/callback` (bot token **and** the interaction token):

| `type` | Effect |
|---|---|
| `message` | post a new message (`text`, `buttons`, `format`) |
| `update_message` | edit the message the button was on |
| `ack` | acknowledge silently; one follow-up `message` may come later |

The token lives 15 minutes and takes two answers; afterwards `404 interaction_expired`. If a bot is offline and has no webhook, the person who used the command is told so (`delivered: false` in the response of `POST /api/channels/{id}/interactions`).

### Owner and admin commands

A command can be limited to the people who run the bot or the chat. You write what the command does; the server says who the person is and refuses everyone else. Set `access` on a command when you register it (global or per channel):

```http
PUT /api/bots/me/commands
{ "commands": [ { "name": "stats", "description": "Usage numbers", "access": "bot_admins" },
                { "name": "mute",  "description": "Mute the bot here", "access": "chat_admins" },
                { "name": "help",  "description": "What I can do" } ] }
```

| `access` | Who may use it |
|---|---|
| `everyone` (default) | anyone in the chat |
| `chat_admins` | admins and the owner of that chat, and the bot's managers. In a direct chat with the bot: the bot's managers only |
| `bot_admins` | the bot's managers only: its owner and the server's admins and owner |

Any other value is refused with `command_invalid`. The server enforces it: others do not get the command from `GET /api/channels/{id}/commands` or see it on the bot's profile (a profile has no chat, so it shows restricted commands to the bot's managers only), and `POST /api/channels/{id}/interactions` answers `403 command_not_allowed` before anything is posted in the chat or sent to your bot.

**Who a person is.** Wherever your bot is told about a person (message `author`, interaction `user`, `member_join` / `member_leave`, `bot_start`, the members endpoints) they carry:

- `chat_role`: `owner`, `admin` or `member`, their role in that chat (`member` for both sides of a direct chat);
- `bot_role`: `owner` when they own your bot, `admin` when they may manage it as server staff, left out otherwise. It is about **your** bot, so another bot in the same chat may see something else. People of other servers never have one.

Both come from the server's own records when the event is made, never from the client. Identify people by `user.id` and these roles. **Never treat message text or a username as proof of identity**: anyone can type "I am the owner".

A message someone types is only text to a bot on the gateway or a webhook: `access` applies to slash commands used through the app. If your bot also reacts to typed `/stats` or `!stats`, check `author.bot_role` yourself. The same goes for buttons and action-menu keys: everyone in the chat can press them, so check `user.bot_role` or `user.chat_role` in the handler. Before a sensitive action that happens later, ask again with `GET /api/bots/me/channels/{id}/members/{uid}` (`members.read`).

## 9. The action menu (reply keyboard)

```http
PUT /api/bots/me/channels/{id}/keyboard
{ "rows": [ [ { "label": "Start", "custom_id": "start" }, { "label": "Stop", "custom_id": "stop", "style": "danger" } ] ],
  "placeholder": "Choose an option", "persistent": true, "one_time": false }
```

While it is active, the web composer **replaces its text input with the button grid** for every member of the channel. A header button switches back to typing; a `persistent` keyboard keeps a small toggle to bring the menu back, other keyboards stay closed until the bot sends a different one. `one_time` closes the menu after the first key press. `DELETE` removes it. Presses arrive as `keyboard` interactions. Live updates reach clients as the WebSocket event `keyboard_update` (`{channel_id, bot_id, keyboard | null}`); clients also read `GET /api/channels/{id}/keyboards`. Keyboards are per channel and shared by all members in v1.

## 10. Encryption and privacy

Cove's encryption is **server-trusted**: channel keys are generated, wrapped by the server key and handed to members by the server, and messages are encrypted by clients with them. Bots work like this:

- **A bot never receives a channel key.** It sends and receives **plaintext over TLS** and the server encrypts and decrypts with the channel key on its behalf, only for channels the bot is installed in (or a DM opened with it) and only what its scopes allow. Bot SDKs therefore need no cryptography.
- **What the owner of a bot can read.** Whoever runs the bot sees the plaintext of every message the install lets it see, and so does the server that hosts the bot if it uses webhooks. Install only bots you trust; the install dialog says so. Without `messages.read` a bot sees only what is addressed to it.
- **Whispers never include bots.** Whisper chats are end-to-end encrypted between two friends; the relay is not reachable from bot endpoints and bots cannot be befriended. The bot gateway never carries presence, keys or ciphertext.
- **Logs** hold bot ids, channel ids and event types only, never message text, tokens or webhook secrets. Audit entries (`bot.create`, `bot.delete`, `bot.sub_create`, `bot.sub_delete`, `bot.rotate_token`, `bot.disable`, `bot.enable`, `bot.install`, `bot.uninstall`, `bot.webhook_set`, `bot.list`, `bot.unlist`) never contain a secret.
- Deleting a bot removes its account, installs, commands and keyboard; its past messages stay in the history.

## 11. Compatibility

`bots` is a capability: clients hide bot UI without it and servers without it simply lack the routes. `member_bots` (channel), `is_bot` (users) and the sub-bot fields `member_bot_parents`, `parent_bot_id`, `parent_username`, `sub_bot_count` are optional additive fields; the `bot` message type and the `keyboard_update` event are ignorable by older clients per the additive-change rules. Android and desktop-native clients do not render buttons or the action menu yet (the desktop app gets the web UI).

Bots get no SOS API in v1: messages of type `sos` (SOS alerts and emergency contact requests) are never delivered to bots, by gateway, webhook or the message history endpoint, even in the help channel a bot is installed in.

## 12. Sub-bots

A bot can create bots of its own, called **sub-bots**, with its own token (`Authorization: Bot <token>`). This is for bots that run a fleet of helpers, for example one bot per team or per tenant.

| Route | Purpose |
|---|---|
| `POST /api/bots/me/sub-bots` | create one: `{ "username": "helperbot", "description": "…", "avatar_id": "…" }` (`name` is accepted instead of `username`; description and avatar are optional). Returns `201 { "bot": {…}, "token": "<id>.<secret>" }`. **The token is shown once.** |
| `GET /api/bots/me/sub-bots` | list the bot's own sub-bots (paged; `can_create` and `max_sub_bots_per_bot` say whether another may be made) |
| `GET` / `PATCH` / `DELETE /api/bots/me/sub-bots/{id}` | read, change (description, avatar) or delete one of its own sub-bots |
| `POST /api/bots/me/sub-bots/{id}/token` | regenerate a sub-bot's token; the old one stops working at once and the sub-bot's gateway connections close |

Another bot's sub-bot, or any bot that is not a sub-bot of the caller, answers **404** on these routes.

**Limit.** The admin setting **`bots.max_sub_bots_per_bot`** (0-50, default 5) caps the sub-bots of one bot. `0` turns sub-bot creation off. Creating beyond the limit, or with the setting at 0, answers **409** with the error code **`sub_bot_limit`**. Sub-bots count toward their parent's limit and **not** toward the owner's `bots.max_per_user`.

**One level only.** A sub-bot cannot create bots: it gets **403** with the code **`sub_bot_nesting`**.

**Policy.** Sub-bot creation needs the Bot API to be on (`bots.enabled`) and `bots.creation` not to be `disabled`. If creation is restricted to admins (`bots.creation = admins`), a bot whose owner is not an admin may still create sub-bots whenever `bots.max_sub_bots_per_bot` is above 0: raising that setting is the admin's opt-in.

**Ownership.** A sub-bot is owned by the person who owns its parent. It appears in that person's **Settings > Bots**, grouped under the parent, who can manage it there like any bot (token, disable, delete). Server admins see every sub-bot, with its parent, in the all-bots list. Bot objects carry `parent_bot_id` and `parent_username` (empty for an ordinary bot) and `sub_bot_count` (on a parent).

**Deleting.** Deleting a bot, by its owner, an admin, or by deleting the owner's account, deletes its sub-bots too (the web and Android confirmation says how many). A bot deleting one of its own sub-bots removes just that one.

**Tagging.** Wherever a bot shows the **BOT** badge (message header, member list, profile, @mention suggestions, Bots settings), a sub-bot shows the badge plus a small **via @parent** label; the profile also links to the parent bot's profile. The label comes from `parent_bot_id` and `parent_username` in the user payloads (`GET /api/users/{id}`, search, channel member lists) and from `member_bot_parents` (member id to parent username) on a channel.

**Audit.** `bot.sub_create` (actor: the parent bot) and `bot.sub_delete` (actor: the parent bot, the owner or an admin) are written to the audit log, no secret included; `bot.rotate_token` covers regeneration. The example bot (`examples/bot-go`) has a `/spawn <name>` command that creates a sub-bot and replies with its username only, keeping the token out of the chat.

## 13. Connecting an app

An external app can get its bot in one step, without anyone copying a token: it sends a Cove admin to an approval page, and its server collects the bot. Servers that support this list the capability `app_connect` in `GET /api/version`.

### 1. Send the admin to Cove

The app makes a `code_verifier` (43 to 128 characters of `A-Z a-z 0-9 - . _ ~`, from a secure random source) and a `state`, keeps both, and opens in the browser:

```
https://chat.example.com/connect/app
  ?name=Task%20board
  &username=taskbot
  &description=Posts%20task%20updates
  &redirect_uri=https%3A%2F%2Fboard.example.com%2Fcove%2Fcallback
  &webhook_url=https%3A%2F%2Fboard.example.com%2Fcove%2Fwebhook
  &scopes=messages.send%20members.read
  &state=Vn2k0sQm7c1pXy4tRb9aLw
  &code_challenge=E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM
  &code_challenge_method=S256
```

| Parameter | Rule |
|---|---|
| `name` | required, 1-64 characters, at least one visible; nothing invisible, blank or text-reordering (only U+200C/U+200D between characters and the emoji selectors U+FE0E/U+FE0F). Shown as what the app calls itself; the host of `redirect_uri` is shown as its real identity |
| `username` | required, the wanted bot username: `^[a-z0-9][a-z0-9_.-]{1,31}$` |
| `description` | optional, up to 400 characters, under the same character rule as `name` (line breaks allowed) |
| `redirect_uri` | required, `https`, no user info, query or fragment, up to 2048 characters (`http` only for loopback, and only on a development server) |
| `webhook_url` | optional, `https`, on the same origin (scheme, host and port) as `redirect_uri` |
| `scopes` | optional, space separated: `messages.send`, `messages.read`, `members.read`; default `messages.send` |
| `state` | required, `^[A-Za-z0-9_-]{16,128}$` |
| `code_challenge` | required, base64url of SHA-256(`code_verifier`), without padding |
| `code_challenge_method` | required, `S256` |

An unknown or repeated parameter, or a broken rule, shows an error on the page and never redirects. The server owner and admins may approve (not moderators); they may change the username, for example when it is taken. The browser then goes to one of:

```
https://board.example.com/cove/callback?code=<code>&state=<state>
https://board.example.com/cove/callback?error=access_denied&state=<state>
```

The other `error` value is `temporarily_unavailable`. **Check that `state` is the one you sent.**

### 2. Collect the bot

From the app's server, with no session or token, within 2 minutes:

```http
POST /api/apps/connect/token
{ "code": "…", "code_verifier": "…", "redirect_uri": "https://board.example.com/cove/callback" }

200
Cache-Control: no-store
{
  "bot": { "id": "…", "username": "taskbot" },
  "token": "<id>.<secret>",
  "webhook_secret": "whsec_…",
  "scopes": ["members.read", "messages.send"],
  "server": { "name": "chat.example.com", "url": "https://chat.example.com" },
  "reused": false
}
```

- A code works once. A wrong verifier or `redirect_uri` uses it up.
- Use `bot.username` from the answer: the admin may have changed it.
- `webhook_secret` is `""` without a webhook. `server.url` may be `""` (a server does not always know its own address): keep the address the admin typed.
- The token and the webhook secret are shown once.
- The bot is made or changed here, not at approval, and the approving admin must still be an admin.

| HTTP | `code` | When |
|---|---|---|
| 400 | `validation_failed` | the body is malformed or a field is missing |
| 400 | `connect_code_invalid` | the code is unknown, used or expired, or the verifier or `redirect_uri` is wrong (never says which) |
| 400 | `webhook_url_invalid` | the webhook is refused |
| 403 | `forbidden` | the approver lost the right, or an admin turned the app's bot off |
| 403 | `bots_disabled` | bots are off on the server |
| 409 | `conflict` | the username belongs to another account |
| 409 | `bot_limit_reached` | the approver's bot limit is reached |
| 429 | `rate_limited` | see `Retry-After` |

### Connecting again

Connecting the same, exact `redirect_uri` again gives the same bot (`"reused": true`) with a new token and webhook secret. The old ones stop at once and open gateway connections close. The description and webhook follow the new request (left out, they are cleared); the username stays. A bot is never matched by name, so one app cannot take over another's, and a bot an admin turned off stays off.

### Managing a connected bot

The token, the webhook and its signing secret of a connected bot can be changed by the server owner and admins only (`403 forbidden`), also when the person who approved it has lost that role; they can still turn it off or delete it. A new webhook must be on the same origin as the app's `redirect_uri` (`400 webhook_url_invalid`), for everyone.

### After connecting

The bot cannot create chats or add itself. The admin of a group chat adds it. A connected app's bot stays private (not in Explore, not open to messages from everyone), yet **any chat admin may add it to a chat they administer**, unlike other private bots, which only their owner or a server admin can add. For that, `GET /api/bots/discover?channel_id=<id>` includes the enabled connected apps for an admin of that group chat (not for members, direct or saved chats). The approved scopes are what the dialog pre-selects, and the grant is what the chat admin chooses. The bot then receives `bot_install { channel_id, scopes }`, and `GET /api/bots/me/channels` lists its chats. Those who manage the bot or may add it see `app: { name, host, scopes }` on it. The audit log records `app.connect` and `app.reconnect` with the bot name and the app's host, no secret.

### The page's own calls

`POST /api/admin/app-connect/check` and `.../approve` (signed in, admin or owner) take the page's parameters as a JSON object. A bad parameter is `400 validation_failed` with `details.field`.

```http
200 (check)   { "name", "username", "username_taken", "description", "host", "webhook_host",
                "scopes": [..], "reconnect": false, "bot": { "id", "username" }, "previous_scopes": [..] }   (the last two only when reconnecting)
200 (approve) { "redirect_to": "https://board.example.com/cove/callback?code=…&state=…" }
```

## 14. Linking to a chat

A server with the `chat_links` capability has an address for each chat, message and call:

| Address | Opens |
|---|---|
| `https://<cove>/c/<channel_id>` | the chat |
| `https://<cove>/c/<channel_id>/m/<message_id>` | the chat, at that message |
| `https://<cove>/c/<channel_id>/call` | the chat, with "Join call" or "Start call" ready to press |

Ids match `^[A-Za-z0-9_-]{1,128}$`; a bot already has them from its events. Nothing is added to these addresses (no query, no fragment, no trailing slash).

- A signed-out person signs in first and then lands on the link.
- A chat the person is not in and a chat that does not exist look the same.
- A message that was deleted or cannot be reached opens the chat with a short notice.
- A call link never turns on a microphone or rings anyone: the person presses the button.

Always hand out the `https` form. On a phone, or when nobody is signed in on a computer, the page offers to open the app through `cove://open?server=<origin>&path=<path>`; the desktop app opens it only for the server it is signed in to. Android does not open `https` links of self-hosted servers by itself.
