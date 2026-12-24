//go:build linux

package main

import (
	"bytes"
	"image/png"
	"log"

	"github.com/godbus/dbus/v5"

	"cove/desktop/internal/tray"
)

// launcherEntry is how docks and panels (Ubuntu Dock, Plasma, Plank) learn an app's unread count. The id is the
// desktop file Cove is installed under.
const launcherEntry = "application://cove.desktop"

// linuxTrayIcon is the tray PNG, with the badge when there is one.
func linuxTrayIcon(s unreadState) []byte {
	if s.empty() {
		return trayIconPNG
	}
	base, err := png.Decode(bytes.NewReader(trayIconPNG))
	if err == nil {
		var data []byte
		if data, err = encodePNG(badgedIcon(scaleDown(base, 64), s)); err == nil {
			return data
		}
	}
	log.Printf("badge: tray icon: %v", err)
	return trayIconPNG
}

// showUnread updates the tray icon and tells the dock. Without a dock that listens, the signal goes nowhere.
func showUnread(s unreadState) {
	tray.SetIcon(linuxTrayIcon(s))
	conn, err := dbus.SessionBus()
	if err != nil {
		return
	}
	_ = conn.Emit("/com/canonical/unity/launcherentry/cove", "com.canonical.Unity.LauncherEntry.Update",
		launcherEntry, launcherProperties(s))
}

// launcherProperties: a launcher shows numbers only, so a dot is left to the tray icon.
func launcherProperties(s unreadState) map[string]dbus.Variant {
	return map[string]dbus.Variant{
		"count":         dbus.MakeVariant(int64(s.count)),
		"count-visible": dbus.MakeVariant(s.count > 0),
	}
}
