package tests

import (
	"context"
	"slices"
	"testing"
	"time"
)

// Clients replace the list from /api/version with the one in the hello event, so a feature missing from either would
// appear and vanish again.
func TestCapabilities_HelloEqualsVersion(t *testing.T) {
	t.Parallel()
	e := newWhisperFlagEnv(t)
	e.handler.VoiceMode = "raw_udp"
	e.hub.SetVoiceMode("raw_udp")
	e.hub.SetExtraCapabilities(e.handler.OptionalCapabilities)
	_, _, member := e.seedRoles(t)

	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	hello := helloCaps(t, readUntil(t, ctx, e.dial(t, ctx, member), "hello"))
	var v struct {
		Capabilities []string `json:"capabilities"`
	}
	readJSON(t, e.get(t, "/api/version", "", nil), &v)
	slices.Sort(hello)
	slices.Sort(v.Capabilities)
	if !slices.Equal(hello, v.Capabilities) {
		t.Fatalf("hello   %v\nversion %v", hello, v.Capabilities)
	}
}
