package mapsproxy

import (
	"context"
	"math"
	"strconv"
	"sync"
	"time"

	"golang.org/x/time/rate"

	"cove/backend/internal/config"
)

const (
	// WarmRatePerSecond is how fast the area cache asks the tile host for tiles: slow on purpose, so it never looks
	// like a crawler.
	WarmRatePerSecond = 2
	// MaxAreaTiles bounds one warmed area (a 10 km radius at a deep zoom would be many thousands of tiles).
	MaxAreaTiles = 2000
	// areaCapShare is how much of the tile cache the warmed areas may fill; the rest stays for tiles people look at.
	areaCapShare = 0.75
	// maxWarmQueue is how many areas may wait their turn; more are dropped (they are only a hint).
	maxWarmQueue = 16
	warmSeenMax  = 5000
)

// TileID names one tile.
type TileID struct{ Z, X, Y int }

// AreaTiles lists the tiles that cover a circle (as its bounding square) around a position for every zoom from minZ to
// maxZ, lowest zoom first so the wide view exists before the street level, stopping at MaxAreaTiles.
func AreaTiles(lat, lng, radiusKM float64, minZ, maxZ int) []TileID {
	if !finite(lat) || !finite(lng) || radiusKM <= 0 || minZ > maxZ {
		return nil
	}
	lat = math.Max(-85.0511, math.Min(85.0511, lat))
	dLat := radiusKM / 111.32
	dLng := radiusKM / (111.32 * math.Max(0.05, math.Cos(lat*math.Pi/180)))
	var out []TileID
	for z := minZ; z <= maxZ; z++ {
		n := 1 << z
		x0, y1 := tileOf(lat-dLat, lng-dLng, z)
		x1, y0 := tileOf(lat+dLat, lng+dLng, z)
		for y := y0; y <= y1; y++ {
			for x := x0; x <= x1; x++ {
				if len(out) >= MaxAreaTiles {
					return out
				}
				out = append(out, TileID{z, ((x % n) + n) % n, y})
			}
		}
	}
	return out
}

// tileOf returns the tile column and row holding a position at a zoom, clamped to the world.
func tileOf(lat, lng float64, z int) (x, y int) {
	n := float64(int(1) << z)
	lat = math.Max(-85.0511, math.Min(85.0511, lat))
	sin := math.Sin(lat * math.Pi / 180)
	fx := (lng + 180) / 360 * n
	fy := (0.5 - math.Log((1+sin)/(1-sin))/(4*math.Pi)) * n
	x = int(math.Floor(fx))
	y = int(math.Max(0, math.Min(n-1, math.Floor(fy))))
	return x, y
}

type warmJob struct {
	key    string
	tiles  []TileID
	ua     string
	getCfg func() config.MapsConfig
}

// warmer is the single slow worker that fills the cache around shared places.
type warmer struct {
	mu      sync.Mutex
	queue   []warmJob
	seen    map[string]time.Time
	running bool
	limiter *rate.Limiter
	// fetched counts the tiles the worker asked for (tests, admin overview).
	fetched int
}

// WarmArea queues the tiles around a position to be fetched into the cache, at WarmRatePerSecond. It does nothing unless
// area_cache is on, ignores an area it already warmed (or has queued) within cache_days, and drops the request when
// the queue is full. getCfg is read for every tile, so turning the setting off stops the work at once. It never blocks.
func (p *Proxy) WarmArea(getCfg func() config.MapsConfig, ua string, lat, lng float64) bool {
	cfg := getCfg()
	if !cfg.Enabled || !cfg.AreaCache || !finite(lat) || !finite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180 {
		return false
	}
	// The area is named by the tile it centres on at zoom 12 (about 10 km wide), so near-identical places share one job.
	cx, cy := tileOf(lat, lng, 12)
	key := hashKey("a", cfg.TileURL, strconv.Itoa(cx), strconv.Itoa(cy), strconv.Itoa(cfg.AreaRadiusKM), strconv.Itoa(cfg.AreaMaxZoom))
	w := p.warm()
	w.mu.Lock()
	defer w.mu.Unlock()
	ttl := time.Duration(cfg.CacheDays) * 24 * time.Hour
	if at, ok := w.seen[key]; ok && time.Since(at) < ttl {
		return false
	}
	if len(w.queue) >= maxWarmQueue {
		return false
	}
	if len(w.seen) >= warmSeenMax {
		w.seen = make(map[string]time.Time)
	}
	w.seen[key] = time.Now()
	w.queue = append(w.queue, warmJob{key: key, ua: ua, getCfg: getCfg,
		tiles: AreaTiles(lat, lng, float64(cfg.AreaRadiusKM), config.MapsAreaMinZoom, cfg.AreaMaxZoom)})
	if !w.running {
		w.running = true
		go p.runWarm(w)
	}
	return true
}

func (p *Proxy) warm() *warmer {
	p.warmOnce.Do(func() {
		per := p.warmRate
		if per <= 0 {
			per = WarmRatePerSecond
		}
		p.warmer = &warmer{seen: make(map[string]time.Time), limiter: rate.NewLimiter(rate.Limit(per), 1)}
	})
	return p.warmer
}

// runWarm works through the queue until it is empty.
func (p *Proxy) runWarm(w *warmer) {
	for {
		w.mu.Lock()
		if len(w.queue) == 0 {
			w.running = false
			w.mu.Unlock()
			return
		}
		job := w.queue[0]
		w.queue = w.queue[1:]
		w.mu.Unlock()
		p.warmJob(w, job)
	}
}

func (p *Proxy) warmJob(w *warmer, job warmJob) {
	for _, t := range job.tiles {
		cfg := job.getCfg()
		if !cfg.Enabled || !cfg.AreaCache {
			return
		}
		// Warmed areas may fill only part of the cache, so the tiles people look at are never pushed out by them.
		if size, _ := p.CacheSize(); float64(size) >= float64(int64(cfg.CacheMB)<<20)*areaCapShare {
			return
		}
		if p.hasFresh(cfg, t, time.Duration(cfg.CacheDays)*24*time.Hour) {
			continue
		}
		if err := w.limiter.Wait(context.Background()); err != nil {
			return
		}
		w.mu.Lock()
		w.fetched++
		w.mu.Unlock()
		_, _ = p.Tile(context.Background(), cfg, job.ua, t.Z, t.X, t.Y)
	}
}

// WarmedFetches reports how many tiles the area worker has asked the tile host for.
func (p *Proxy) WarmedFetches() int {
	w := p.warm()
	w.mu.Lock()
	defer w.mu.Unlock()
	return w.fetched
}

// WarmIdle reports whether no area is queued or being worked on.
func (p *Proxy) WarmIdle() bool {
	w := p.warm()
	w.mu.Lock()
	defer w.mu.Unlock()
	return !w.running && len(w.queue) == 0
}
