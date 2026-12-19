package config

import "testing"

func TestValidateMapsAreaCacheRefusedWithPublicOSM(t *testing.T) {
	m := DefaultMaps()
	if err := ValidateMaps(m); err != nil {
		t.Fatalf("defaults: %v", err)
	}
	m.AreaCache = true
	if err := ValidateMaps(m); err == nil {
		t.Fatal("area_cache was accepted with the default OpenStreetMap host")
	}
	m.TileURL = "https://a.tile.openstreetmap.org/{z}/{x}/{y}.png"
	if err := ValidateMaps(m); err == nil {
		t.Fatal("area_cache was accepted with an OpenStreetMap mirror")
	}
	m.TileURL = "https://tiles.example.org/{z}/{x}/{y}.png"
	if err := ValidateMaps(m); err != nil {
		t.Fatalf("own host: %v", err)
	}
}

func TestValidateMapsAreaBounds(t *testing.T) {
	for _, c := range []struct {
		radius, zoom int
		ok           bool
	}{{2, 16, true}, {1, 10, true}, {10, 19, true}, {0, 16, false}, {11, 16, false}, {2, 9, false}, {2, 20, false}} {
		m := DefaultMaps()
		m.AreaRadiusKM, m.AreaMaxZoom = c.radius, c.zoom
		if got := ValidateMaps(m) == nil; got != c.ok {
			t.Errorf("radius %d zoom %d: ok=%v want %v", c.radius, c.zoom, got, c.ok)
		}
	}
}

func TestCheckMapsChange(t *testing.T) {
	cur := &Config{Maps: DefaultMaps()}
	on, err := ValidateChanges(map[string]any{"maps.area_cache": true})
	if err != nil {
		t.Fatal(err)
	}
	if CheckMapsChange(cur, on) == nil {
		t.Fatal("turning area_cache on with the default host was accepted")
	}
	both, _ := ValidateChanges(map[string]any{"maps.area_cache": true, "maps.tile_url": "https://tiles.example.org/{z}/{x}/{y}.png"})
	if err := CheckMapsChange(cur, both); err != nil {
		t.Fatalf("both together: %v", err)
	}
	// Changing the host back to OSM while area_cache is on is refused too.
	own := &Config{Maps: DefaultMaps()}
	own.Maps.TileURL, own.Maps.AreaCache = "https://tiles.example.org/{z}/{x}/{y}.png", true
	back, _ := ValidateChanges(map[string]any{"maps.tile_url": MapsDefaultTileURL})
	if CheckMapsChange(own, back) == nil {
		t.Fatal("moving a server with area_cache back to the public host was accepted")
	}
	other, _ := ValidateChanges(map[string]any{"maps.cache_mb": 100})
	if err := CheckMapsChange(own, other); err != nil {
		t.Fatalf("unrelated change: %v", err)
	}
}
