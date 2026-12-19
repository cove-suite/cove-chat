---
title: SOS and emergency contacts
description: Ask the people you chose for help with your live location and a note, how they accept, what they see, and what SOS does not do.
---

SOS sends an alert with your live location and a short note to the people you chose as emergency contacts. It reaches them even when they muted your chat. **SOS never calls emergency services.** It asks your own people for help, and it shows the emergency number for your area so you can call it yourself.

## Adding emergency contacts

Go to **Settings**, **Safety**. You can choose up to 5 people from the same server.

1. Choose **Add emergency contact** and pick a person.
2. They get a request in your direct chat: "Ali asked you to be an emergency contact". Until they accept, they show as **Waiting** in your list.
3. When they choose **Accept**, they show as **Accepted**. Only accepted contacts get your SOS alerts that ring through mute. Someone who has not accepted gets nothing.

Either of you can stop at any time. Remove a person from your list, or the person can choose **Stop being their contact**. Blocking someone also ends it. A person can say no to a request with **Decline**.

In the same place, set **Emergency number** to the number for where you live, for example 112 or 911. It is shown on the SOS screen, and on Android it has a **Call** button. You can also turn on **Share my phone number with emergency contacts**. It is off by default. When it is on, your saved phone number is added to your SOS, only for your accepted contacts, so they can call you.

## Sending an SOS

1. Open **Safety** and choose **Send SOS**, or choose **SOS** in the profile menu. You can write a short note (up to 200 characters), such as where you are going or what is wrong.
2. **Hold the button for 2 seconds.** Holding keeps it from going off in a pocket.
3. A **5 second countdown** follows. Choose **Cancel** to stop. Nothing has been sent yet.
4. When the countdown ends, the SOS goes to every accepted contact, each in your direct chat with them, and to the help channel if your admin set one.

You can have one SOS at a time. If you try to send another, you see the one that is running.

## While it is on

A red bar stays at the top of the app: **SOS active, sharing your location**. Use the bar to end it:

- **I'm safe** ends it and tells everyone you are safe. Their card turns calm: "Sara is safe now".
- **Sent by mistake** ends it and tells everyone it was a mistake, so nobody worries.
- **Add 1 hour** keeps it going. An SOS ends by itself after 1 hour, and you can add an hour at a time up to 8 hours in all.

Keep the app open and the phone's location on while it runs.

## What the receiver sees

Your contacts get a full-width card in their chat with you, with a red edge, a warning icon and the words "needs help". It shows your note, a live map with the time and accuracy of the last position, and these buttons:

- **On my way** tells you and the others that this person is coming. Their name appears on the card.
- **Message** opens the chat with you.
- **Open in maps** opens your position in their maps app.
- **Call**, only when you chose to share your phone number. It opens the dialer and never calls by itself.

When you end it, the card says you are safe, or that it was sent by mistake. The card stays in the chat as a record.

## Ringing through mute

An alert to an accepted contact bypasses mute and sounds as urgent. That is why they have to accept first. On Android, the alert has its own notification channel, **SOS alerts**, that the person can tune.

On **Android 14 and newer**, an alert can also fill the screen when the phone is locked, like an alarm. Android asks the person to allow it once: open **Settings**, **Safety**, **Full-screen alerts** and allow **Full-screen notifications** for Cove. Without it the alert still rings through, as a normal heads-up notification.

The alert itself never carries text. It only says that someone needs help, so nothing private shows on a lock screen.

## Quick ways to start on Android

The Android app has two shortcuts for when you cannot look for the menu:

- **Quick settings tile.** Pull down the quick settings, edit the tiles and add **SOS**.
- **Home screen shortcut.** Press and hold the Cove icon and drag **SOS** to your home screen.

Both open the SOS screen. You still hold for 2 seconds and see the 5 second countdown, so a stray tap does not send anything.

## Help channel for admins

An admin can set a **help channel**, for example the safety team of a campus or company. Every SOS is also posted there, so the team sees it. Members of that channel can answer **On my way** as well. Set it in the admin panel under **Safety** or with `help_channel_id` in the [configuration reference](/docs/configuration/reference/#safety). An admin can also turn SOS off for the whole server with `sos_enabled`. Then **Safety** is hidden in the apps. Nothing already saved is deleted.

## Good to know

- Your position and note are shown only to your accepted contacts and the help channel. They are not written to logs.
- SOS is for people on the same server. Chats shared with another Cove server cannot carry it.
- Bots do not get an SOS API and never receive SOS messages.
- SOS needs a server that supports it. On an older server the **Safety** page does not appear.
