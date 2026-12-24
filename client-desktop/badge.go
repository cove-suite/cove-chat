package main

import (
	"fmt"
	"sync"
)

// unreadState is what the app's icons show: a number of unread messages, or a plain dot when something waits that has
// no number (a Whisper message or invite). The zero value is a clean icon.
type unreadState struct {
	count int
	dot   bool
	// text is what screen readers say, in the app's language.
	text string
}

// normalUnread puts the values from the web UI in one shape per look, so equal looks compare equal.
func normalUnread(count int, dot bool) unreadState {
	switch {
	case count > 0:
		return unreadState{count: min(count, 100)} // everything past 99 reads "99+"
	case dot:
		return unreadState{dot: true}
	}
	return unreadState{}
}

func (s unreadState) empty() bool { return s == unreadState{} }

// label is the badge's text; empty for a dot and for a clean icon.
func (s unreadState) label() string {
	switch {
	case s.count > 99:
		return "99+"
	case s.count > 0:
		return fmt.Sprint(s.count)
	}
	return ""
}

// description is read out by screen readers in place of the picture.
func (s unreadState) description() string {
	switch {
	case s.text != "":
		return s.text
	case s.count > 99:
		return "More than 99 unread messages"
	case s.count == 1:
		return "1 unread message"
	case s.count > 1:
		return fmt.Sprintf("%d unread messages", s.count)
	case s.dot:
		return "New activity"
	}
	return ""
}

// unreadBadge holds what is currently shown. mu also serialises drawing on the icons (the taskbar theme watcher
// redraws the tray icon too).
type unreadBadge struct {
	mu    sync.Mutex
	state unreadState
	// show puts a state on the platform's icons; nil means the real one (tests replace it).
	show func(unreadState)
}

// set stores the state and shows it, only when it differs from what is shown.
func (b *unreadBadge) set(s unreadState) {
	b.mu.Lock()
	defer b.mu.Unlock()
	if s == b.state {
		return
	}
	b.state = s
	if b.show != nil {
		b.show(s)
		return
	}
	showUnread(s)
}

// current calls fn with the shown state while holding the drawing lock.
func (b *unreadBadge) current(fn func(unreadState)) {
	b.mu.Lock()
	defer b.mu.Unlock()
	fn(b.state)
}

// SetUnread shows the unread state on the app's icons (taskbar, dock, tray). count 0 and no dot clears it. A locked
// app shows nothing. text describes the badge in the app's language.
func (a *App) SetUnread(count int, dot bool, text string) {
	if a.locked() {
		a.clearUnread()
		return
	}
	s := normalUnread(count, dot)
	if !s.empty() {
		s.text = text
	}
	a.unread.set(s)
}

func (a *App) clearUnread() { a.unread.set(unreadState{}) }

// locked reports whether a passcode is set and has not been entered.
func (a *App) locked() bool {
	if _, enabled := loadLock(); !enabled {
		return false
	}
	a.vault.mu.Lock()
	defer a.vault.mu.Unlock()
	return a.vault.key == nil
}
