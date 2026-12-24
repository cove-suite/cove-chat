package db

import (
	"encoding/json"
	"errors"
	"strings"
	"time"

	"cove/backend/internal/db/engine"
	"cove/backend/internal/models"
)

// Email alerts are stored as
//
//	emu:{user_id}   the person's address (sealed) and sending state (models.EmailRecord)
//	emq:{key}       unix times of mails counted against one limit
//	emserver        the sealed mail password and the last test (models.EmailServerState)

const (
	prefixEmail      = "emu:"
	prefixEmailQuota = "emq:"
	keyEmailServer   = "emserver"
	// emailQuotaKeep is the longest window of any limit; older times are swept.
	emailQuotaKeep = 24 * time.Hour
)

// GetEmailRecord returns the user's record, or ErrNotFound.
func (d *DB) GetEmailRecord(userID string) (*models.EmailRecord, error) {
	var r models.EmailRecord
	if err := d.get(prefixEmail+userID, &r); err != nil {
		return nil, err
	}
	return &r, nil
}

// PutEmailRecord stores a record, replacing the user's.
func (d *DB) PutEmailRecord(r *models.EmailRecord) error { return d.set(prefixEmail+r.UserID, r) }

// UpdateEmailRecord changes a record in one transaction; an error of fn changes nothing. It returns the new record.
func (d *DB) UpdateEmailRecord(userID string, fn func(r *models.EmailRecord) error) (*models.EmailRecord, error) {
	var r models.EmailRecord
	if err := d.update(prefixEmail+userID, &r, func() error { return fn(&r) }); err != nil {
		return nil, err
	}
	return &r, nil
}

// DeleteEmailRecord removes the user's address; a missing one is not an error.
func (d *DB) DeleteEmailRecord(userID string) error { return d.delete(prefixEmail + userID) }

// EmailUsers lists the accounts that have a record.
func (d *DB) EmailUsers() ([]string, error) {
	var out []string
	err := d.eng.Scan([]byte(prefixEmail), engine.ScanOpts{KeysOnly: true}, func(k, _ []byte) error {
		out = append(out, strings.TrimPrefix(string(k), prefixEmail))
		return nil
	})
	return out, err
}

// EmailServerState returns the stored state, empty when there is none.
func (d *DB) EmailServerState() (models.EmailServerState, error) {
	var s models.EmailServerState
	if err := d.get(keyEmailServer, &s); err != nil && !errors.Is(err, ErrNotFound) {
		return s, err
	}
	return s, nil
}

// PutEmailServerState replaces it.
func (d *DB) PutEmailServerState(s models.EmailServerState) error { return d.set(keyEmailServer, s) }

// UpdateEmailServerState changes it in one transaction, so what is saved meanwhile is kept.
func (d *DB) UpdateEmailServerState(fn func(s *models.EmailServerState)) error {
	return d.eng.Update(func(txn engine.Txn) error {
		var s models.EmailServerState
		val, err := txn.Get([]byte(keyEmailServer))
		if err != nil && !errors.Is(err, engine.ErrNotFound) {
			return err
		}
		if err == nil {
			if err := json.Unmarshal(val, &s); err != nil {
				return err
			}
		}
		fn(&s)
		data, err := json.Marshal(s)
		if err != nil {
			return err
		}
		return txn.Set([]byte(keyEmailServer), data)
	})
}

// TakeEmailSlot counts one mail against the limit of key when fewer than limit were counted in the last window, in
// one transaction, and reports whether it did.
func (d *DB) TakeEmailSlot(key string, limit int, window time.Duration, now time.Time) (bool, error) {
	taken := false
	err := d.eng.Update(func(txn engine.Txn) error {
		taken = false
		k := []byte(prefixEmailQuota + key)
		var times []int64
		val, err := txn.Get(k)
		if err != nil && !errors.Is(err, engine.ErrNotFound) {
			return err
		}
		if err == nil {
			if err := json.Unmarshal(val, &times); err != nil {
				return err
			}
		}
		from := now.Add(-window).Unix()
		kept := times[:0]
		for _, at := range times {
			if at > from {
				kept = append(kept, at)
			}
		}
		if len(kept) >= limit {
			return nil
		}
		data, err := json.Marshal(append(kept, now.Unix()))
		if err != nil {
			return err
		}
		taken = true
		return txn.Set(k, data)
	})
	return taken && err == nil, err
}

// SweepEmailQuota drops the counters nothing was counted on for a day.
func (d *DB) SweepEmailQuota(now time.Time) error {
	before := now.Add(-emailQuotaKeep).Unix()
	var old [][]byte
	err := d.eng.Scan([]byte(prefixEmailQuota), engine.ScanOpts{}, func(k, v []byte) error {
		var times []int64
		if json.Unmarshal(v, &times) == nil && (len(times) == 0 || times[len(times)-1] < before) {
			old = append(old, k)
		}
		return nil
	})
	for _, k := range old {
		err = errors.Join(err, d.eng.Delete(k))
	}
	return err
}

// ScanMessagesSince calls fn for the channel's messages sent after since, oldest first, until fn returns false.
func (d *DB) ScanMessagesSince(channelID string, since time.Time, fn func(m *models.Message) bool) error {
	prefix := prefixMessage + channelID + ":"
	return d.eng.Scan([]byte(prefix), engine.ScanOpts{From: messageSeekKey(prefix, since)}, func(_, val []byte) error {
		var m models.Message
		if json.Unmarshal(val, &m) == nil && m.SentAt.After(since) && !fn(&m) {
			return engine.ErrStopScan
		}
		return nil
	})
}
