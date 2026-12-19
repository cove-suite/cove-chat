package config

import "fmt"

// Values of [sessions] geoip.
const (
	GeoIPOff     = "off"
	GeoIPCountry = "country"
	GeoIPCity    = "city"
)

// ValidateSessions checks the active-devices configuration.
func ValidateSessions(s SessionsConfig) error {
	switch s.GeoIP {
	case GeoIPOff, GeoIPCountry, GeoIPCity:
		return nil
	}
	return fmt.Errorf("config: sessions.geoip must be %q, %q or %q", GeoIPOff, GeoIPCountry, GeoIPCity)
}
