// Package mapsproxy fetches map tiles and place lookups on behalf of the clients, so their devices never contact the
// map host. Tiles are kept in a size-capped disk cache; search and reverse lookups in a small in-memory cache. The
// upstream addresses come only from the admin's configuration, never from a request, and nothing here logs the
// coordinates or queries it is asked about.
package mapsproxy

import (
	"bytes"
	"container/list"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"golang.org/x/sync/singleflight"

	"cove/backend/internal/config"
)

const (
	// upstreamTimeout bounds one request to the tile or search host.
	upstreamTimeout = 5 * time.Second
	maxTileBytes    = 1 << 20
	maxJSONBytes    = 1 << 20
	// MaxResults is how many places a search returns.
	MaxResults = 8
	// MaxQueryLen bounds a search text, in bytes.
	MaxQueryLen = 200
	lookupTTL   = 24 * time.Hour
	lookupMax   = 2000
)

var (
	// ErrBadTile means z, x or y is out of range.
	ErrBadTile = errors.New("mapsproxy: tile out of range")
	// ErrUpstream means the map host did not answer with what was asked for.
	ErrUpstream = errors.New("mapsproxy: upstream failed")
	// ErrBadQuery means a search or lookup request is empty, too long or has bad coordinates.
	ErrBadQuery = errors.New("mapsproxy: bad query")
	// ErrNotFound means a lookup found nothing.
	ErrNotFound = errors.New("mapsproxy: nothing found")
)

// Place is one search or reverse-lookup result.
type Place struct {
	Name    string  `json:"name"`
	Address string  `json:"address"`
	Lat     float64 `json:"lat"`
	Lng     float64 `json:"lng"`
}

// Proxy is the tile and lookup fetcher. The zero value is not usable; use New.
type Proxy struct {
	client *http.Client
	dir    string

	sf singleflight.Group

	mu    sync.Mutex
	disk  map[string]*list.Element // path -> element holding *tileEntry
	order *list.List               // front = most recently used
	size  int64
	ready bool

	lookups map[string]lookupEntry

	warmOnce sync.Once
	warmer   *warmer
	// warmRate overrides WarmRatePerSecond (tests only).
	warmRate float64
}

type tileEntry struct {
	path    string
	size    int64
	written time.Time
}

type lookupEntry struct {
	value   any
	expires time.Time
}

// New returns a proxy whose tile cache lives in dir (created on first use).
func New(dir string) *Proxy {
	return &Proxy{
		client:  &http.Client{Timeout: upstreamTimeout},
		dir:     dir,
		disk:    make(map[string]*list.Element),
		order:   list.New(),
		lookups: make(map[string]lookupEntry),
	}
}

// UserAgent builds the User-Agent the map policies ask for: the application, its version and a way to reach the
// operator ("CoveChat/1.2.3 (+https://chat.example.org)").
func UserAgent(version, domain string) string {
	if version == "" {
		version = "dev"
	}
	return "CoveChat/" + version + " (+https://" + domain + ")"
}

// ValidTile reports whether z/x/y is a tile of the world map at a zoom this proxy serves (0 to 19).
func ValidTile(z, x, y int) bool {
	if z < 0 || z > 19 || x < 0 || y < 0 {
		return false
	}
	n := 1 << z
	return x < n && y < n
}

func (p *Proxy) do(ctx context.Context, ua, target string, limit int64) ([]byte, string, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, target, nil)
	if err != nil {
		return nil, "", ErrUpstream
	}
	req.Header.Set("User-Agent", ua)
	req.Header.Set("Accept-Language", "en")
	resp, err := p.client.Do(req)
	if err != nil {
		return nil, "", ErrUpstream
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, "", ErrUpstream
	}
	data, err := io.ReadAll(io.LimitReader(resp.Body, limit+1))
	if err != nil || int64(len(data)) > limit {
		return nil, "", ErrUpstream
	}
	return data, resp.Header.Get("Content-Type"), nil
}

// ---- Tiles ------------------------------------------------------------------ //

var pngSignature = []byte{0x89, 'P', 'N', 'G', 0x0d, 0x0a, 0x1a, 0x0a}

// Tile returns the PNG of one tile: from the disk cache when it is fresh, otherwise fetched from the configured tile
// host (concurrent requests for the same tile share one fetch). A stale cached tile is served when the host cannot be
// reached.
func (p *Proxy) Tile(ctx context.Context, cfg config.MapsConfig, ua string, z, x, y int) ([]byte, error) {
	if !ValidTile(z, x, y) {
		return nil, ErrBadTile
	}
	path := p.tilePath(cfg, z, x, y)
	ttl := time.Duration(cfg.CacheDays) * 24 * time.Hour

	stale, fresh := p.readTile(path, ttl)
	if fresh {
		return stale, nil
	}
	v, err, _ := p.sf.Do(path, func() (any, error) {
		// Another caller may have stored the tile while this one waited for the flight.
		if data, ok := p.readTile(path, ttl); ok {
			return data, nil
		}
		target := strings.NewReplacer("{z}", strconv.Itoa(z), "{x}", strconv.Itoa(x), "{y}", strconv.Itoa(y)).Replace(cfg.TileURL)
		// The fetch belongs to every waiter, so it does not stop when the first caller goes away.
		fctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), upstreamTimeout)
		defer cancel()
		data, _, err := p.do(fctx, ua, target, maxTileBytes)
		if err != nil || !bytes.HasPrefix(data, pngSignature) {
			return nil, ErrUpstream
		}
		p.storeTile(path, data, int64(cfg.CacheMB)<<20)
		return data, nil
	})
	if err != nil {
		if stale != nil {
			return stale, nil
		}
		return nil, err
	}
	return v.([]byte), nil
}

// tilePath is where a tile of a tile host lives on disk.
func (p *Proxy) tilePath(cfg config.MapsConfig, z, x, y int) string {
	sum := sha256.Sum256([]byte(cfg.TileURL))
	return filepath.Join(p.dir, hex.EncodeToString(sum[:4]), strconv.Itoa(z), strconv.Itoa(x), strconv.Itoa(y)+".png")
}

// hasFresh reports whether a tile is cached and younger than ttl, without touching its recency.
func (p *Proxy) hasFresh(cfg config.MapsConfig, t TileID, ttl time.Duration) bool {
	path := p.tilePath(cfg, t.Z, t.X, t.Y)
	p.mu.Lock()
	defer p.mu.Unlock()
	p.load()
	el, ok := p.disk[path]
	return ok && time.Since(el.Value.(*tileEntry).written) < ttl
}

// load builds the in-memory index from what is on disk, once.
func (p *Proxy) load() {
	if p.ready {
		return
	}
	p.ready = true
	var files []tileEntry
	_ = filepath.WalkDir(p.dir, func(path string, d os.DirEntry, err error) error {
		if err != nil || d.IsDir() || !strings.HasSuffix(path, ".png") {
			return nil
		}
		if info, err := d.Info(); err == nil {
			files = append(files, tileEntry{path: path, size: info.Size(), written: info.ModTime()})
		}
		return nil
	})
	// Oldest first, so the newest ends up at the front of the recency list.
	sort.Slice(files, func(i, j int) bool { return files[i].written.Before(files[j].written) })
	for i := range files {
		e := files[i]
		p.disk[e.path] = p.order.PushFront(&e)
		p.size += e.size
	}
}

// readTile returns the cached tile and whether it is still fresh. A stale tile is returned too (fresh false) so the
// caller can fall back to it.
func (p *Proxy) readTile(path string, ttl time.Duration) (data []byte, fresh bool) {
	p.mu.Lock()
	p.load()
	el, ok := p.disk[path]
	var e *tileEntry
	if ok {
		e = el.Value.(*tileEntry)
		p.order.MoveToFront(el)
	}
	p.mu.Unlock()
	if !ok {
		return nil, false
	}
	data, err := os.ReadFile(path)
	if err != nil {
		p.mu.Lock()
		p.forget(path)
		p.mu.Unlock()
		return nil, false
	}
	return data, time.Since(e.written) < ttl
}

func (p *Proxy) forget(path string) {
	if el, ok := p.disk[path]; ok {
		p.size -= el.Value.(*tileEntry).size
		p.order.Remove(el)
		delete(p.disk, path)
	}
}

// storeTile writes a tile and removes the least recently used ones while the cache is over its cap.
func (p *Proxy) storeTile(path string, data []byte, maxBytes int64) {
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return
	}
	tmp := path + ".tmp"
	if err := os.WriteFile(tmp, data, 0o644); err != nil {
		return
	}
	if err := os.Rename(tmp, path); err != nil {
		_ = os.Remove(tmp)
		return
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	p.load()
	p.forget(path)
	e := &tileEntry{path: path, size: int64(len(data)), written: time.Now()}
	p.disk[path] = p.order.PushFront(e)
	p.size += e.size
	for p.size > maxBytes && p.order.Len() > 1 {
		oldest := p.order.Back().Value.(*tileEntry)
		_ = os.Remove(oldest.path)
		p.forget(oldest.path)
	}
}

// CacheSize reports the bytes and files the tile cache holds (for tests and the admin overview).
func (p *Proxy) CacheSize() (bytes int64, files int) {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.load()
	return p.size, p.order.Len()
}

// ---- Search and reverse lookup ---------------------------------------------- //

type nominatimItem struct {
	Name        string `json:"name"`
	DisplayName string `json:"display_name"`
	Lat         string `json:"lat"`
	Lon         string `json:"lon"`
}

func (n nominatimItem) place() (Place, bool) {
	lat, err1 := strconv.ParseFloat(n.Lat, 64)
	lng, err2 := strconv.ParseFloat(n.Lon, 64)
	if err1 != nil || err2 != nil || math.IsNaN(lat) || math.IsNaN(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180 {
		return Place{}, false
	}
	name := strings.TrimSpace(n.Name)
	addr := strings.TrimSpace(n.DisplayName)
	if name == "" {
		name, _, _ = strings.Cut(addr, ",")
		name = strings.TrimSpace(name)
	}
	return Place{Name: clip(name, 200), Address: clip(addr, 300), Lat: lat, Lng: lng}, true
}

func clip(s string, n int) string {
	r := []rune(s)
	if len(r) > n {
		return string(r[:n])
	}
	return s
}

func (p *Proxy) lookupGet(key string) (any, bool) {
	p.mu.Lock()
	defer p.mu.Unlock()
	e, ok := p.lookups[key]
	if !ok || time.Now().After(e.expires) {
		delete(p.lookups, key)
		return nil, false
	}
	return e.value, true
}

func (p *Proxy) lookupPut(key string, v any) {
	p.mu.Lock()
	defer p.mu.Unlock()
	if len(p.lookups) >= lookupMax {
		now := time.Now()
		for k, e := range p.lookups {
			if now.After(e.expires) {
				delete(p.lookups, k)
			}
		}
		if len(p.lookups) >= lookupMax {
			p.lookups = make(map[string]lookupEntry)
		}
	}
	p.lookups[key] = lookupEntry{value: v, expires: time.Now().Add(lookupTTL)}
}

func hashKey(parts ...string) string {
	h := sha256.Sum256([]byte(strings.Join(parts, "\x00")))
	return hex.EncodeToString(h[:])
}

func finite(f float64) bool { return !math.IsNaN(f) && !math.IsInf(f, 0) }

// Search finds places matching q, at most MaxResults. lat and lng, when given, bias the results to the area around them.
// The result is cached for a day, keyed by a hash of the text (the text itself is never kept).
func (p *Proxy) Search(ctx context.Context, cfg config.MapsConfig, ua, q string, lat, lng *float64) ([]Place, error) {
	q = strings.Join(strings.Fields(q), " ")
	if q == "" || len(q) > MaxQueryLen {
		return nil, ErrBadQuery
	}
	vals := url.Values{"format": {"jsonv2"}, "limit": {strconv.Itoa(MaxResults)}, "q": {q}}
	bias := ""
	if lat != nil && lng != nil {
		if !finite(*lat) || !finite(*lng) || *lat < -90 || *lat > 90 || *lng < -180 || *lng > 180 {
			return nil, ErrBadQuery
		}
		// A coarse box (about 1 degree around the map centre) only ranks nearer places higher.
		la, lo := math.Round(*lat), math.Round(*lng)
		vals.Set("viewbox", fmt.Sprintf("%g,%g,%g,%g", lo-1, la+1, lo+1, la-1))
		bias = fmt.Sprintf("%g,%g", la, lo)
	}
	key := hashKey("s", cfg.SearchURL, strings.ToLower(q), bias)
	if v, ok := p.lookupGet(key); ok {
		return v.([]Place), nil
	}
	v, err, _ := p.sf.Do(key, func() (any, error) {
		raw, _, err := p.do(ctx, ua, strings.TrimRight(cfg.SearchURL, "/")+"/search?"+vals.Encode(), maxJSONBytes)
		if err != nil {
			return nil, err
		}
		var items []nominatimItem
		if json.Unmarshal(raw, &items) != nil {
			return nil, ErrUpstream
		}
		places := make([]Place, 0, len(items))
		for _, it := range items {
			if pl, ok := it.place(); ok && len(places) < MaxResults {
				places = append(places, pl)
			}
		}
		p.lookupPut(key, places)
		return places, nil
	})
	if err != nil {
		return nil, err
	}
	return v.([]Place), nil
}

// Reverse names the place at a position. The cache key rounds the position to about 10 metres.
func (p *Proxy) Reverse(ctx context.Context, cfg config.MapsConfig, ua string, lat, lng float64) (Place, error) {
	if !finite(lat) || !finite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180 {
		return Place{}, ErrBadQuery
	}
	key := hashKey("r", cfg.SearchURL, fmt.Sprintf("%.4f,%.4f", lat, lng))
	if v, ok := p.lookupGet(key); ok {
		return v.(Place), nil
	}
	v, err, _ := p.sf.Do(key, func() (any, error) {
		vals := url.Values{"format": {"jsonv2"}, "zoom": {"18"}, "lat": {strconv.FormatFloat(lat, 'f', 6, 64)}, "lon": {strconv.FormatFloat(lng, 'f', 6, 64)}}
		raw, _, err := p.do(ctx, ua, strings.TrimRight(cfg.SearchURL, "/")+"/reverse?"+vals.Encode(), maxJSONBytes)
		if err != nil {
			return nil, err
		}
		var it nominatimItem
		if json.Unmarshal(raw, &it) != nil {
			return nil, ErrUpstream
		}
		if it.DisplayName == "" {
			return nil, ErrNotFound
		}
		it.Lat, it.Lon = strconv.FormatFloat(lat, 'f', 6, 64), strconv.FormatFloat(lng, 'f', 6, 64)
		pl, ok := it.place()
		if !ok {
			return nil, ErrUpstream
		}
		p.lookupPut(key, pl)
		return pl, nil
	})
	if err != nil {
		return Place{}, err
	}
	return v.(Place), nil
}
