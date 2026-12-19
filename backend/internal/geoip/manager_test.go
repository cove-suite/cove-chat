package geoip

import (
	"bytes"
	"compress/gzip"
	"context"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"sync/atomic"
	"testing"
	"time"

	"github.com/maxmind/mmdbwriter"
	"github.com/maxmind/mmdbwriter/mmdbtype"
)

// buildDB writes a tiny database: 81.2.69.0/24 is Tehran, Iran (country-only databases drop the city).
func buildDB(t *testing.T, dbType string, withCity bool) []byte {
	t.Helper()
	w, err := mmdbwriter.New(mmdbwriter.Options{DatabaseType: dbType, RecordSize: 24, IPVersion: 6})
	if err != nil {
		t.Fatal(err)
	}
	rec := mmdbtype.Map{
		"country": mmdbtype.Map{"iso_code": mmdbtype.String("IR"), "names": mmdbtype.Map{"en": mmdbtype.String("Iran")}},
	}
	if withCity {
		rec["city"] = mmdbtype.Map{"names": mmdbtype.Map{"en": mmdbtype.String("Tehran")}}
	}
	_, n, _ := net.ParseCIDR("81.2.69.0/24")
	if err := w.Insert(n, rec); err != nil {
		t.Fatal(err)
	}
	var buf bytes.Buffer
	if _, err := w.WriteTo(&buf); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

func gz(t *testing.T, b []byte) []byte {
	t.Helper()
	var buf bytes.Buffer
	zw := gzip.NewWriter(&buf)
	_, _ = zw.Write(b)
	_ = zw.Close()
	return buf.Bytes()
}

func writeDB(t *testing.T, dbType string, withCity bool) string {
	t.Helper()
	p := filepath.Join(t.TempDir(), "x.mmdb")
	if err := os.WriteFile(p, buildDB(t, dbType, withCity), 0o600); err != nil {
		t.Fatal(err)
	}
	return p
}

func TestResolverCountryAndCityDatabases(t *testing.T) {
	city, err := Open(writeDB(t, "DBIP-City-Lite", true))
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = city.Close() }()
	if got := city.Lookup("81.2.69.10"); got != (Location{City: "Tehran", Country: "Iran"}) {
		t.Fatalf("city db: %+v", got)
	}

	country, err := Open(writeDB(t, "DBIP-Country-Lite", false))
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = country.Close() }()
	if got := country.Lookup("81.2.69.10"); got != (Location{Country: "Iran"}) {
		t.Fatalf("country db: %+v", got)
	}

	for _, ip := range []string{"", "nonsense", "127.0.0.1", "10.1.2.3", "192.168.1.1", "::1", "8.8.8.8"} {
		if got := country.Lookup(ip); got != (Location{}) {
			t.Fatalf("%q should have no location, got %+v", ip, got)
		}
	}
}

// fakeHost serves dbip-<kind>-lite-<month>.mmdb.gz for the months in files; anything else is 404.
func fakeHost(t *testing.T, files map[string][]byte, hits *atomic.Int32) *httptest.Server {
	t.Helper()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hits.Add(1)
		b, ok := files[r.URL.Path]
		if !ok {
			http.NotFound(w, r)
			return
		}
		_, _ = w.Write(b)
	}))
	t.Cleanup(srv.Close)
	return srv
}

var fixedNow = func() time.Time { return time.Date(2026, 12, 19, 10, 0, 0, 0, time.UTC) }

func TestManagerDownloadsAndSwapsInAGoodFile(t *testing.T) {
	var hits atomic.Int32
	srv := fakeHost(t, map[string][]byte{
		"/dbip-country-lite-2026-12.mmdb.gz": gz(t, buildDB(t, "DBIP-Country-Lite", false)),
	}, &hits)
	m := NewManager(t.TempDir(), WithBaseURL(srv.URL), WithClock(fixedNow))
	defer func() { _ = m.Close() }()
	m.SetMode(ModeCountry)
	deadline := time.Now().Add(5 * time.Second)
	for m.Lookup("81.2.69.10").Country == "" && time.Now().Before(deadline) {
		time.Sleep(10 * time.Millisecond)
	}
	if got := m.Lookup("81.2.69.10"); got != (Location{Country: "Iran"}) {
		t.Fatalf("after download: %+v", got)
	}
	if m.Attribution() != "DB-IP" {
		t.Fatal("attribution missing while the database is loaded")
	}
	if _, err := os.Stat(m.Path(ModeCountry)); err != nil {
		t.Fatal(err)
	}
	if left, _ := filepath.Glob(filepath.Join(m.dir, "*.tmp")); len(left) != 0 {
		t.Fatalf("temporary files left behind: %v", left)
	}
}

func TestManagerFallsBackToPreviousMonth(t *testing.T) {
	var hits atomic.Int32
	srv := fakeHost(t, map[string][]byte{
		"/dbip-country-lite-2026-11.mmdb.gz": gz(t, buildDB(t, "DBIP-Country-Lite", false)),
	}, &hits)
	m := NewManager(t.TempDir(), WithBaseURL(srv.URL), WithClock(fixedNow))
	defer func() { _ = m.Close() }()
	m.SetMode(ModeOff)
	m.mu.Lock()
	m.mode = ModeCountry
	m.mu.Unlock()
	if err := m.Refresh(context.Background(), ModeCountry); err != nil {
		t.Fatal(err)
	}
	if m.Lookup("81.2.69.10").Country != "Iran" {
		t.Fatal("previous month's file was not used")
	}
}

func TestManagerKeepsTheOldFileWhenTheDownloadFails(t *testing.T) {
	good := gz(t, buildDB(t, "DBIP-Country-Lite", false))
	var hits atomic.Int32
	files := map[string][]byte{"/dbip-country-lite-2026-12.mmdb.gz": good}
	srv := fakeHost(t, files, &hits)
	m := NewManager(t.TempDir(), WithBaseURL(srv.URL), WithClock(fixedNow))
	defer func() { _ = m.Close() }()
	m.SetMode(ModeCountry)
	deadline := time.Now().Add(5 * time.Second)
	for m.Lookup("81.2.69.10").Country == "" && time.Now().Before(deadline) {
		time.Sleep(10 * time.Millisecond)
	}
	before, _ := os.ReadFile(m.Path(ModeCountry))

	bad := map[string][]byte{
		"not gzip":       []byte("<html>oops</html>"),
		"gzip not mmdb":  gz(t, []byte("this is not a database")),
		"wrong kind":     gz(t, buildDB(t, "DBIP-City-Lite", true)),
		"truncated gzip": good[:len(good)/2],
	}
	for name, body := range bad {
		files["/dbip-country-lite-2026-12.mmdb.gz"] = body
		if err := m.Refresh(context.Background(), ModeCountry); err == nil {
			t.Fatalf("%s: expected an error", name)
		}
		after, _ := os.ReadFile(m.Path(ModeCountry))
		if !bytes.Equal(before, after) {
			t.Fatalf("%s: the old file changed", name)
		}
		if m.Lookup("81.2.69.10").Country != "Iran" {
			t.Fatalf("%s: lookups stopped working", name)
		}
	}

	// A host that is down entirely.
	srv.Close()
	if err := m.Refresh(context.Background(), ModeCountry); err == nil {
		t.Fatal("network failure should be reported")
	}
	if m.Lookup("81.2.69.10").Country != "Iran" {
		t.Fatal("network failure dropped the database")
	}
	if left, _ := filepath.Glob(filepath.Join(m.dir, "*.tmp")); len(left) != 0 {
		t.Fatalf("temporary files left behind: %v", left)
	}
}

func TestManagerModesAndExistingFile(t *testing.T) {
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, fileName(ModeCity)), buildDB(t, "DBIP-City-Lite", true), 0o600); err != nil {
		t.Fatal(err)
	}
	var hits atomic.Int32
	srv := fakeHost(t, nil, &hits) // every download is a 404
	m := NewManager(dir, WithBaseURL(srv.URL), WithClock(time.Now))
	defer func() { _ = m.Close() }()

	m.SetMode(ModeCity)
	// A fresh local file is used immediately and without any download.
	if got := m.Lookup("81.2.69.10"); got != (Location{City: "Tehran", Country: "Iran"}) {
		t.Fatalf("city: %+v", got)
	}
	time.Sleep(50 * time.Millisecond)
	if hits.Load() != 0 {
		t.Fatal("a fresh file must not be downloaded again")
	}

	m.SetMode("bogus")
	if m.Mode() != ModeCity {
		t.Fatal("an unknown mode must be ignored")
	}
	m.SetMode(ModeOff)
	if m.Lookup("81.2.69.10") != (Location{}) || m.Attribution() != "" {
		t.Fatal("off must unload the database and drop the credit")
	}
}

func TestValidMode(t *testing.T) {
	for _, ok := range []string{"off", "country", "city"} {
		if !ValidMode(ok) {
			t.Fatalf("%s should be valid", ok)
		}
	}
	for _, bad := range []string{"", "City", "on", "region"} {
		if ValidMode(bad) {
			t.Fatalf("%q should be invalid", bad)
		}
	}
}
