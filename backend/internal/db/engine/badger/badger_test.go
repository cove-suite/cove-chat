package badger_test

import (
	"bytes"
	"crypto/rand"
	"testing"

	"cove/backend/internal/db/engine"
	"cove/backend/internal/db/engine/badger"
	"cove/backend/internal/db/engine/enginetest"
)

func newEngine(t *testing.T) engine.Engine {
	dek := make([]byte, 32)
	_, _ = rand.Read(dek)
	e, err := badger.Open(t.TempDir(), dek)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = e.Close() })
	return e
}

func TestConformance(t *testing.T) { enginetest.Run(t, newEngine) }

// A portable backup (made on a Postgres install) restores into Badger.
func TestRestoresPortableBackup(t *testing.T) {
	src := newEngine(t)
	for _, k := range []string{"a", "b", "c"} {
		if err := src.Set([]byte(k), []byte("v"+k)); err != nil {
			t.Fatal(err)
		}
	}
	var buf bytes.Buffer
	if err := src.View(func(r engine.Reader) error { return engine.WritePortable(&buf, r) }); err != nil {
		t.Fatal(err)
	}
	dst := newEngine(t)
	if err := dst.Restore(bytes.NewReader(buf.Bytes())); err != nil {
		t.Fatal(err)
	}
	if v, err := dst.Get([]byte("b")); err != nil || string(v) != "vb" {
		t.Fatalf("got %q, %v", v, err)
	}
}

func TestPortableBackupDetectsDamage(t *testing.T) {
	src := newEngine(t)
	_ = src.Set([]byte("k"), []byte("value"))
	var buf bytes.Buffer
	if err := src.View(func(r engine.Reader) error { return engine.WritePortable(&buf, r) }); err != nil {
		t.Fatal(err)
	}
	b := buf.Bytes()
	b[len(engine.PortableMagic)+3] ^= 0xFF // flip a byte inside the key
	if err := newEngine(t).Restore(bytes.NewReader(b)); err == nil {
		t.Fatal("a damaged portable backup was accepted")
	}
}

// A read still running when the server shuts down gets an error; it used to bring the process down.
func TestScanOnAClosedDatabaseFailsWithoutPanic(t *testing.T) {
	e := newEngine(t)
	err := e.View(func(r engine.Reader) error {
		if err := e.Close(); err != nil {
			t.Fatal(err)
		}
		return r.Scan([]byte("a"), engine.ScanOpts{}, func(_, _ []byte) error { return nil })
	})
	if err == nil {
		t.Fatal("a scan of a closed database succeeded")
	}
}
