package db

import (
	"errors"
	"time"

	"cove/backend/internal/db/engine"
)

// Who was removed from the open room, and until when they cannot come back: srb:{user_id}. It is in the database so
// that every node of a cluster sees it. A record outlives its time until the next removal of the same person, or the account.

const prefixServerRoomBan = "srb:"

type serverRoomBan struct {
	Until time.Time `json:"x"`
}

// SetServerRoomBan keeps userID out of the open room until the given time.
func (d *DB) SetServerRoomBan(userID string, until time.Time) error {
	return d.set(prefixServerRoomBan+userID, serverRoomBan{Until: until.UTC()})
}

// DeleteServerRoomBan forgets the person's removal.
func (d *DB) DeleteServerRoomBan(userID string) error {
	return d.eng.Update(func(txn engine.Txn) error { return txn.Delete([]byte(prefixServerRoomBan + userID)) })
}

// ServerRoomBanned reports whether userID is kept out of the open room now.
func (d *DB) ServerRoomBanned(userID string, now time.Time) (bool, error) {
	var b serverRoomBan
	err := d.get(prefixServerRoomBan+userID, &b)
	if errors.Is(err, ErrNotFound) {
		return false, nil
	}
	return err == nil && now.Before(b.Until), err
}
