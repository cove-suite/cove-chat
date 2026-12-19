package tests

import (
	"net/http"
	"os"
	"strings"
	"testing"

	"cove/backend/internal/geoip"
)

func TestGeoIP_AdminSwitchesTheBuiltInDatabaseLive(t *testing.T) {
	t.Parallel()
	e := newAdminEnv(t, "open")
	mgr := geoip.NewManager(t.TempDir(), geoip.WithBaseURL("http://127.0.0.1:1"))
	t.Cleanup(func() { _ = mgr.Close() })
	e.handler.GeoManager = mgr
	_, admin, member := e.seedRoles(t)

	var cfg struct {
		Settings []struct {
			Key     string   `json:"key"`
			Value   any      `json:"value"`
			Options []string `json:"options"`
		} `json:"settings"`
	}
	readJSON(t, e.get(t, "/api/admin/config", admin, nil), &cfg)
	found := false
	for _, s := range cfg.Settings {
		if s.Key == "sessions.geoip" {
			found = true
			if s.Value != "country" || strings.Join(s.Options, ",") != "off,country,city" {
				t.Fatalf("sessions.geoip = %v %v", s.Value, s.Options)
			}
		}
	}
	if !found {
		t.Fatal("sessions.geoip is not in the admin settings")
	}

	wantStatus(t, e.patchConfig(t, member, map[string]any{"sessions.geoip": "off"}), http.StatusForbidden)
	wantStatus(t, e.patchConfig(t, admin, map[string]any{"sessions.geoip": "region"}), http.StatusBadRequest)
	wantStatus(t, e.patchConfig(t, admin, map[string]any{"sessions.geoip": true}), http.StatusBadRequest)

	// Without a downloaded file nothing can load, so the mode is what proves the change was applied live.
	wantStatus(t, e.patchConfig(t, admin, map[string]any{"sessions.geoip": "city"}), http.StatusOK)
	if mgr.Mode() != geoip.ModeCity {
		t.Fatalf("mode after the edit = %q", mgr.Mode())
	}
	wantStatus(t, e.patchConfig(t, admin, map[string]any{"sessions.geoip": "off"}), http.StatusOK)
	if mgr.Mode() != geoip.ModeOff {
		t.Fatalf("mode after switching off = %q", mgr.Mode())
	}
	raw, err := os.ReadFile(e.configPath)
	if err != nil || !strings.Contains(string(raw), "[sessions]") || !strings.Contains(string(raw), `geoip = "off"`) {
		t.Fatalf("config file = %q %v", raw, err)
	}
}
