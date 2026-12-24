package db

import (
	"encoding/json"
	"errors"

	"cove/backend/internal/db/engine"
	"cove/backend/internal/models"
)

// Chat folders are one record per user, fo:{user_id}, so the version check and the write are one transaction. The list
// itself is sealed by the caller (see internal/store); this layer only sees the version and the sealed bytes.

const prefixFolders = "fo:"

// FolderRecord is what is stored for one user's chat folders. The zero value means the user never saved any.
type FolderRecord struct {
	Version int64  `json:"version"`
	Sealed  []byte `json:"sealed"`
}

// GetFolderRecord returns the user's folder record.
func (d *DB) GetFolderRecord(userID string) (FolderRecord, error) {
	var rec FolderRecord
	if err := d.get(prefixFolders+userID, &rec); err != nil && !errors.Is(err, ErrNotFound) {
		return FolderRecord{}, err
	}
	return rec, nil
}

// PutFolderRecord replaces the user's folders when version is still the stored one, and returns the record stored
// afterwards: the new one, or with ok false the current one.
func (d *DB) PutFolderRecord(userID string, version int64, sealed []byte) (rec FolderRecord, ok bool, err error) {
	key := []byte(prefixFolders + userID)
	err = d.eng.Update(func(txn engine.Txn) error {
		rec, ok = FolderRecord{}, false // the transaction may be retried
		val, gerr := txn.Get(key)
		switch {
		case gerr == nil:
			if err := json.Unmarshal(val, &rec); err != nil {
				return err
			}
		case !errors.Is(gerr, engine.ErrNotFound):
			return gerr
		}
		if rec.Version != version {
			return nil
		}
		rec, ok = FolderRecord{Version: version + 1, Sealed: sealed}, true
		data, merr := json.Marshal(rec)
		if merr != nil {
			return merr
		}
		return txn.Set(key, data)
	})
	if err != nil {
		return FolderRecord{}, false, err
	}
	return rec, ok, nil
}

// DeleteUserFolders removes the user's folders (an account being deleted).
func (d *DB) DeleteUserFolders(userID string) error {
	return d.eng.Delete([]byte(prefixFolders + userID))
}

// ActiveChannelIDs returns the ids of the channels the user is an active member of.
func (d *DB) ActiveChannelIDs(userID string) (map[string]bool, error) {
	prefix := prefixUserChannel + userID + ":"
	ids := make(map[string]bool)
	err := scanAs(d.eng, prefix, engine.ScanOpts{}, func(key string, uc *models.UserChannel) (bool, error) {
		if uc.Status == models.StatusActive {
			ids[uc.ChannelID] = true
		}
		return true, nil
	})
	return ids, err
}
