package db

import (
	"encoding/json"
	"errors"

	"cove/backend/internal/db/engine"
	"cove/backend/internal/models"
)

// Sign-in protection (see models.UserSecurity) is stored as us:{user_id}.

const prefixUserSecurity = "us:"

func securityKey(userID string) string { return prefixUserSecurity + userID }

// GetUserSecurity returns the user's record, or an empty one when there is none. Any other failure is an error, so a
// caller can never mistake a broken read for an unprotected account.
func (d *DB) GetUserSecurity(userID string) (*models.UserSecurity, error) {
	sec := &models.UserSecurity{}
	err := d.get(securityKey(userID), sec)
	if errors.Is(err, ErrNotFound) {
		return &models.UserSecurity{UserID: userID}, nil
	}
	if err != nil {
		return nil, err
	}
	return sec, nil
}

// UpdateUserSecurity reads, changes and writes the record in one transaction, so of two callers racing to use the
// same code exactly one succeeds. fn may run again after a conflict; returning an error changes nothing.
func (d *DB) UpdateUserSecurity(userID string, fn func(sec *models.UserSecurity) error) error {
	return d.eng.Update(func(txn engine.Txn) error {
		sec := &models.UserSecurity{}
		key := []byte(securityKey(userID))
		val, err := txn.Get(key)
		switch {
		case errors.Is(err, engine.ErrNotFound):
			sec.UserID = userID
		case err != nil:
			return err
		default:
			if err := json.Unmarshal(val, sec); err != nil {
				return err
			}
		}
		if err := fn(sec); err != nil {
			return err
		}
		data, err := json.Marshal(sec)
		if err != nil {
			return err
		}
		return txn.Set(key, data)
	})
}

// UsersAskedToProtect lists the accounts whose time to set up sign-in protection is running.
func (d *DB) UsersAskedToProtect() ([]string, error) {
	var ids []string
	err := d.eng.Scan([]byte(prefixUserSecurity), engine.ScanOpts{}, func(_, val []byte) error {
		var sec models.UserSecurity
		if err := json.Unmarshal(val, &sec); err != nil {
			return err
		}
		if sec.AskedAt != nil {
			ids = append(ids, sec.UserID)
		}
		return nil
	})
	return ids, err
}

// DeleteUserSecurity removes the record and the account's provider links (an account being deleted).
func (d *DB) DeleteUserSecurity(userID string) error {
	return d.eng.Update(func(txn engine.Txn) error {
		var sec models.UserSecurity
		if _, err := txnGet(txn, securityKey(userID), &sec); err != nil {
			return err
		}
		for _, l := range sec.SSO {
			if err := txn.Delete([]byte(prefixSSOLink + l.Key)); err != nil {
				return err
			}
		}
		return txn.Delete([]byte(securityKey(userID)))
	})
}
