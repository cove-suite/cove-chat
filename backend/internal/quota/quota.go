// Package quota keeps uploaded files inside the space the operator gives them: a share for the whole server, a share
// per account, a daily share per account, and free space that always stays on the disk.
package quota

import (
	"errors"
	"sync"
	"time"
)

// Why a file is refused.
var (
	ErrServerFull = errors.New("quota: the server's upload space is used up")
	ErrDiskLow    = errors.New("quota: the disk is almost full")
	ErrUserFull   = errors.New("quota: the account's upload space is used up")
	ErrUserDay    = errors.New("quota: the account uploaded too much today")
)

// Limits are the shares in bytes. Zero means no limit.
type Limits struct {
	Total, UserTotal, UserDay, MinFree int64
}

// Notice says what admins should hear about.
type Notice int

const (
	// NoticeAlmostFull: uploads passed WarnPercent of the server's share.
	NoticeAlmostFull Notice = iota
	// NoticeDiskLow: uploads are paused because the disk is almost full.
	NoticeDiskLow
)

const (
	// WarnPercent is how full the server's share is when admins are told.
	WarnPercent = 80
	// rearmPercent is where it must fall back to before they are told again.
	rearmPercent = 70
	// day is the rolling window of the daily share.
	day = 24 * time.Hour
	// fresh is how long a count of the stored files is reused. A refusal always counts again first, so deleting files
	// helps at once.
	fresh = 30 * time.Second
)

// Guard decides whether a file still fits. The database's file records are the truth; Guard only caches their sum.
type Guard struct {
	// Files calls fn for every stored file.
	Files func(fn func(owner string, size int64, at time.Time)) error
	// Limits returns the limits in force now.
	Limits func() Limits
	// Free returns the free bytes of the disk that holds the files; ok is false when there is no such disk (S3).
	Free func() (free int64, ok bool)
	// Notify, when set, is called at most once per event, on its own goroutine.
	Notify func(n Notice, used, limit int64)

	mu       sync.Mutex
	countAt  time.Time
	stored   int64
	users    map[string]usage
	pending  int64
	inFlight map[string]int64
	told     [2]bool
}

type usage struct{ total, day int64 }

// Reserve holds size bytes for a file owner is about to store. Call done once it is stored or has failed.
func (g *Guard) Reserve(owner string, size int64, now time.Time) (done func(stored bool), err error) {
	if g == nil {
		return func(bool) {}, nil
	}
	lim := g.Limits()
	if lim == (Limits{}) {
		return func(bool) {}, nil
	}
	g.mu.Lock()
	defer g.mu.Unlock()
	if age := now.Sub(g.countAt); g.users == nil || age > fresh || age < 0 {
		if err := g.count(now); err != nil {
			return nil, err
		}
	} else if g.check(lim, owner, size) != nil {
		if err := g.count(now); err != nil {
			return nil, err
		}
	}
	if err := g.check(lim, owner, size); err != nil {
		if errors.Is(err, ErrDiskLow) {
			g.tell(NoticeDiskLow, 0, lim.MinFree)
		}
		return nil, err
	}
	g.told[NoticeDiskLow] = false
	g.pending += size
	if g.inFlight == nil {
		g.inFlight = map[string]int64{}
	}
	g.inFlight[owner] += size

	var once sync.Once
	return func(stored bool) {
		once.Do(func() { g.finish(owner, size, stored, lim) })
	}, nil
}

func (g *Guard) finish(owner string, size int64, stored bool, lim Limits) {
	g.mu.Lock()
	defer g.mu.Unlock()
	g.pending -= size
	if g.inFlight[owner] -= size; g.inFlight[owner] <= 0 {
		delete(g.inFlight, owner)
	}
	if !stored {
		return
	}
	g.stored += size
	u := g.users[owner]
	g.users[owner] = usage{total: u.total + size, day: u.day + size}
	if lim.Total <= 0 {
		return
	}
	switch percent := g.stored * 100 / lim.Total; {
	case percent >= WarnPercent:
		g.tell(NoticeAlmostFull, g.stored, lim.Total)
	case percent < rearmPercent:
		g.told[NoticeAlmostFull] = false
	}
}

func (g *Guard) tell(n Notice, used, limit int64) {
	if g.told[n] || g.Notify == nil {
		return
	}
	g.told[n] = true
	go g.Notify(n, used, limit)
}

func (g *Guard) check(lim Limits, owner string, size int64) error {
	over := func(limit, used int64) bool { return limit > 0 && used+size > limit }
	u, waiting := g.users[owner], g.inFlight[owner]
	switch {
	case over(lim.UserTotal, u.total+waiting):
		return ErrUserFull
	case over(lim.UserDay, u.day+waiting):
		return ErrUserDay
	case over(lim.Total, g.stored+g.pending):
		return ErrServerFull
	}
	if lim.MinFree > 0 && g.Free != nil {
		if free, ok := g.Free(); ok && free-g.pending-size < lim.MinFree {
			return ErrDiskLow
		}
	}
	return nil
}

func (g *Guard) count(now time.Time) error {
	users, total, since := map[string]usage{}, int64(0), now.Add(-day)
	err := g.Files(func(owner string, size int64, at time.Time) {
		total += size
		u := users[owner]
		u.total += size
		if at.After(since) {
			u.day += size
		}
		users[owner] = u
	})
	if err != nil {
		return err
	}
	g.users, g.stored, g.countAt = users, total, now
	return nil
}
