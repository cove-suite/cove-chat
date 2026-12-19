package mapsproxy

import (
	"bytes"
	"image"
	"image/png"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
	"time"

	"cove/backend/internal/config"
)

func TestAreaTilesCountAndOrder(t *testing.T) {
	tiles := AreaTiles(41.0256, 28.9744, 2, 10, 16)
	// 2 km radius, zoom 10 to 16 at 41 degrees north: about 150 tiles, never anywhere near the cap.
	if len(tiles) < 30 || len(tiles) > 400 {
		t.Fatalf("2 km up to z16 = %d tiles", len(tiles))
	}
	for i := 1; i < len(tiles); i++ {
		if tiles[i].Z < tiles[i-1].Z {
			t.Fatalf("tiles are not ordered by zoom at %d", i)
		}
		if !ValidTile(tiles[i].Z, tiles[i].X, tiles[i].Y) {
			t.Fatalf("invalid tile %+v", tiles[i])
		}
	}
	if tiles[0].Z != 10 || tiles[len(tiles)-1].Z != 16 {
		t.Fatalf("zoom range = %d..%d", tiles[0].Z, tiles[len(tiles)-1].Z)
	}
	// A huge radius at a deep zoom is cut at the cap.
	if got := AreaTiles(41, 29, 10, 10, 19); len(got) != MaxAreaTiles {
		t.Fatalf("capped area = %d tiles, want %d", len(got), MaxAreaTiles)
	}
	if AreaTiles(0, 0, 0, 10, 16) != nil || AreaTiles(0, 0, 2, 16, 10) != nil {
		t.Fatal("an empty area returned tiles")
	}
}

func TestAreaTilesWrapAtDateLine(t *testing.T) {
	for _, tl := range AreaTiles(0, 179.99, 5, 10, 12) {
		if !ValidTile(tl.Z, tl.X, tl.Y) {
			t.Fatalf("tile %+v is outside the world", tl)
		}
	}
}

// tileHost serves a PNG for every tile and counts requests.
func tileHost(t *testing.T) (*httptest.Server, *atomic.Int32) {
	var n atomic.Int32
	var buf bytes.Buffer
	_ = png.Encode(&buf, image.NewRGBA(image.Rect(0, 0, 4, 4)))
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		n.Add(1)
		_, _ = w.Write(buf.Bytes())
	}))
	t.Cleanup(srv.Close)
	return srv, &n
}

func waitIdle(t *testing.T, p *Proxy) {
	t.Helper()
	deadline := time.Now().Add(20 * time.Second)
	for !p.WarmIdle() {
		if time.Now().After(deadline) {
			t.Fatal("the area worker did not finish")
		}
		time.Sleep(10 * time.Millisecond)
	}
}

func areaCfg(srv *httptest.Server) config.MapsConfig {
	cfg := config.DefaultMaps()
	cfg.TileURL = srv.URL + "/{z}/{x}/{y}.png"
	cfg.AreaCache = true
	cfg.AreaRadiusKM = 1
	cfg.AreaMaxZoom = 12
	cfg.CacheMB = 50
	return cfg
}

func TestWarmAreaIsOffByDefaultAndDedupes(t *testing.T) {
	srv, hits := tileHost(t)
	cfg := areaCfg(srv)
	p := New(t.TempDir())
	p.warmRate = 500

	off := cfg
	off.AreaCache = false
	if p.WarmArea(func() config.MapsConfig { return off }, "ua", 41, 29) {
		t.Fatal("an area was queued with area_cache off")
	}
	get := func() config.MapsConfig { return cfg }
	if !p.WarmArea(get, "ua", 41, 29) {
		t.Fatal("the area was not queued")
	}
	if p.WarmArea(get, "ua", 41.0001, 29.0001) {
		t.Fatal("the same area was queued twice")
	}
	waitIdle(t, p)
	want := len(AreaTiles(41, 29, 1, 10, 12))
	if int(hits.Load()) != want || p.WarmedFetches() != want {
		t.Fatalf("fetched %d (counter %d) tiles, want %d", hits.Load(), p.WarmedFetches(), want)
	}
	// Tiles already cached are not asked for again, even for a different job that overlaps.
	before := hits.Load()
	p.warm().mu.Lock()
	p.warm().seen = map[string]time.Time{}
	p.warm().mu.Unlock()
	p.WarmArea(get, "ua", 41, 29)
	waitIdle(t, p)
	if hits.Load() != before {
		t.Fatalf("cached tiles were fetched again: %d new", hits.Load()-before)
	}
}

func TestWarmAreaRateIsSlow(t *testing.T) {
	srv, hits := tileHost(t)
	cfg := areaCfg(srv)
	p := New(t.TempDir()) // the default rate: 2 tiles per second
	if !p.WarmArea(func() config.MapsConfig { return cfg }, "ua", 41, 29) {
		t.Fatal("not queued")
	}
	time.Sleep(2500 * time.Millisecond)
	// The limiter lets the first tile go at once, then 2 per second: about 6 after 2.5 s, never a burst.
	if n := hits.Load(); n < 2 || n > 7 {
		t.Fatalf("%d tiles in 2.5 s at %d per second", n, WarmRatePerSecond)
	}
	// Turning the setting off stops the work.
	cfg.AreaCache = false
	time.Sleep(1200 * time.Millisecond)
	at := hits.Load()
	time.Sleep(1200 * time.Millisecond)
	if hits.Load() > at+1 {
		t.Fatal("the worker kept going after area_cache was turned off")
	}
}

func TestWarmAreaStopsAtItsShareOfTheCache(t *testing.T) {
	srv, hits := tileHost(t)
	cfg := areaCfg(srv)
	cfg.CacheMB = 1
	p := New(t.TempDir())
	p.warmRate = 500
	// The cache is already past 75% of its cap, so warming has no room.
	p.storeTile(p.tilePath(cfg, 1, 0, 0), make([]byte, 900<<10), 1<<20)
	p.WarmArea(func() config.MapsConfig { return cfg }, "ua", 41, 29)
	waitIdle(t, p)
	if hits.Load() != 0 {
		t.Fatalf("%d tiles were fetched into a nearly full cache", hits.Load())
	}
}
