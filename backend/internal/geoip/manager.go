package geoip

import (
	"compress/gzip"
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"cove/backend/internal/logger"
)

// Modes of the built-in location database ([sessions] geoip).
const (
	ModeOff     = "off"
	ModeCountry = "country"
	ModeCity    = "city"
)

// ValidMode reports whether mode is one of the three accepted values.
func ValidMode(mode string) bool { return mode == ModeOff || mode == ModeCountry || mode == ModeCity }

// AttributionName is the credit the DB-IP Lite licence (CC BY 4.0) asks to be shown wherever the data is used.
const AttributionName = "DB-IP"

// AttributionURL is where the credit links to.
const AttributionURL = "https://db-ip.com"

const (
	// DefaultBaseURL hosts the monthly DB-IP Lite files (dbip-country-lite-YYYY-MM.mmdb.gz, dbip-city-lite-...).
	DefaultBaseURL = "https://download.db-ip.com/free"
	// refreshAfter is how old the local file may get; DB-IP publishes a new one every month.
	refreshAfter = 30 * 24 * time.Hour
	// checkEvery is how often the running server looks at the file's age.
	checkEvery = 12 * time.Hour
	// maxUnpacked caps the unpacked size so a bad response cannot fill the disk (the city file is about 130 MB).
	maxUnpacked = 600 << 20
)

// Manager is a Resolver backed by the DB-IP Lite database in the data directory. It downloads the file in the
// background, refreshes it monthly and switches between "off", "country" and "city" while the server runs. Lookups
// only ever read the local file; no address leaves the server.
type Manager struct {
	dir     string
	baseURL string
	client  *http.Client
	now     func() time.Time

	mu      sync.RWMutex
	current *MaxMind
	mode    string
	cancel  context.CancelFunc // stops the background loop of the current mode
	wg      sync.WaitGroup
	fetchMu sync.Mutex // one download at a time
}

// ManagerOption customises a Manager (used by tests).
type ManagerOption func(*Manager)

// WithBaseURL replaces the download host.
func WithBaseURL(u string) ManagerOption {
	return func(m *Manager) { m.baseURL = strings.TrimRight(u, "/") }
}

// WithHTTPClient replaces the HTTP client.
func WithHTTPClient(c *http.Client) ManagerOption { return func(m *Manager) { m.client = c } }

// WithClock replaces the clock used to build the monthly file name.
func WithClock(now func() time.Time) ManagerOption { return func(m *Manager) { m.now = now } }

// NewManager keeps its database files in dir (created on demand). Nothing is read or downloaded until SetMode.
func NewManager(dir string, opts ...ManagerOption) *Manager {
	m := &Manager{
		dir:     dir,
		baseURL: DefaultBaseURL,
		client:  &http.Client{Timeout: 15 * time.Minute},
		now:     time.Now,
		mode:    ModeOff,
	}
	for _, o := range opts {
		o(m)
	}
	return m
}

func fileName(mode string) string { return "dbip-" + mode + "-lite.mmdb" }

// Path is where the database of mode lives.
func (m *Manager) Path(mode string) string { return filepath.Join(m.dir, fileName(mode)) }

// Mode is the active mode.
func (m *Manager) Mode() string {
	m.mu.RLock()
	defer m.mu.RUnlock()
	return m.mode
}

// Lookup returns the location of ip from the local database, or an empty Location when none is loaded.
func (m *Manager) Lookup(ip string) Location {
	m.mu.RLock()
	defer m.mu.RUnlock()
	if m.current == nil {
		return Location{}
	}
	return m.current.Lookup(ip)
}

// Attribution is "DB-IP" while the built-in database is loaded and "" otherwise.
func (m *Manager) Attribution() string {
	m.mu.RLock()
	defer m.mu.RUnlock()
	if m.current == nil {
		return ""
	}
	return AttributionName
}

// SetMode switches the database. "off" unloads it. "country" and "city" load the local file at once when there is
// one (so lookups work immediately after a restart) and fetch or refresh it in the background; the call itself never
// waits for the network. An unknown mode is ignored.
func (m *Manager) SetMode(mode string) {
	if !ValidMode(mode) {
		return
	}
	m.mu.Lock()
	if mode == m.mode && (mode == ModeOff || m.cancel != nil) {
		m.mu.Unlock()
		return
	}
	if m.cancel != nil {
		m.cancel()
		m.cancel = nil
	}
	old := m.current
	m.current = nil
	m.mode = mode
	var ctx context.Context
	if mode != ModeOff {
		ctx, m.cancel = context.WithCancel(context.Background())
	}
	m.mu.Unlock()
	if old != nil {
		_ = old.Close()
	}
	if mode == ModeOff {
		return
	}
	if r, err := Open(m.Path(mode)); err == nil {
		m.install(mode, r)
	}
	m.wg.Add(1)
	go func() {
		defer m.wg.Done()
		m.loop(ctx, mode)
	}()
}

// install makes r the active database if mode is still the active one.
func (m *Manager) install(mode string, r *MaxMind) {
	m.mu.Lock()
	if m.mode != mode {
		m.mu.Unlock()
		_ = r.Close()
		return
	}
	old := m.current
	m.current = r
	m.mu.Unlock()
	if old != nil {
		_ = old.Close()
	}
}

// Close stops the background work and releases the database.
func (m *Manager) Close() error {
	m.mu.Lock()
	if m.cancel != nil {
		m.cancel()
		m.cancel = nil
	}
	old := m.current
	m.current = nil
	m.mode = ModeOff
	m.mu.Unlock()
	m.wg.Wait()
	if old != nil {
		return old.Close()
	}
	return nil
}

// stale reports whether the file of mode is missing or older than a month.
func (m *Manager) stale(mode string) bool {
	st, err := os.Stat(m.Path(mode))
	return err != nil || m.now().Sub(st.ModTime()) > refreshAfter
}

func (m *Manager) loop(ctx context.Context, mode string) {
	for {
		if m.stale(mode) {
			if err := m.Refresh(ctx, mode); err != nil && ctx.Err() == nil {
				logger.Warnf("GeoIP: could not download the %s database: %v (will retry later)", mode, err)
			}
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(checkEvery):
		}
	}
}

// Refresh downloads the current month's file for mode (or the previous month's while the new one is not published
// yet), checks that it opens as a database of the right kind and only then swaps it in. On any failure the old file
// and the loaded database stay untouched.
func (m *Manager) Refresh(ctx context.Context, mode string) error {
	if mode != ModeCountry && mode != ModeCity {
		return fmt.Errorf("geoip: no database for mode %q", mode)
	}
	m.fetchMu.Lock()
	defer m.fetchMu.Unlock()
	if err := os.MkdirAll(m.dir, 0o750); err != nil {
		return err
	}
	now := m.now().UTC()
	var firstErr error
	for _, t := range []time.Time{now, now.AddDate(0, -1, 0)} {
		url := fmt.Sprintf("%s/dbip-%s-lite-%s.mmdb.gz", m.baseURL, mode, t.Format("2006-01"))
		tmp, err := m.download(ctx, url, mode)
		if err == nil {
			return m.swap(mode, tmp)
		}
		if firstErr == nil {
			firstErr = err
		}
		if ctx.Err() != nil {
			return ctx.Err()
		}
	}
	return firstErr
}

var errNotFound = errors.New("not published yet")

// download fetches url into a temporary file next to the final one and validates it. The caller owns the file.
func (m *Manager) download(ctx context.Context, url, mode string) (string, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return "", err
	}
	req.Header.Set("User-Agent", "Cove-server")
	resp, err := m.client.Do(req)
	if err != nil {
		return "", err
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode == http.StatusNotFound {
		return "", fmt.Errorf("%s: %w", url, errNotFound)
	}
	if resp.StatusCode != http.StatusOK {
		return "", fmt.Errorf("%s: HTTP %d", url, resp.StatusCode)
	}
	zr, err := gzip.NewReader(resp.Body)
	if err != nil {
		return "", fmt.Errorf("not a gzip file: %w", err)
	}
	defer func() { _ = zr.Close() }()

	f, err := os.CreateTemp(m.dir, fileName(mode)+".*.tmp")
	if err != nil {
		return "", err
	}
	tmp := f.Name()
	n, copyErr := io.Copy(f, io.LimitReader(zr, maxUnpacked+1))
	closeErr := f.Close()
	switch {
	case copyErr != nil:
		err = copyErr
	case closeErr != nil:
		err = closeErr
	case n > maxUnpacked:
		err = errors.New("database is larger than expected")
	default:
		err = validate(tmp, mode)
	}
	if err != nil {
		_ = os.Remove(tmp)
		return "", err
	}
	return tmp, nil
}

// validate checks that path opens as a MMDB of the kind mode asks for.
func validate(path, mode string) error {
	r, err := Open(path)
	if err != nil {
		return err
	}
	defer func() { _ = r.Close() }()
	if want := mode == ModeCountry; want != r.country {
		return fmt.Errorf("geoip: downloaded file is a %q database, not a %s one", r.DatabaseType(), mode)
	}
	return nil
}

// swap replaces the file of mode with tmp and loads it. Windows cannot rename over an open file, so the old reader
// is closed first and reopened if the rename fails.
func (m *Manager) swap(mode, tmp string) error {
	final := m.Path(mode)
	m.mu.Lock()
	if m.mode != mode {
		m.mu.Unlock()
		_ = os.Remove(tmp)
		return nil
	}
	old := m.current
	m.current = nil
	if old != nil {
		_ = old.Close()
	}
	renameErr := os.Rename(tmp, final)
	if renameErr != nil {
		_ = os.Remove(tmp)
	}
	r, openErr := Open(final)
	if openErr == nil {
		m.current = r
	}
	m.mu.Unlock()
	if renameErr != nil {
		return renameErr
	}
	return openErr
}
