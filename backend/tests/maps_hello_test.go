package tests

import (
	"context"
	"encoding/json"
	"net/http"
	"testing"
	"time"

	"cove/backend/internal/apistd"
	"cove/backend/internal/models"
)

func helloInfo(t *testing.T, m models.WSMessage) apistd.ServerInfo {
	t.Helper()
	var p apistd.ServerInfo
	if err := json.Unmarshal(m.Payload, &p); err != nil {
		t.Fatal(err)
	}
	return p
}

// The hello event carries the maps credit line and offline-area settings, and a changed setting is pushed to open apps.
func TestMapsHello_CreditLineInHelloAndPushedOnChange(t *testing.T) {
	t.Parallel()
	e := newWhisperFlagEnv(t)
	_, admin, member := e.seedRoles(t)
	e.hub.SetExtraInfo(e.handler.FillMapsInfo)

	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	c := e.dial(t, ctx, member)
	first := helloInfo(t, readUntil(t, ctx, c, "hello"))
	if first.MapsAttribution == "" {
		t.Fatalf("hello has no maps credit line: %+v", first)
	}

	resp := e.patchConfig(t, admin, map[string]any{"maps.attribution": "Map data by Someone Else", "maps.cache_days": 3})
	wantStatus(t, resp, http.StatusOK)
	resp.Body.Close()
	got := helloInfo(t, readUntil(t, ctx, c, "hello"))
	if got.MapsAttribution != "Map data by Someone Else" || got.MapsCacheDays != 3 {
		t.Fatalf("pushed hello = %+v", got)
	}

	// /api/version agrees with the hello.
	var v struct {
		MapsAttribution string `json:"maps_attribution"`
	}
	readJSON(t, e.get(t, "/api/version", "", nil), &v)
	if v.MapsAttribution != got.MapsAttribution {
		t.Errorf("version credit %q != hello credit %q", v.MapsAttribution, got.MapsAttribution)
	}

	// Maps off: no credit line in the hello.
	resp = e.patchConfig(t, admin, map[string]any{"maps.enabled": false})
	wantStatus(t, resp, http.StatusOK)
	resp.Body.Close()
	off := helloInfo(t, readUntil(t, ctx, c, "hello"))
	if off.MapsAttribution != "" {
		t.Errorf("hello still has a credit line with maps off: %+v", off)
	}
}
