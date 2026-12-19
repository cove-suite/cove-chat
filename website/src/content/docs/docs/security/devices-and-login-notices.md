---
title: Devices and login notices
description: See where your account is signed in, end sessions you do not recognise, and how the place shown next to each device is worked out without any address leaving your server.
---

Every Cove account shows the devices that are signed in, and sends a **new login** message from the Cove account when a device signs in for the first time. Both show a rough place next to the IP address, for example "Tehran, Iran".

## For people

Open **Settings → Privacy → Devices**. The list shows this device, then every other signed-in device with its app, IP address, place and when it was last active. Choose the **X** next to a device to sign it out, or **Terminate all other sessions** to keep only this one. If you do not recognise a device, end it and change your password.

When the server uses its built-in location database, a line under the list reads **IP location by DB-IP**.

## How the place is found

The place comes from a database that lives **on the server itself**. Looking up an address never contacts another service, so no user IP leaves your server.

Cove uses the free [DB-IP](https://db-ip.com) Lite databases (CC BY 4.0, which is why the credit line is shown). The server downloads the file into its data folder in the background the first time it starts, checks that it is a valid database, and then refreshes it once a month. If a download fails, the old file stays in use and one line is written to the log. Starting the server never waits for the download, so locations simply show as unknown until the first file has arrived.

| Setting | What it shows | Download | On disk |
|---|---|---|---|
| `off` | No place, only the IP address | none | none |
| `country` (default) | Country | about 4 MB | about 8 MB |
| `city` | City and country | about 60 MB | about 130 MB |

IP geolocation is approximate. Mobile networks, VPNs and shared connections often resolve to a different city than the one the person is in, which is why only a country is shown by default.

## For server admins

Choose the database in **Admin → Settings → IP location**, or in `config.toml`:

```toml
[sessions]
geoip = "country"   # off | country | city
```

The admin panel applies a change at once; no restart is needed. Switching to `city` starts the larger download in the background.

To use your own MaxMind GeoLite2 or GeoIP2 database instead, set `geoip_db_path` to the `.mmdb` file. It wins over the built-in database, and `geoip` is then ignored; no credit line is shown. Behind Cloudflare, the country header of the edge is used when the database knows nothing about an address and proxy headers are trusted.

See the [config.toml reference](/docs/configuration/reference/#sessions) for every key. Login notices can be switched off with `sessions.login_notifications = false`.
