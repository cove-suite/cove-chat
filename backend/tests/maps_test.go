package tests

import (
	"bytes"
	"encoding/json"
	"image"
	"image/png"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"cove/backend/internal/api"
	"cove/backend/internal/auth"
	"cove/backend/internal/config"
	"cove/backend/internal/crypto"
	"cove/backend/internal/db/dbtest"
	"cove/backend/internal/storage"
	"cove/backend/internal/store"
	"cove/backend/internal/ws"
)

// fakeMapHost stands in for the tile and search hosts.
type fakeMapHost struct {
	srv        *httptest.Server
	tiles      atomic.Int32
	searches   atomic.Int32
	reverses   atomic.Int32
	delay      time.Duration
	failTiles  atomic.Bool
	mu         sync.Mutex
	userAgents []string
	queries    []string
}

func newFakeMapHost(t *testing.T) *fakeMapHost {
	f := &fakeMapHost{}
	var buf bytes.Buffer
	_ = png.Encode(&buf, image.NewRGBA(image.Rect(0, 0, 4, 4)))
	tile := buf.Bytes()
	mux := http.NewServeMux()
	mux.HandleFunc("/tiles/", func(w http.ResponseWriter, r *http.Request) {
		f.tiles.Add(1)
		f.mu.Lock()
		f.userAgents = append(f.userAgents, r.UserAgent())
		f.mu.Unlock()
		time.Sleep(f.delay)
		if f.failTiles.Load() {
			http.Error(w, "down", http.StatusInternalServerError)
			return
		}
		w.Header().Set("Content-Type", "image/png")
		_, _ = w.Write(tile)
	})
	mux.HandleFunc("/search", func(w http.ResponseWriter, r *http.Request) {
		f.searches.Add(1)
		f.mu.Lock()
		f.userAgents = append(f.userAgents, r.UserAgent())
		f.queries = append(f.queries, r.URL.RawQuery)
		f.mu.Unlock()
		out := make([]map[string]string, 0, 12)
		for i := 0; i < 12; i++ {
			out = append(out, map[string]string{"display_name": "Cafe " + string(rune('A'+i)) + ", Main Street, Istanbul", "name": "Cafe " + string(rune('A'+i)), "lat": "41.0", "lon": "29.0"})
		}
		out = append(out, map[string]string{"display_name": "Broken", "lat": "999", "lon": "1"})
		_ = json.NewEncoder(w).Encode(out)
	})
	mux.HandleFunc("/reverse", func(w http.ResponseWriter, r *http.Request) {
		f.reverses.Add(1)
		_ = json.NewEncoder(w).Encode(map[string]string{"display_name": "Galata Tower, Bereketzade, Istanbul", "name": "Galata Tower"})
	})
	f.srv = httptest.NewServer(mux)
	t.Cleanup(f.srv.Close)
	return f
}

// setupMapsServer is a test server whose maps proxy talks to host and whose tile cache is in a temporary directory.
func setupMapsServer(t *testing.T, host *fakeMapHost, mutate func(*config.MapsConfig)) (*httptest.Server, *api.Handler, string, func()) {
	t.Helper()
	dir := t.TempDir()
	kek := crypto.DeriveKEK("whisper-test-kek")
	database := dbtest.Open(t, dir, kek)
	dataStore := store.New(database)
	sessions := auth.NewSessionStore(24 * time.Hour)
	hub := ws.NewHub(dataStore, sessions, kek, true, "http://localhost:5173")
	cfg := config.DefaultMaps()
	cfg.TileURL = host.srv.URL + "/tiles/{z}/{x}/{y}.png"
	cfg.SearchURL = host.srv.URL
	if mutate != nil {
		mutate(&cfg)
	}
	handler := &api.Handler{
		Store: dataStore, Sessions: sessions, Hub: hub, KEK: kek,
		Storage:  &storage.FileSystemStorage{BaseDir: dir + "/uploads"},
		TokenTTL: 24 * time.Hour, MaxFileSizeMB: 10, IsDev: true,
		Settings:     api.NewSettings(api.SettingsInit{Maps: cfg}),
		MapsCacheDir: dir + "/maps-cache", ServerDomain: "chat.example.org",
	}
	mux := http.NewServeMux()
	mux.Handle("/ws", hub)
	mux.Handle("/", api.NewRouter(handler, 10000, 10000))
	srv := httptest.NewServer(mux)
	return srv, handler, dir + "/maps-cache", func() {
		dropWSConns(t)
		srv.Close()
		hub.Close()
		database.Close()
		os.RemoveAll(dir)
	}
}

func getRaw(t *testing.T, srv *httptest.Server, token, path string) (*http.Response, []byte) {
	t.Helper()
	req := newJSONReq(t, http.MethodGet, srv.URL+path, token, nil)
	resp := mustDo(t, req)
	defer resp.Body.Close()
	b, _ := io.ReadAll(resp.Body)
	return resp, b
}

func TestMaps_TilesAreProxiedCachedAndAuthenticated(t *testing.T) {
	t.Parallel()
	host := newFakeMapHost(t)
	srv, _, cacheDir, cleanup := setupMapsServer(t, host, nil)
	defer cleanup()
	tok := registerAndLogin(t, srv, "maps_alice", "Password123!")

	resp, body := getRaw(t, srv, tok, "/api/maps/tiles/3/4/5.png")
	if resp.StatusCode != http.StatusOK || resp.Header.Get("Content-Type") != "image/png" || !bytes.HasPrefix(body, []byte("\x89PNG")) {
		t.Fatalf("tile = %d %s %q", resp.StatusCode, resp.Header.Get("Content-Type"), resp.Header.Get("Cache-Control"))
	}
	if cc := resp.Header.Get("Cache-Control"); cc != "private, max-age=604800" {
		t.Fatalf("Cache-Control = %q", cc)
	}
	// The second request is served from the disk cache.
	if resp, _ = getRaw(t, srv, tok, "/api/maps/tiles/3/4/5.png"); resp.StatusCode != http.StatusOK {
		t.Fatalf("cached tile = %d", resp.StatusCode)
	}
	if got := host.tiles.Load(); got != 1 {
		t.Fatalf("upstream tile requests = %d, want 1", got)
	}
	if entries, err := os.ReadDir(cacheDir); err != nil || len(entries) == 0 {
		t.Fatalf("nothing in the disk cache: %v", err)
	}
	// The upstream saw a proper User-Agent naming the server.
	host.mu.Lock()
	ua := host.userAgents[0]
	host.mu.Unlock()
	if !strings.HasPrefix(ua, "CoveChat/") || !strings.Contains(ua, "(+https://chat.example.org)") {
		t.Fatalf("User-Agent = %q", ua)
	}
	// No session, no tile.
	if resp, _ = getRaw(t, srv, "", "/api/maps/tiles/3/4/5.png"); resp.StatusCode != http.StatusUnauthorized {
		t.Fatalf("anonymous tile = %d", resp.StatusCode)
	}
}

func TestMaps_BadTileCoordinates(t *testing.T) {
	t.Parallel()
	host := newFakeMapHost(t)
	srv, _, _, cleanup := setupMapsServer(t, host, nil)
	defer cleanup()
	tok := registerAndLogin(t, srv, "maps_bad", "Password123!")
	for _, p := range []string{
		"/api/maps/tiles/20/0/0.png", "/api/maps/tiles/-1/0/0.png", "/api/maps/tiles/2/4/0.png", "/api/maps/tiles/2/0/4.png",
		"/api/maps/tiles/2/-1/0.png", "/api/maps/tiles/a/b/c.png", "/api/maps/tiles/1/1/1000000000000.png",
	} {
		if resp, _ := getRaw(t, srv, tok, p); resp.StatusCode != http.StatusBadRequest {
			t.Errorf("%s = %d, want 400", p, resp.StatusCode)
		}
	}
	for _, p := range []string{"/api/maps/tiles/0/0/0.png", "/api/maps/tiles/19/524287/524287.png"} {
		if resp, _ := getRaw(t, srv, tok, p); resp.StatusCode != http.StatusOK {
			t.Errorf("%s = %d, want 200", p, resp.StatusCode)
		}
	}
	if got := host.tiles.Load(); got != 2 {
		t.Fatalf("a bad tile reached the upstream: %d requests", got)
	}
}

func TestMaps_ConcurrentMissesFetchOnce(t *testing.T) {
	t.Parallel()
	host := newFakeMapHost(t)
	host.delay = 300 * time.Millisecond
	srv, _, _, cleanup := setupMapsServer(t, host, nil)
	defer cleanup()
	tok := registerAndLogin(t, srv, "maps_sf", "Password123!")
	var wg sync.WaitGroup
	for i := 0; i < 12; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if resp, _ := getRaw(t, srv, tok, "/api/maps/tiles/5/9/11.png"); resp.StatusCode != http.StatusOK {
				t.Errorf("tile = %d", resp.StatusCode)
			}
		}()
	}
	wg.Wait()
	if got := host.tiles.Load(); got != 1 {
		t.Fatalf("12 concurrent misses made %d upstream requests, want 1", got)
	}
}

func TestMaps_UpstreamFailureAndStaleTile(t *testing.T) {
	t.Parallel()
	host := newFakeMapHost(t)
	srv, _, _, cleanup := setupMapsServer(t, host, nil)
	defer cleanup()
	tok := registerAndLogin(t, srv, "maps_fail", "Password123!")
	host.failTiles.Store(true)
	if resp, _ := getRaw(t, srv, tok, "/api/maps/tiles/1/0/0.png"); resp.StatusCode != http.StatusBadGateway {
		t.Fatalf("failing upstream = %d, want 502", resp.StatusCode)
	}
	host.failTiles.Store(false)
	if resp, _ := getRaw(t, srv, tok, "/api/maps/tiles/1/0/0.png"); resp.StatusCode != http.StatusOK {
		t.Fatalf("recovered upstream = %d", resp.StatusCode)
	}
}

func TestMaps_SearchAndReverse(t *testing.T) {
	t.Parallel()
	host := newFakeMapHost(t)
	srv, _, _, cleanup := setupMapsServer(t, host, nil)
	defer cleanup()
	tok := registerAndLogin(t, srv, "maps_search", "Password123!")

	resp, body := getRaw(t, srv, tok, "/api/maps/search?q=cafe&lat=41.2&lng=29.1")
	var places []api.MapPlace
	if resp.StatusCode != http.StatusOK || json.Unmarshal(body, &places) != nil {
		t.Fatalf("search = %d %s", resp.StatusCode, body)
	}
	if len(places) != 8 || places[0].Name != "Cafe A" || places[0].Lat != 41 || places[0].Lng != 29 || !strings.Contains(places[0].Address, "Istanbul") {
		t.Fatalf("places = %+v", places)
	}
	// Cached for a day: the same search does not reach the host again, and the host never got a coordinate of the person's
	// map beyond a coarse area.
	getRaw(t, srv, tok, "/api/maps/search?q=cafe&lat=41.2&lng=29.1")
	if got := host.searches.Load(); got != 1 {
		t.Fatalf("upstream searches = %d, want 1", got)
	}
	host.mu.Lock()
	q := host.queries[0]
	host.mu.Unlock()
	if strings.Contains(q, "41.2") || strings.Contains(q, "29.1") {
		t.Fatalf("the exact map centre reached the search host: %s", q)
	}
	// Each phase uses its own account: the search limit is per user.
	tokBad := registerAndLogin(t, srv, "maps_search_bad", "Password123!")
	for _, p := range []string{"/api/maps/search", "/api/maps/search?q=", "/api/maps/search?q=" + strings.Repeat("a", 300), "/api/maps/search?q=x&lat=abc&lng=1", "/api/maps/search?q=x&lat=95&lng=1"} {
		if resp, _ := getRaw(t, srv, tokBad, p); resp.StatusCode != http.StatusBadRequest {
			t.Errorf("%s = %d, want 400", p, resp.StatusCode)
		}
	}

	tok = registerAndLogin(t, srv, "maps_reverse", "Password123!")
	resp, body = getRaw(t, srv, tok, "/api/maps/reverse?lat=41.0256&lng=28.9744")
	var place api.MapReverseResponse
	if resp.StatusCode != http.StatusOK || json.Unmarshal(body, &place) != nil || place.Name != "Galata Tower" || !strings.Contains(place.Address, "Istanbul") {
		t.Fatalf("reverse = %d %s", resp.StatusCode, body)
	}
	// The cache key rounds to about 10 metres: a point 3 m away is the same entry, one 1 km away is not.
	getRaw(t, srv, tok, "/api/maps/reverse?lat=41.025612&lng=28.974412")
	if got := host.reverses.Load(); got != 1 {
		t.Fatalf("upstream reverse lookups = %d, want 1 (rounded key)", got)
	}
	time.Sleep(1100 * time.Millisecond) // the per-user search limit
	getRaw(t, srv, tok, "/api/maps/reverse?lat=41.0356&lng=28.9744")
	if got := host.reverses.Load(); got != 2 {
		t.Fatalf("upstream reverse lookups = %d, want 2", got)
	}
	tokBad = registerAndLogin(t, srv, "maps_reverse_bad", "Password123!")
	for _, p := range []string{"/api/maps/reverse", "/api/maps/reverse?lat=91&lng=0", "/api/maps/reverse?lat=0&lng=181"} {
		if resp, _ := getRaw(t, srv, tokBad, p); resp.StatusCode != http.StatusBadRequest {
			t.Errorf("%s = %d, want 400", p, resp.StatusCode)
		}
	}
}

func TestMaps_DisabledAndSearchOff(t *testing.T) {
	t.Parallel()
	host := newFakeMapHost(t)
	srv, h, _, cleanup := setupMapsServer(t, host, nil)
	defer cleanup()
	tok := registerAndLogin(t, srv, "maps_off", "Password123!")

	cfg := h.Settings.Maps()
	cfg.SearchEnabled = false
	h.Settings.SetMaps(cfg)
	wantCode(t, mustDo(t, newJSONReq(t, http.MethodGet, srv.URL+"/api/maps/search?q=x", tok, nil)), http.StatusNotFound, "maps_disabled")
	wantCode(t, mustDo(t, newJSONReq(t, http.MethodGet, srv.URL+"/api/maps/reverse?lat=1&lng=1", tok, nil)), http.StatusNotFound, "maps_disabled")
	if resp, _ := getRaw(t, srv, tok, "/api/maps/tiles/0/0/0.png"); resp.StatusCode != http.StatusOK {
		t.Fatalf("tiles with search off = %d", resp.StatusCode)
	}

	cfg.Enabled = false
	h.Settings.SetMaps(cfg)
	wantCode(t, mustDo(t, newJSONReq(t, http.MethodGet, srv.URL+"/api/maps/tiles/0/0/0.png", tok, nil)), http.StatusNotFound, "maps_disabled")
	if hasCap(t, srv, "maps") {
		t.Fatal("the maps capability is advertised while maps are off")
	}
	cfg.Enabled = true
	h.Settings.SetMaps(cfg)
	if !hasCap(t, srv, "maps") || !hasCap(t, srv, "location") {
		t.Fatal("maps and location capabilities are missing")
	}
}

func hasCap(t *testing.T, srv *httptest.Server, name string) bool {
	t.Helper()
	resp := mustDo(t, newJSONReq(t, http.MethodGet, srv.URL+"/api/version", "", nil))
	var v struct {
		Capabilities []string `json:"capabilities"`
	}
	decodeJSON(t, resp, &v)
	for _, c := range v.Capabilities {
		if c == name {
			return true
		}
	}
	return false
}

func TestMaps_PerUserRateLimit(t *testing.T) {
	t.Parallel()
	host := newFakeMapHost(t)
	srv, _, _, cleanup := setupMapsServer(t, host, nil)
	defer cleanup()
	tokA := registerAndLogin(t, srv, "maps_rl_a", "Password123!")
	tokB := registerAndLogin(t, srv, "maps_rl_b", "Password123!")

	// Search: a burst of 5, then 429 with Retry-After.
	limited := 0
	for i := 0; i < 8; i++ {
		resp, _ := getRaw(t, srv, tokA, "/api/maps/search?q=cafe")
		if resp.StatusCode == http.StatusTooManyRequests {
			limited++
			if resp.Header.Get("Retry-After") == "" {
				t.Error("429 without Retry-After")
			}
		}
	}
	if limited == 0 {
		t.Fatal("search was never rate limited")
	}
	// Another account has its own budget.
	if resp, _ := getRaw(t, srv, tokB, "/api/maps/search?q=cafe"); resp.StatusCode != http.StatusOK {
		t.Fatalf("a second user was limited by the first: %d", resp.StatusCode)
	}
	// Tiles: about 60 per second with a burst of 120; 300 quick requests of cached tiles cannot all pass.
	getRaw(t, srv, tokA, "/api/maps/tiles/0/0/0.png")
	tileLimited := 0
	for i := 0; i < 300; i++ {
		if resp, _ := getRaw(t, srv, tokA, "/api/maps/tiles/0/0/0.png"); resp.StatusCode == http.StatusTooManyRequests {
			tileLimited++
		}
	}
	if tileLimited == 0 {
		t.Fatal("tiles were never rate limited")
	}
}


func TestMaps_AreaCacheWarmsOnlyWhenOn(t *testing.T) {
	t.Parallel()
	host := newFakeMapHost(t)
	srv, _, _, cleanup := setupMapsServer(t, host, func(c *config.MapsConfig) {
		c.AreaCache, c.AreaRadiusKM, c.AreaMaxZoom = true, 1, 10
	})
	defer cleanup()
	tok := registerAndLogin(t, srv, "maps_area", "Password123!")

	post := func(body any) int {
		resp := mustDo(t, newJSONReq(t, http.MethodPost, srv.URL+"/api/maps/area", tok, jsonBuf(body)))
		defer resp.Body.Close()
		return resp.StatusCode
	}
	if got := post(map[string]float64{"lat": 41.0256, "lng": 28.9744}); got != http.StatusNoContent {
		t.Fatalf("area = %d", got)
	}
	if got := post(map[string]float64{"lat": 99, "lng": 0}); got != http.StatusBadRequest {
		t.Fatalf("bad area = %d", got)
	}
	deadline := time.Now().Add(5 * time.Second)
	for host.tiles.Load() == 0 && time.Now().Before(deadline) {
		time.Sleep(20 * time.Millisecond)
	}
	if host.tiles.Load() == 0 {
		t.Fatal("the area was never warmed")
	}
	// The version answer tells clients about the warmed area.
	_, body := getRaw(t, srv, "", "/api/version")
	var v api.VersionResponse
	if err := json.Unmarshal(body, &v); err != nil || !v.MapsAreaCache || v.MapsAreaRadiusKM != 1 || v.MapsAreaMaxZoom != 10 || v.MapsCacheDays != 7 {
		t.Fatalf("version = %+v (%v)", v, err)
	}
}

func TestMaps_AreaCacheOffIsANoOp(t *testing.T) {
	t.Parallel()
	host := newFakeMapHost(t)
	srv, _, _, cleanup := setupMapsServer(t, host, nil)
	defer cleanup()
	tok := registerAndLogin(t, srv, "maps_area_off", "Password123!")
	resp := mustDo(t, newJSONReq(t, http.MethodPost, srv.URL+"/api/maps/area", tok, jsonBuf(map[string]float64{"lat": 41, "lng": 29})))
	resp.Body.Close()
	if resp.StatusCode != http.StatusNoContent {
		t.Fatalf("area = %d", resp.StatusCode)
	}
	time.Sleep(400 * time.Millisecond)
	if got := host.tiles.Load(); got != 0 {
		t.Fatalf("%d tiles were fetched with area_cache off", got)
	}
	_, body := getRaw(t, srv, "", "/api/version")
	var v api.VersionResponse
	_ = json.Unmarshal(body, &v)
	if v.MapsAreaCache || v.MapsAreaRadiusKM != 0 {
		t.Fatalf("version advertises the area cache: %+v", v)
	}
}

func jsonBuf(v any) *bytes.Buffer {
	b, _ := json.Marshal(v)
	return bytes.NewBuffer(b)
}
