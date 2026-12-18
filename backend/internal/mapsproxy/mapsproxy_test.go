package mapsproxy

import (
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestValidTile(t *testing.T) {
	for _, c := range []struct {
		z, x, y int
		ok      bool
	}{
		{0, 0, 0, true}, {0, 1, 0, false}, {1, 1, 1, true}, {1, 2, 0, false}, {19, 524287, 524287, true}, {19, 524288, 0, false},
		{20, 0, 0, false}, {-1, 0, 0, false}, {3, -1, 0, false}, {3, 0, -1, false},
	} {
		if got := ValidTile(c.z, c.x, c.y); got != c.ok {
			t.Errorf("ValidTile(%d,%d,%d) = %v, want %v", c.z, c.x, c.y, got, c.ok)
		}
	}
}

func TestUserAgent(t *testing.T) {
	if got := UserAgent("1.2.3", "chat.example.org"); got != "CoveChat/1.2.3 (+https://chat.example.org)" {
		t.Fatalf("UserAgent = %q", got)
	}
}

func TestDiskCacheEvictsLeastRecentlyUsedAndExpires(t *testing.T) {
	dir := t.TempDir()
	p := New(dir)
	path := func(n string) string { return filepath.Join(dir, "x", n+".png") }
	data := []byte("0123456789") // 10 bytes per tile, cap of 25: two fit, the third evicts

	p.storeTile(path("a"), data, 25)
	p.storeTile(path("b"), data, 25)
	// Using a makes b the least recently used.
	if _, fresh := p.readTile(path("a"), time.Hour); !fresh {
		t.Fatal("a fresh tile read as stale")
	}
	p.storeTile(path("c"), data, 25)
	if _, err := os.Stat(path("b")); !os.IsNotExist(err) {
		t.Fatalf("the least recently used tile survived: %v", err)
	}
	for _, n := range []string{"a", "c"} {
		if _, err := os.Stat(path(n)); err != nil {
			t.Fatalf("tile %s was evicted: %v", n, err)
		}
	}
	if size, files := p.CacheSize(); size != 20 || files != 2 {
		t.Fatalf("cache = %d bytes in %d files", size, files)
	}

	// A new proxy over the same directory rebuilds its index from disk, so the cap still holds after a restart.
	q := New(dir)
	if size, files := q.CacheSize(); size != 20 || files != 2 {
		t.Fatalf("reloaded cache = %d bytes in %d files", size, files)
	}
	q.storeTile(path("d"), data, 25)
	if _, files := q.CacheSize(); files != 2 {
		t.Fatalf("after a restart the cap was not applied: %d files", files)
	}

	// An old tile is returned as stale (so it can serve while the host is down) but is not fresh.
	old := time.Now().Add(-48 * time.Hour)
	if err := os.Chtimes(path("d"), old, old); err != nil {
		t.Fatal(err)
	}
	r := New(dir)
	got, fresh := r.readTile(path("d"), 24*time.Hour)
	if fresh || string(got) != string(data) {
		t.Fatalf("expired tile: fresh=%v data=%q", fresh, got)
	}
}
