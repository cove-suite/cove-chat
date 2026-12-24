//go:build !windows && !linux && (!darwin || !cgo)

package main

func showUnread(unreadState) {}
