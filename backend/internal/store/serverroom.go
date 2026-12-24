package store

import "time"

// SetServerRoomBan keeps userID out of the open room until the given time.
func (s *Store) SetServerRoomBan(userID string, until time.Time) error {
	return s.db.SetServerRoomBan(userID, until)
}

// ServerRoomBanned reports whether userID is kept out of the open room now.
func (s *Store) ServerRoomBanned(userID string, now time.Time) (bool, error) {
	return s.db.ServerRoomBanned(userID, now)
}
