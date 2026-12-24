---
title: Admin panel
description: Owner, admin and moderator tools for managing a Cove server from the web client.
---

Owners, admins and moderators see a **Server admin** tab in Settings. The panel is optional: everything it does can also be done by editing `config.toml`.

## Who sees it

| Role | How you get it | Can do |
|---|---|---|
| **Owner** | First account on a fresh server, or `admin.owner_username` recovery | Everything below, plus manage admins, backups, reset, delete and transfer ownership |
| **Admin** | Granted by the owner | Everything a moderator can do, plus installing and managing every kind of bot, the bots settings, and making or removing moderators |
| **Moderator** | Granted by the owner or an admin | Overview, registration mode, invites, non-sensitive settings, audit log. Sees the bot lists read-only and can switch off a misbehaving uploaded bot |
| Everyone else | | Nothing. Every `/api/admin/*` route returns 403 |

Roles are checked on the server on every request. Changing a role takes effect immediately. The owner manages roles in **Server admin > Team**, which lists the staff with their role. Admins can make or remove moderators, but not admins or the owner.

| Action | Member | Moderator | Admin | Owner |
|---|---|---|---|---|
| Use the admin panel | no | yes | yes | yes |
| Registration, invites, non-sensitive settings, audit log | no | yes | yes | yes |
| See bots (read-only) and switch off an uploaded bot | no | yes | yes | yes |
| Install, update, configure, remove and create bots, bots settings | no | no | yes | yes |
| Make or remove moderators | no | no | yes | yes |
| Make or remove admins, transfer ownership | no | no | no | yes |
| Backup, restore, reset, delete, updates and restart, owner-only settings, server notices | no | no | no | yes |

## After an upgrade

On the first start after upgrading to the version that introduced moderators, every existing admin becomes a moderator. This happens exactly once; promotions made later are never undone. The owner then promotes the people who should install bots back to admin in **Server admin > Team**. The audit log records the change as a system event, `roles.migrated`. When ownership is transferred, the old owner becomes an admin.

## What it can do

- **Registration:** switch between open, invite-only and closed, and create invitation codes.
- **Settings:** edit a whitelist of `config.toml` keys. Comments in the file are preserved and a `.bak` of the previous file is kept. Secrets are never shown. Network and session-security keys are owner-only.
- **Audit log:** recent admin actions.
- **Server update:** see when a new release is out and, as the owner, install it with one click, or upload a release file on a server without internet. Admins and moderators are also told when a release appears. See [Server updates](/docs/administration/updates/).
- **Owner tools:** download an encrypted backup, reset data (keeps the owner account), delete the server, add or remove admins and moderators. Each asks for the owner's password again; reset and delete also require typing a confirmation.

## Open room

One call that everyone on this server can join. Under **Settings**, in the calls group, switch on **Open room** and choose **People in the room** (25 unless you change it). Switching it off ends the call. Moderators and above can right-click a person in the room and choose **Remove from the room**; the person cannot come back for 5 minutes. Someone with a higher role cannot be removed.

## Plugins

**Plugins** is one page for everything that extends the server: plugins, uploaded bots, marketplace bots and server sticker packs. A plugin is a single `.coveplugin` file that can bring a bot, themes, sticker packs and custom emoji.

- **Add a plugin**: choose the file, check what it brings and asks for, then add it. A plugin with a bot that runs code asks for your password. Nothing is added if any part of it fails.
- **Update**: choose the newer file with **Check for an update** in the plugin's menu. New permissions are shown before you accept them.
- **Switch off or remove**: switching off keeps it for later. Removing takes out everything it added; stickers already sent stay in the chats.

What a plugin added can only be changed through the plugin. Its themes appear in everyone's **Appearance** settings and are never switched on for them. Moderators see the list and can switch things off.

## Email alerts

Admins and the owner can let the server email people about messages they missed. It is off by default. Under **Settings** in the admin panel, fill in the mail server, send a test email, then switch on **Email alerts** and save. Saving works only after a test of the same settings, and both ask for your password. The mail password is stored encrypted and never shown again. A mail server in your own network also needs **Allow a mail server in your own network**, which only the owner can switch on.

## Recovering a lost owner login

Set `admin.owner_username = "name"` in `config.toml` and restart. See [Backups and restore](../../self-hosting/backups-restore/).
