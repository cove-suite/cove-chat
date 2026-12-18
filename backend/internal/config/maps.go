package config

import (
	"fmt"
	"net/url"
	"strings"
)

// Default upstreams of the maps proxy: OpenStreetMap's public tile server and Nominatim. Both have usage policies a
// busy server must respect (a tile cache and a real User-Agent are built in); a big server sets its own hosts.
const (
	MapsDefaultTileURL     = "https://tile.openstreetmap.org/{z}/{x}/{y}.png"
	MapsDefaultSearchURL   = "https://nominatim.openstreetmap.org"
	MapsDefaultAttribution = "© OpenStreetMap"
)

// MapsConfig controls the maps proxy behind location messages: map tiles and place search/reverse lookups go through
// this server so viewers never contact the tile host themselves. Every key is editable from the admin panel and applied
// live. With Enabled false the endpoints answer 404 maps_disabled and location messages show coordinates only.
type MapsConfig struct {
	Enabled bool `toml:"enabled"`
	// TileURL is the upstream tile address with {z}, {x} and {y} placeholders. Only the admin sets it, never a request.
	TileURL string `toml:"tile_url"`
	// Attribution is the credit clients draw on every map.
	Attribution string `toml:"attribution"`
	// SearchEnabled switches place search and reverse lookup on or off (the map still works without it).
	SearchEnabled bool `toml:"search_enabled"`
	// SearchURL is the base address of a Nominatim-compatible server (/search and /reverse are appended).
	SearchURL string `toml:"search_url"`
	// CacheMB caps the tile cache on disk; the least recently used tiles are removed first.
	CacheMB int `toml:"cache_mb"`
	// CacheDays is how long a cached tile is used before it is fetched again.
	CacheDays int `toml:"cache_days"`
}

// DefaultMaps is on, with OpenStreetMap as the source.
func DefaultMaps() MapsConfig {
	return MapsConfig{
		Enabled: true, TileURL: MapsDefaultTileURL, Attribution: MapsDefaultAttribution,
		SearchEnabled: true, SearchURL: MapsDefaultSearchURL, CacheMB: 200, CacheDays: 7,
	}
}

// ValidateMaps checks the addresses and limits of a maps configuration.
func ValidateMaps(m MapsConfig) error {
	for name, raw := range map[string]string{"tile_url": m.TileURL, "search_url": m.SearchURL} {
		u, err := url.Parse(strings.NewReplacer("{z}", "0", "{x}", "0", "{y}", "0").Replace(raw))
		if err != nil || (u.Scheme != "https" && u.Scheme != "http") || u.Host == "" {
			return fmt.Errorf("config: maps.%s must be an http or https address", name)
		}
	}
	for _, p := range []string{"{z}", "{x}", "{y}"} {
		if !strings.Contains(m.TileURL, p) {
			return fmt.Errorf("config: maps.tile_url must contain %s", p)
		}
	}
	if len(m.Attribution) > 200 {
		return fmt.Errorf("config: maps.attribution is too long")
	}
	if m.CacheMB < 1 || m.CacheMB > 100000 || m.CacheDays < 1 || m.CacheDays > 3650 {
		return fmt.Errorf("config: maps.cache_mb must be 1 to 100000 and maps.cache_days 1 to 3650")
	}
	return nil
}
