package store

import "time"

// CountUnreadSince counts what a member whose read marker is at lastReadAt has not read in the chat.
func (s *Store) CountUnreadSince(userID, channelID string, lastReadAt time.Time) (int, error) {
	return s.db.CountUnreadSince(userID, channelID, lastReadAt)
}
