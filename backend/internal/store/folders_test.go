package store

import (
	"bytes"
	"testing"

	"cove/backend/internal/crypto"
	"cove/backend/internal/db/dbtest"
	"cove/backend/internal/models"
)

func TestFoldersAreSealedPerUser(t *testing.T) {
	t.Parallel()
	kek := crypto.DeriveKEK("folders-test")
	d := dbtest.Open(t, t.TempDir(), kek)
	t.Cleanup(func() { _ = d.Close() })
	s := New(d)

	_, ok, err := s.PutFolders("u1", kek, 0, []models.Folder{{ID: "a", Name: "Private name", Icon: "home"}})
	if err != nil || !ok {
		t.Fatalf("put: %v %v", ok, err)
	}
	rec, err := d.GetFolderRecord("u1")
	if err != nil || len(rec.Sealed) == 0 || bytes.Contains(rec.Sealed, []byte("Private name")) {
		t.Fatalf("stored record is not sealed: %v %s", err, rec.Sealed)
	}
	if _, err := s.openFolders("u2", kek, rec); err == nil {
		t.Fatal("another user's key opened the record")
	}
	if _, err := s.openFolders("u1", crypto.DeriveKEK("other"), rec); err == nil {
		t.Fatal("another server key opened the record")
	}
	got, err := s.GetFolders("u1", kek)
	if err != nil || got.Version != 1 || got.Folders[0].Name != "Private name" {
		t.Fatalf("read back = %+v, %v", got, err)
	}
}
