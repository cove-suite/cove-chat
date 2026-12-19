package api

import (
	"errors"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"

	"golang.org/x/time/rate"

	"cove/backend/internal/apistd"
	"cove/backend/internal/auth"
	"cove/backend/internal/config"
	"cove/backend/internal/mapsproxy"
)

// Per-user limits of the maps proxy: a map shows a screenful of tiles at once, so tiles get a generous burst; search and
// reverse lookups hit a host with a strict policy, so they are slow.
const (
	mapsTileRPS     = 60
	mapsTileBurst   = 120
	mapsSearchRPS   = 1
	mapsSearchBurst = 5
	// A device mentions a shared place at most this often (the server warms the area only when area_cache is on).
	mapsAreaRPS   = 0.5
	mapsAreaBurst = 5
)

// mapsState is the proxy and the per-user limiters, built on first use.
type mapsState struct {
	once    sync.Once
	proxy   *mapsproxy.Proxy
	limiter sync.Map // "t:"+user / "s:"+user -> *rate.Limiter
}

func (h *Handler) mapsProxy() *mapsproxy.Proxy {
	h.mapsSt.once.Do(func() {
		dir := h.MapsCacheDir
		if dir == "" {
			if d, err := os.MkdirTemp("", "cove-maps-"); err == nil {
				dir = d
			}
		}
		h.mapsSt.proxy = mapsproxy.New(dir)
	})
	return h.mapsSt.proxy
}

func (h *Handler) mapsAllow(userID, kind string, rps float64, burst int) bool {
	key := kind + ":" + userID
	if v, ok := h.mapsSt.limiter.Load(key); ok {
		return v.(*rate.Limiter).Allow()
	}
	v, _ := h.mapsSt.limiter.LoadOrStore(key, rate.NewLimiter(rate.Limit(rps), burst))
	return v.(*rate.Limiter).Allow()
}

// mapsGate answers the requests every maps endpoint shares: 404 maps_disabled when maps are off, 429 when the caller is
// over their limit. It returns the configuration and the User-Agent to use, or ok false after answering.
func (h *Handler) mapsGate(w http.ResponseWriter, r *http.Request, kind string, rps float64, burst int, search bool) (cfg config.MapsConfig, ua string, ok bool) {
	cfg = h.maps()
	if !cfg.Enabled || (search && !cfg.SearchEnabled) {
		writeErrorCode(w, http.StatusNotFound, apistd.CodeMapsDisabled, "apiErrors.maps_disabled")
		return cfg, "", false
	}
	session := auth.SessionFromContext(r.Context())
	if session == nil || !h.mapsAllow(session.UserID, kind, rps, burst) {
		w.Header().Set("Retry-After", "1")
		writeErrorCode(w, http.StatusTooManyRequests, apistd.CodeRateLimited, "apiErrors.rate_limited")
		return cfg, "", false
	}
	domain := h.ServerDomain
	if domain == "" {
		domain = "localhost"
	}
	return cfg, mapsproxy.UserAgent(appVersion, domain), true
}

// MapTile godoc
//
//	@Summary     Get a map tile
//	@Description A 256 px PNG tile of the world map (z 0-19), fetched from the tile host the admin configured (`[maps] tile_url`) and
//	@Description cached on this server, so devices never contact the tile host. The response is `Cache-Control: private,
//	@Description max-age=<cache_days * 86400>`. 404 `maps_disabled` when maps are off, 400 for a tile out of range, 502 when the tile host fails
//	@Description and nothing is cached. Rate limited per account (about 60 per second). Tile coordinates are never logged.
//	@Description **Access:** Authenticated.
//	@Tags        maps
//	@Produce     png
//	@Security    BearerAuth
//	@Param       z path int true "Zoom (0-19)"
//	@Param       x path int true "Tile column"
//	@Param       y path int true "Tile row"
//	@Success     200 {file} binary
//	@Failure     400 {object} ErrorResponse
//	@Failure     401 {object} ErrorResponse
//	@Failure     404 {object} ErrorResponse
//	@Failure     429 {object} ErrorResponse
//	@Failure     502 {object} ErrorResponse
//	@Router      /api/maps/tiles/{z}/{x}/{y}.png [get]
func (h *Handler) MapTile(w http.ResponseWriter, r *http.Request) {
	cfg, ua, ok := h.mapsGate(w, r, "t", mapsTileRPS, mapsTileBurst, false)
	if !ok {
		return
	}
	z, e1 := strconv.Atoi(r.PathValue("z"))
	x, e2 := strconv.Atoi(r.PathValue("x"))
	y, e3 := strconv.Atoi(strings.TrimSuffix(r.PathValue("y"), ".png"))
	if e1 != nil || e2 != nil || e3 != nil || !mapsproxy.ValidTile(z, x, y) {
		writeError(w, http.StatusBadRequest, "apiErrors.map_tile_invalid")
		return
	}
	data, err := h.mapsProxy().Tile(r.Context(), cfg, ua, z, x, y)
	if err != nil {
		writeErrorCode(w, http.StatusBadGateway, apistd.CodeUnavailable, "apiErrors.maps_unavailable")
		return
	}
	w.Header().Set("Content-Type", "image/png")
	// Devices keep a tile as long as the server keeps it (cache_days), so both refresh on the same schedule.
	w.Header().Set("Cache-Control", "private, max-age="+strconv.Itoa(cfg.CacheDays*86400))
	w.Header().Set("X-Content-Type-Options", "nosniff")
	_, _ = w.Write(data)
}

// MapAreaRequest names the position of a place or SOS a device has seen.
type MapAreaRequest struct {
	Lat float64 `json:"lat" example:"41.0256"`
	Lng float64 `json:"lng" example:"28.9744"`
}

// MapWarmArea godoc
//
//	@Summary     Ask the server to keep the map around a shared place
//	@Description Only does something when the admin turned on `[maps] area_cache` (the `maps_area_cache` flag of `GET /api/version`): the
//	@Description server then slowly (about 2 tiles per second) warms its own tile cache around the position, from zoom 10 up to
//	@Description `area_max_zoom` within `area_radius_km`, so the area still shows when the tile host is out of reach. The answer is always
//	@Description 204: the work happens in the background, and with the setting off nothing happens. 404 `maps_disabled` when maps are
//	@Description off. Rate limited per account. The position is never logged.
//	@Description **Access:** Authenticated.
//	@Tags        maps
//	@Accept      json
//	@Security    BearerAuth
//	@Param       body body MapAreaRequest true "Position"
//	@Success     204
//	@Failure     400 {object} ErrorResponse
//	@Failure     401 {object} ErrorResponse
//	@Failure     404 {object} ErrorResponse
//	@Failure     429 {object} ErrorResponse
//	@Router      /api/maps/area [post]
func (h *Handler) MapWarmArea(w http.ResponseWriter, r *http.Request) {
	cfg, ua, ok := h.mapsGate(w, r, "a", mapsAreaRPS, mapsAreaBurst, false)
	if !ok {
		return
	}
	var body MapAreaRequest
	if !decodeJSONLimit(w, r, &body, 1<<10, "apiErrors.map_query_invalid") {
		return
	}
	if body.Lat < -90 || body.Lat > 90 || body.Lng < -180 || body.Lng > 180 {
		writeError(w, http.StatusBadRequest, "apiErrors.map_query_invalid")
		return
	}
	if cfg.AreaCache {
		h.mapsProxy().WarmArea(h.maps, ua, body.Lat, body.Lng)
	}
	w.WriteHeader(http.StatusNoContent)
}

// MapSearchResponse and MapPlace are the answer of the place search and reverse lookup.
type MapPlace struct {
	Name    string  `json:"name"`
	Address string  `json:"address"`
	Lat     float64 `json:"lat"`
	Lng     float64 `json:"lng"`
}

// MapReverseResponse names a place.
type MapReverseResponse struct {
	Name    string `json:"name"`
	Address string `json:"address"`
}

// MapSearch godoc
//
//	@Summary     Search for a place
//	@Description Looks the text up at the search host the admin configured (`[maps] search_url`, Nominatim by default) and returns at
//	@Description most 8 places `[{name, address, lat, lng}]`. `lat` and `lng`, when given, rank nearer places higher. Cached for a day.
//	@Description 404 `maps_disabled` when maps or search are off. Rate limited per account (1 per second). The text is never logged.
//	@Description **Access:** Authenticated.
//	@Tags        maps
//	@Produce     json
//	@Security    BearerAuth
//	@Param       q   query string true  "What to look for (at most 200 characters)"
//	@Param       lat query number false "Map centre latitude"
//	@Param       lng query number false "Map centre longitude"
//	@Success     200 {array} MapPlace
//	@Failure     400 {object} ErrorResponse
//	@Failure     401 {object} ErrorResponse
//	@Failure     404 {object} ErrorResponse
//	@Failure     429 {object} ErrorResponse
//	@Failure     502 {object} ErrorResponse
//	@Router      /api/maps/search [get]
func (h *Handler) MapSearch(w http.ResponseWriter, r *http.Request) {
	cfg, ua, ok := h.mapsGate(w, r, "s", mapsSearchRPS, mapsSearchBurst, true)
	if !ok {
		return
	}
	q := r.URL.Query()
	var lat, lng *float64
	if q.Get("lat") != "" || q.Get("lng") != "" {
		la, e1 := strconv.ParseFloat(q.Get("lat"), 64)
		lo, e2 := strconv.ParseFloat(q.Get("lng"), 64)
		if e1 != nil || e2 != nil {
			writeError(w, http.StatusBadRequest, "apiErrors.map_query_invalid")
			return
		}
		lat, lng = &la, &lo
	}
	places, err := h.mapsProxy().Search(r.Context(), cfg, ua, q.Get("q"), lat, lng)
	switch {
	case errors.Is(err, mapsproxy.ErrBadQuery):
		writeError(w, http.StatusBadRequest, "apiErrors.map_query_invalid")
		return
	case err != nil:
		writeErrorCode(w, http.StatusBadGateway, apistd.CodeUnavailable, "apiErrors.maps_unavailable")
		return
	}
	out := make([]MapPlace, len(places))
	for i, p := range places {
		out[i] = MapPlace(p)
	}
	w.Header().Set("Cache-Control", "private, max-age=3600")
	writeJSON(w, http.StatusOK, out)
}

// MapReverse godoc
//
//	@Summary     Name the place at a position
//	@Description Returns `{name, address}` for the position (reverse geocoding at the configured search host). Cached for a day, with the
//	@Description position rounded to about 10 metres. 404 `maps_disabled` when maps or search are off, 404 `not_found` when nothing is
//	@Description there. Shares the search rate limit. The position is never logged.
//	@Description **Access:** Authenticated.
//	@Tags        maps
//	@Produce     json
//	@Security    BearerAuth
//	@Param       lat query number true "Latitude"
//	@Param       lng query number true "Longitude"
//	@Success     200 {object} MapReverseResponse
//	@Failure     400 {object} ErrorResponse
//	@Failure     401 {object} ErrorResponse
//	@Failure     404 {object} ErrorResponse
//	@Failure     429 {object} ErrorResponse
//	@Failure     502 {object} ErrorResponse
//	@Router      /api/maps/reverse [get]
func (h *Handler) MapReverse(w http.ResponseWriter, r *http.Request) {
	cfg, ua, ok := h.mapsGate(w, r, "s", mapsSearchRPS, mapsSearchBurst, true)
	if !ok {
		return
	}
	lat, e1 := strconv.ParseFloat(r.URL.Query().Get("lat"), 64)
	lng, e2 := strconv.ParseFloat(r.URL.Query().Get("lng"), 64)
	if e1 != nil || e2 != nil {
		writeError(w, http.StatusBadRequest, "apiErrors.map_query_invalid")
		return
	}
	p, err := h.mapsProxy().Reverse(r.Context(), cfg, ua, lat, lng)
	switch {
	case errors.Is(err, mapsproxy.ErrBadQuery):
		writeError(w, http.StatusBadRequest, "apiErrors.map_query_invalid")
		return
	case errors.Is(err, mapsproxy.ErrNotFound):
		writeErrorCode(w, http.StatusNotFound, apistd.CodeNotFound, "apiErrors.map_place_not_found")
		return
	case err != nil:
		writeErrorCode(w, http.StatusBadGateway, apistd.CodeUnavailable, "apiErrors.maps_unavailable")
		return
	}
	w.Header().Set("Cache-Control", "private, max-age=3600")
	writeJSON(w, http.StatusOK, MapReverseResponse{Name: p.Name, Address: p.Address})
}

// MapsCacheDirFor is where the tile cache lives for a database path: next to the database, under the data directory.
func MapsCacheDirFor(databasePath string) string {
	return filepath.Join(filepath.Dir(databasePath), "maps-cache")
}
