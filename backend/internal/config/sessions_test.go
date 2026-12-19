package config

import "testing"

func TestValidateSessionsGeoIP(t *testing.T) {
	for _, ok := range []string{"off", "country", "city"} {
		if err := ValidateSessions(SessionsConfig{GeoIP: ok}); err != nil {
			t.Errorf("%q should be accepted: %v", ok, err)
		}
	}
	for _, bad := range []string{"", "City", "region", "on"} {
		if err := ValidateSessions(SessionsConfig{GeoIP: bad}); err == nil {
			t.Errorf("%q should be rejected", bad)
		}
	}
}

func TestDefaultSessionsGeoIPIsCountry(t *testing.T) {
	cfg := defaults()
	if cfg.Sessions.GeoIP != GeoIPCountry {
		t.Fatalf("default geoip = %q, want country", cfg.Sessions.GeoIP)
	}
	if err := ValidateSessions(cfg.Sessions); err != nil {
		t.Fatalf("default sessions config must validate: %v", err)
	}
	// The setting is editable from the admin panel and applied live.
	for _, s := range Schema() {
		if s.Key == "sessions.geoip" {
			if s.RestartRequired || s.OwnerOnly {
				t.Fatalf("sessions.geoip must be live and not owner-only: %+v", s)
			}
			return
		}
	}
	t.Fatal("sessions.geoip is missing from the admin schema")
}
