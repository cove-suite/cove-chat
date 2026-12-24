# Open room

One call that every person of the server can join at any time, without being invited. It is off by default.

## Settings

| Setting | Default | |
|---|---|---|
| `voice.server_room` | `false` | Switches the room on. Admins and the owner. |
| `voice.server_room_max` | `25` | How many people fit, 2 to 100. |

Both apply at once from Server admin. Switching it off ends the call. `GET /api/version` and the `hello` event list the
`server_room` capability while the room is on and the server can hold calls.

## For clients

The room is the call id `server-room`. It is not a channel: it has no messages, no invite and is in no channel list.
Join, leave, media, track state and keyframes are the ordinary `call_*` events with that `channel_id`, on both WebRTC
and the encrypted UDP path. Nothing rings and nothing is pushed.

Who is in it goes to every signed-in person as `voice_state` (not `voice_update`), when it changes, and after `hello`
when somebody is in it:

```json
{ "type": "voice_state", "payload": { "channel_id": "server-room",
  "users": [ { "user_id": "...", "username": "alice", "avatar_id": "" } ] } }
```

- A refused join is `call_error` `{ "channel_id", "error" }`: `call is full`, or `not a member of this channel` (the
  room is off, the account may not join, or the person was removed less than 5 minutes ago).
- Taken out by the server: `call_ended` `{ "channel_id": "server-room", "reason": "removed" }` or
  `"server_room_off"`. On the UDP path a second `call_ended` for the same call may follow; ignore it.

Bots and people of other servers cannot join.

## Removing someone

`POST /api/voice/server-room/remove` `{ "user_id" }` answers 204. Moderators and above, never against a higher server
role. The person cannot come back for 5 minutes, and the audit log records `voice.server_room.remove`.

Errors: 403 `voice.errors.higher_role` (or `admin.errors.forbidden`), 404 `voice.errors.server_room_off` or
`voice.errors.user_not_found`.
