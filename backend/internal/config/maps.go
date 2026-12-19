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
	// AreaCache makes the server warm its tile cache around a place or SOS people share (the surroundings at every zoom
	// from 10 up to AreaMaxZoom), slowly, inside CacheMB. Off by default, and refused while TileURL is the public
	// OpenStreetMap server, whose usage policy forbids bulk prefetching.
	AreaCache bool `toml:"area_cache"`
	// AreaRadiusKM is how far around a shared place the warmed area reaches (1 to 10).
	AreaRadiusKM int `toml:"area_radius_km"`
	// AreaMaxZoom is the deepest zoom level the warmed area includes (10 to 19).
	AreaMaxZoom int `toml:"area_max_zoom"`
}

// MapsAreaMaxRadiusKM and the zoom bounds of the warmed area.
const (
	MapsAreaMaxRadiusKM = 10
	MapsAreaMinZoom     = 10
	MapsAreaMaxZoom     = 19
)

// IsPublicOSMTileHost reports whether a tile address points at the public OpenStreetMap tile servers (tile.openstreetmap.org
// and its a/b/c mirrors), whose usage policy forbids bulk prefetching.
func IsPublicOSMTileHost(tileURL string) bool {
	u, err := url.Parse(strings.NewReplacer("{z}", "0", "{x}", "0", "{y}", "0", "{s}", "a").Replace(tileURL))
	if err != nil {
		return false
	}
	h := strings.ToLower(u.Hostname())
	return h == "openstreetmap.org" || strings.HasSuffix(h, ".openstreetmap.org")
}

// CheckMapsChange validates the maps settings as they would be after applying changes on top of current: area_cache cannot
// be on while the tile address is the public OpenStreetMap host, whichever of the two keys the change touches.
func CheckMapsChange(current *Config, changes []ValidatedChange) error {
	m := current.Maps
	touched := false
	for _, c := range changes {
		switch c.Setting.Key {
		case "maps.area_cache":
			m.AreaCache, touched = c.Value.(bool), true
		case "maps.tile_url":
			m.TileURL, touched = c.Value.(string), true
		}
	}
	if !touched {
		return nil
	}
	return ValidateMaps(m)
}

// DefaultMaps is on, with OpenStreetMap as the source.
func DefaultMaps() MapsConfig {
	return MapsConfig{
		Enabled: true, TileURL: MapsDefaultTileURL, Attribution: MapsDefaultAttribution,
		SearchEnabled: true, SearchURL: MapsDefaultSearchURL, CacheMB: 200, CacheDays: 7,
		AreaRadiusKM: 2, AreaMaxZoom: 16,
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
	if m.AreaRadiusKM < 1 || m.AreaRadiusKM > MapsAreaMaxRadiusKM || m.AreaMaxZoom < MapsAreaMinZoom || m.AreaMaxZoom > MapsAreaMaxZoom {
		return fmt.Errorf("config: maps.area_radius_km must be 1 to %d and maps.area_max_zoom %d to %d", MapsAreaMaxRadiusKM, MapsAreaMinZoom, MapsAreaMaxZoom)
	}
	if m.AreaCache && IsPublicOSMTileHost(m.TileURL) {
		return fmt.Errorf("config: maps.area_cache needs your own tile host: the public OpenStreetMap tile server forbids bulk prefetching")
	}
	return nil
}
