---
title: Connect an app
description: Let an app that runs on its own server get a bot on your Cove server in one step, without copying tokens.
---

Some apps run on their own server and talk to your chats through a bot. Instead of creating a bot and copying its token, you can connect such an app in one step. Only the server **owner and admins** can do this.

## Start

Start in the app and choose to connect Cove, or, if the app is in the marketplace:

1. Open **Settings > Server admin > Marketplace** and open the app's entry. It says **Runs on its own server**.
2. Type the address of your copy of the app, for example `boards.example.com`, and press **Continue**.
3. The app opens. Confirm there, and it brings you back to Cove.

## Approve

The approval page shows what the app calls itself, **the address it runs on**, what it will be able to do, and the name its bot will get. The name can be changed. Trust the address, not the name: continue only if you know it. Press **Connect**, or **Cancel** to send the app away with nothing.

Connecting does not put the bot in any chat. A chat admin adds it to the chats where it should work, in the chat's settings under **Bots**. The permissions the app asked for are already ticked, and the chat admin can change them.

The bot is private: people cannot find it in Explore. Any chat admin can still add it to a chat they administer.

## Later

- The bot's settings and profile show **Connected app** with the app's address.
- Connecting the same app again keeps the same bot and chats. The old connection stops working.
- To cut an app off, switch its bot off or delete it in **Bots**.
- Connections are written to the [audit log](/docs/administration/audit-and-retention/).

Developers: see [connecting an app](https://github.com/cove-suite/cove-chat/blob/main/docs/bots-api.md#13-connecting-an-app) in the Bot API reference.
