//go:build linux

package main

import "testing"

func TestLauncherProperties(t *testing.T) {
	if p := launcherProperties(unreadState{count: 3}); p["count"].Value() != int64(3) || p["count-visible"].Value() != true {
		t.Errorf("count: %v", p)
	}
	if p := launcherProperties(unreadState{dot: true}); p["count-visible"].Value() != false {
		t.Errorf("dot: %v", p)
	}
}
