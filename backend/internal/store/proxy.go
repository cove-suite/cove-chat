package store

import (
	"time"

	"cove/backend/internal/models"
)

// Proxy methods on Store for db methods not directly accessed in store.go

func (s *Store) GetFile(id string) (*models.File, error) {
	return s.db.GetFile(id)
}

func (s *Store) UpdateFile(f *models.File) error {
	return s.db.SetFile(f)
}

// EachFileSize calls fn with the owner, size and upload time of every stored file.
func (s *Store) EachFileSize(fn func(owner string, size int64, at time.Time)) error {
	return s.db.EachFileSize(fn)
}
