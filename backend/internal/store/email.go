package store

import (
	"time"

	"cove/backend/internal/models"
)

// EmailRecord returns the user's email alert record, or db.ErrNotFound.
func (s *Store) EmailRecord(userID string) (*models.EmailRecord, error) {
	return s.db.GetEmailRecord(userID)
}

// PutEmailRecord stores a record, replacing the user's.
func (s *Store) PutEmailRecord(r *models.EmailRecord) error { return s.db.PutEmailRecord(r) }

// UpdateEmailRecord changes a record in one transaction and returns it.
func (s *Store) UpdateEmailRecord(userID string, fn func(r *models.EmailRecord) error) (*models.EmailRecord, error) {
	return s.db.UpdateEmailRecord(userID, fn)
}

// DeleteEmailRecord removes the user's address.
func (s *Store) DeleteEmailRecord(userID string) error { return s.db.DeleteEmailRecord(userID) }

// EmailUsers lists the accounts that have a record.
func (s *Store) EmailUsers() ([]string, error) { return s.db.EmailUsers() }

// EmailServerState returns the sealed mail password and the last test.
func (s *Store) EmailServerState() (models.EmailServerState, error) { return s.db.EmailServerState() }

// PutEmailServerState replaces it.
func (s *Store) PutEmailServerState(st models.EmailServerState) error {
	return s.db.PutEmailServerState(st)
}

// UpdateEmailServerState changes it in one transaction.
func (s *Store) UpdateEmailServerState(fn func(st *models.EmailServerState)) error {
	return s.db.UpdateEmailServerState(fn)
}

// TakeEmailSlot counts one mail against a limit and reports whether there was room.
func (s *Store) TakeEmailSlot(key string, limit int, window time.Duration, now time.Time) (bool, error) {
	return s.db.TakeEmailSlot(key, limit, window, now)
}

// SweepEmailQuota drops unused limit counters.
func (s *Store) SweepEmailQuota(now time.Time) error { return s.db.SweepEmailQuota(now) }

// ActiveMemberships lists the chats the user is in now, with their own marks in each.
func (s *Store) ActiveMemberships(userID string) ([]*models.UserChannel, error) {
	return s.db.ListActiveMemberships(userID)
}

// ScanMessagesSince calls fn for the channel's messages sent after since, oldest first, until fn returns false.
func (s *Store) ScanMessagesSince(channelID string, since time.Time, fn func(m *models.Message) bool) error {
	return s.db.ScanMessagesSince(channelID, since, fn)
}
