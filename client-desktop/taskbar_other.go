//go:build !windows

package main

// systemUsesLightTheme: only Windows has a themed taskbar icon; elsewhere the OS draws the icon itself.
func systemUsesLightTheme() bool { return false }

// startTaskbarTheme is a no-op outside Windows.
func (a *App) startTaskbarTheme() {}

// refreshUnread: only the Windows taskbar forgets its overlay while the window is hidden.
func (a *App) refreshUnread() {}
