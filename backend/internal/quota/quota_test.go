package quota

import (
	"errors"
	"sync"
	"testing"
	"time"
)

type file struct {
	owner string
	size  int64
	at    time.Time
}

func guard(files *[]file, lim Limits) *Guard {
	return &Guard{
		Files: func(fn func(string, int64, time.Time)) error {
			for _, f := range *files {
				fn(f.owner, f.size, f.at)
			}
			return nil
		},
		Limits: func() Limits { return lim },
	}
}

func TestShares(t *testing.T) {
	now := time.Now()
	files := []file{{"a", 60, now.Add(-48 * time.Hour)}, {"a", 20, now.Add(-time.Hour)}, {"b", 10, now}}
	g := guard(&files, Limits{Total: 200, UserTotal: 100, UserDay: 30})
	for _, c := range []struct {
		owner string
		size  int64
		want  error
	}{
		{"a", 10, nil}, {"a", 11, ErrUserDay}, {"a", 21, ErrUserFull}, {"c", 30, nil}, {"c", 31, ErrUserDay},
	} {
		done, err := g.Reserve(c.owner, c.size, now)
		if !errors.Is(err, c.want) {
			t.Errorf("%s %d: got %v, want %v", c.owner, c.size, err, c.want)
		}
		if err == nil {
			done(false)
		}
	}
	g = guard(&files, Limits{Total: 100})
	if _, err := g.Reserve("c", 11, now); !errors.Is(err, ErrServerFull) {
		t.Errorf("server share: %v", err)
	}
	// Deleting a file helps at once, although the count is still fresh.
	files = files[1:]
	if _, err := g.Reserve("c", 11, now); err != nil {
		t.Errorf("after a deletion: %v", err)
	}
}

// Uploads that run side by side cannot all pass on the same free space.
func TestParallelUploadsShareTheSpace(t *testing.T) {
	var files []file
	g := guard(&files, Limits{Total: 100})
	var wg sync.WaitGroup
	var mu sync.Mutex
	passed := 0
	for range 50 {
		wg.Go(func() {
			if _, err := g.Reserve("a", 10, time.Now()); err == nil {
				mu.Lock()
				passed++
				mu.Unlock()
			}
		})
	}
	wg.Wait()
	if passed != 10 {
		t.Fatalf("%d uploads of 10 fit in 100", passed)
	}
}

func TestDiskFloorAndNotices(t *testing.T) {
	var files []file
	free := int64(100)
	got := make(chan Notice, 9)
	g := guard(&files, Limits{Total: 100, MinFree: 50})
	g.Free = func() (int64, bool) { return free, true }
	g.Notify = func(n Notice, _, _ int64) { got <- n }
	store := func(size int64) error {
		done, err := g.Reserve("a", size, time.Now())
		if err == nil {
			done(true)
		}
		return err
	}
	if err := store(51); !errors.Is(err, ErrDiskLow) {
		t.Fatalf("disk floor: %v", err)
	}
	_ = store(51)
	free = 1000
	for range 9 {
		if err := store(10); err != nil {
			t.Fatal(err)
		}
	}
	seen := map[Notice]int{<-got: 1}
	seen[<-got]++
	time.Sleep(20 * time.Millisecond)
	if len(got) != 0 || seen[NoticeAlmostFull] != 1 || seen[NoticeDiskLow] != 1 {
		t.Fatalf("notices: %v and %d more", seen, len(got))
	}
}

func TestFreeSpace(t *testing.T) {
	if n, ok := FreeSpace(t.TempDir()); !ok || n <= 0 {
		t.Fatalf("got %d, %v", n, ok)
	}
}
