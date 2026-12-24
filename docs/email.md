# Email alerts

The server can email a person who is away that they have unread messages. It is off by default.

## Setting it up

Server admins and the owner set the mail server in Server admin (or `GET`/`PUT /api/admin/email`,
`POST /api/admin/email/test`). Send a test first: email can only be switched on with exactly the settings that were
tested. Saving and testing ask for your own password.

- `security` is `starttls`, `tls`, or `none` for a mail server on this machine only. With `starttls` a server that
  does not offer it is never used in the clear.
- The mail password is write-only and sealed with the server's master key. A new host, port or user name needs it again.
- A mail server in your own network or on this machine needs `email.allow_private` (owner). Link-local addresses
  stay closed.
- Email on or off is the capability `email_alerts`.

## What a person does

In their account they add an address (`POST /api/me/email`), type the 6-digit code sent to it
(`POST /api/me/email/confirm`), and pick how long to wait (15 minutes, 1, 4 or 24 hours) and whether only direct
messages and mentions count. The address is private: nobody else, admins included, can see or search it, it is not
exported or logged, and it is sealed in the database.

## When an email goes out

All of these hold: alerts are on, the person is not connected on any device, the oldest unread message that counts is
older than their wait, and no alert went out since they last opened Cove.

Counting: direct messages, mentions and replies to the person; with "only direct" off, also groups that are not
muted. Not counting: muted chats (a mention by name in a muted group still does), blocked people, bots, deleted
messages, whisper chats, and anything while the person is in Do not disturb.

Files sent together (see "Files sent together" in `api-standard.md`) count as one message.

The email says how many messages are waiting in how many chats, links to `server_url`, and has a stop link. It never
holds a name, a chat title or message text. It is plain text and simple HTML with nothing loaded from elsewhere, in
English, Persian, Arabic, Russian or Turkish.

## Limits and failures

- Codes: 3 an hour per account, 10 a day per address. All mail: 1000 an hour per server.
- An address the mail server refuses for good switches the alerts off (`problem: "refused"`). That is a `5.1.x`
  answer to `RCPT TO`, or a 550, 551 or 553 without such a code that does not speak of relaying or policy.
- When the mail server refuses us as a whole (connection, sign-in, sender, relaying, policy), the pass stops there.
- Other failures are retried after 5 minutes, 15 minutes, 1 hour and then every 4 hours, for a day.
- With nothing due for someone, the server does not read their messages again until something can be: reading,
  muting, joining and changed choices are seen at once, unblocking or an edit that adds a mention within one wait.
- In a cluster one server sends. A mail is marked before it is sent, so a restart does not send it twice.

## The stop link

`/api/email/stop?t=...` shows a page with one button; opening it changes nothing. Pressing the button, or a mail
provider's one-click unsubscribe (RFC 8058), switches the alerts off. `server_url` must reach the server's `/api`.
