---
title: Web client
description: Serve and use the Cove web client.
---

The web client is a static React app. It needs to know where your API lives.

## Docker

Use the `ghcr.io/cove-suite/covechat-webclient` image and set `VITE_API_URL`. See [Docker and Compose](../../self-hosting/docker/).

## Static hosting

```bash
make front/install
VITE_API_URL=https://chat.example.com make front/build
```

Upload `client-web/dist/` to any static host. Configure it to fall back to `index.html` for unknown paths (single-page app routing). Remember `server.frontend_origin` must match the origin the site is served from.

## Browser requirements

Current versions of Chrome, Edge, Firefox and Safari. Calls, voice notes and screen sharing require HTTPS.

## Sign-in

Web sessions use an httpOnly cookie with CSRF protection, so no tokens are stored in local storage.

## Install it like an app

Open **Settings > Install app**. In Safari on iPhone and iPad, use **Share > Add to Home Screen**. Cove then has its own window and icon, and it opens without a connection. New messages still need one.

The site must be served over HTTPS. If the button is missing, your browser can't install web apps.

## Open room

When an admin has switched the open room on, it is the first row of the chat list and shows who is inside. Press **Join** to step in; nobody is rung and no notification is sent. Inside, it works like any call: microphone, camera and screen share. Open another chat and the call stays on in a small panel.

## Email alerts

If the server sends email, Cove can write to you when you miss messages. Under **Settings > Notifications > Email**, switch on **Email me when I miss messages**, add your address, confirm with your password or passkey and type the 6-digit code you get. Choose how long to wait (15 minutes, 1, 4 or 24 hours) and whether only direct messages and mentions count. Nobody else sees your address, admins included. The email only says how many messages are waiting in how many chats, never who wrote or what, and has a link to stop them.

## Sending several files

Drag files onto an open chat, pick several from the attach button, or paste them. For photos and videos there are two places to drop them: **Send as photos** shows them right in the chat, **Send as files** keeps the original size and quality.

Before anything goes out you see what you are sending. Remove a file, drag pictures into another order, add a caption, and leave **Send as one message** on to send them together, up to ten in a message. You can reply to, forward, pin and delete the message as a whole, or open one picture to save, forward or delete only that one. Sending as one message needs a server that supports it.
