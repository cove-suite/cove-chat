// Package geoip resolves a client IP to a coarse location for the active-devices list and login notices.
//
// Lookups are strictly offline: a MaxMind-format (.mmdb) database is read from disk, so user IPs never leave the
// server. The database is either operator-supplied (MaxMind GeoLite2/GeoIP2) or the built-in DB-IP Lite file that
// Manager downloads. Without a database the resolver returns an empty Location and callers show the IP only.
package geoip

import (
	"fmt"
	"net"
	"strings"

	"github.com/oschwald/geoip2-golang"
)

// Location is a coarse, human-readable place. Fields are empty when unknown.
type Location struct {
	City    string
	Country string
}

// Resolver maps an IP address to a Location.
type Resolver interface {
	Lookup(ip string) Location
}

// Noop is the resolver used when no database is configured.
type Noop struct{}

// Lookup always returns an empty Location.
func (Noop) Lookup(string) Location { return Location{} }

// Attributed is implemented by resolvers whose data licence asks for a credit line to be shown to users.
type Attributed interface {
	// Attribution is the name to credit, or "" when no credit is due right now.
	Attribution() string
}

// MaxMind resolves addresses from an .mmdb file in the MaxMind format: a City database (city and country) or a
// Country database (country only), from MaxMind or DB-IP.
type MaxMind struct {
	db      *geoip2.Reader
	country bool // a country-only database: City() would fail on it
}

// Open loads the database at path. The caller owns the returned resolver and should Close it on shutdown.
func Open(path string) (*MaxMind, error) {
	db, err := geoip2.Open(path)
	if err != nil {
		return nil, fmt.Errorf("geoip: open %s: %w", path, err)
	}
	return &MaxMind{db: db, country: isCountryOnly(db.Metadata().DatabaseType)}, nil
}

// isCountryOnly reports whether a database type (for example "DBIP-Country-Lite" or "GeoLite2-Country") has no city.
func isCountryOnly(databaseType string) bool {
	t := strings.ToLower(databaseType)
	return strings.Contains(t, "country") && !strings.Contains(t, "city")
}

// Close releases the database file.
func (m *MaxMind) Close() error { return m.db.Close() }

// DatabaseType is the type string recorded in the database, for example "DBIP-City-Lite".
func (m *MaxMind) DatabaseType() string { return m.db.Metadata().DatabaseType }

// Lookup returns the English city (City databases only) and country names for ip. Loopback, private and unparsable
// addresses have no public location and yield an empty result.
func (m *MaxMind) Lookup(ip string) Location {
	parsed := net.ParseIP(ip)
	if parsed == nil || parsed.IsLoopback() || parsed.IsPrivate() || parsed.IsUnspecified() || parsed.IsLinkLocalUnicast() {
		return Location{}
	}
	if m.country {
		rec, err := m.db.Country(parsed)
		if err != nil {
			return Location{}
		}
		return Location{Country: rec.Country.Names["en"]}
	}
	rec, err := m.db.City(parsed)
	if err != nil {
		return Location{}
	}
	return Location{City: rec.City.Names["en"], Country: rec.Country.Names["en"]}
}
