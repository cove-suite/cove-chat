---
title: Sharing a location
description: Send a place, your current location or a live location in a chat, how permissions work on each device, and what stays private.
---

You can send a location in any chat on your server. There are three ways to do it, and they all start from the **+** menu next to the message box: choose **Location**.

## Sending a place

1. Search for a place or an address, or drag the map until the pin sits where you want.
2. Choose **Send the pinned place**.

Cove names the pinned place for you when it can (for example a street or a landmark). The people in the chat see a small map with the name, and the address when there is one.

## Sending your current location

Choose **Send my current location**. Your device is asked for its position once, and the message shows that spot with an accuracy such as "Accurate to about 20 m". Later movement is not shared.

## Sharing a live location

A live location keeps updating while you move. Choose **Share my live location**, then how long it should last:

- 15 minutes
- 1 hour
- 8 hours

The message in the chat shows the time left and when it was last updated. To end it early, tap **Stop sharing** on your own message. It also ends by itself when the time is up. After it ends, the message stays in the chat as a greyed-out map with "Live location ended" and the time it was last seen.

What to know about live locations:

- On **Android**, a notification stays on your phone while you share, with a **Stop** button. Sharing continues when Cove is in the background.
- On the **web** and **desktop**, Cove can only send your position while it is open. Keep the tab or the app open, or the others will see your location stop moving. The message reminds you of this.
- A location message cannot be edited. Send a new one or delete it.
- In a scheduled message, you can send a place or your current location, but not a live location.

## Open in maps

Under every location, **Open in maps** hands the place to a map app. On the web and desktop you choose OpenStreetMap, Google Maps or Apple Maps, or copy the coordinates. On Android, the system shows the map apps installed on your phone.

If your server has maps turned off, the message shows the coordinates and **Open in maps**, without a map picture.

## Allowing location access

Cove asks for your position only when you tap **Send my current location**, share a live location or use the locate button in the picker. It never asks when the app starts.

- **Browser.** The first time, the browser shows its own question. If you said no, click the icon at the left of the address bar, open the site settings and set Location to Allow, then try again.
- **Android.** The first time, Android asks for permission to use your location. If you said no, Cove shows a message with an **Open settings** button. In the settings, open Permissions, then Location, and allow it.
- If your device's location switch is off, turn it on in the system settings first.

## Desktop notes

| Platform | What to expect |
| --- | --- |
| Windows | Location uses the system location service. In Windows Settings, under Privacy, make sure Location is on and desktop apps may use it. |
| macOS | macOS asks once for permission to use your location. You can change it later in System Settings, under Privacy and Security, then Location Services. |
| Linux | Sending your current location and live location are not available in the desktop app. Cove says "This device cannot share a location". You can still pick and send a place on the map, and the web client in your browser works as usual. |

## Map previews and offline maps

The small map in a message shows the place with some of its surroundings, so you see where it is, not only the street. Cove also loads the tiles just outside the picture and the same view one and two zoom steps out, so zooming out a little in the picker or the full map shows the map at once, with no empty squares. While a tile is still loading, a blurrier version of it from a lower zoom stands in.

Cove keeps the map pictures it has loaded on your device (up to 50 MB by default) and refreshes them after the time your server sets (`[maps] cache_days`), so maps you have seen open faster and still show for a while without a connection. Sign out, or choose **Clear** under **Settings > Data & Storage > Maps**, to remove them. The same page lets you choose the limit (50, 100 or 250 MB).

**Keep maps for offline** (off by default, in the same place) also keeps the map around the places and SOS shared with you, up to about 2 km around each, so they still show without a connection. It works only when your server allows it: an admin has to turn on `[maps] area_cache`, which is meant for servers with their own tile host, because the public OpenStreetMap tile server does not allow downloading maps in bulk. Cove refuses to turn it on while the tile address is the OpenStreetMap server. See [`[maps]`](../../configuration/reference/#maps) for `area_cache`, `area_radius_km` and `area_max_zoom`.

## Privacy

- **Only the people in the chat see a location.** It is stored like the other messages of that chat.
- **Maps go through your server.** Map pictures and place search are fetched by your server, not by your device. The map provider (OpenStreetMap by default) sees requests from your server and never learns who is looking or at what. Your server does not log coordinates or searches.
- **Live location stays on your server.** It is not sent to other servers, and location messages cannot be sent in channels shared with another server.
- **Nothing is sent without your tap.** A bot can show a button that asks for your location. Pressing it opens a question, "Share your location with this bot?", and nothing is sent until you confirm. What you send is posted in the chat, so you can always see what was shared.

Server admins can turn maps off or use their own map source. See [`[maps]`](../../configuration/reference/#maps) in the configuration reference, and [Map tiles and place search](../../security/link-previews/#map-tiles-and-place-search).
