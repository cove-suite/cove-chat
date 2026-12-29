package db

import (
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"cove/backend/internal/db/engine"
)

// One-use records of sign-in, shared by every node of a cluster:
//
//	ou:{expires, 12 digits}:{id}   a passkey ceremony that was used
//	ac:{sha256 of the code}        an app sign-in code that has not been used
//	acc:{sha256 of the code}       an app connection code that has not been used

const (
	prefixOneUse  = "ou:"
	prefixAppCode = "ac:"
	prefixConnect = "acc:"
	// sweepMargin keeps expired records a while, so a node with a slightly late clock cannot accept one again.
	sweepMargin = 10 * time.Minute
)

// AppCode is what an app sign-in code stands for.
type AppCode struct {
	UserID string `json:"u"`
	// Challenge is base64url(SHA-256(verifier)).
	Challenge string    `json:"c"`
	Password  []byte    `json:"m"`
	Expires   time.Time `json:"x"`
	// Provider is set when a sign-in provider vouched for the person.
	Provider string `json:"p,omitempty"`
	// Confirm is set when the person was asked to prove who they are, so the new session counts as confirmed.
	Confirm bool `json:"k,omitempty"`
}

// ClaimOnce marks id as used and reports whether this caller was the first. Concurrent callers see exactly one true.
func (d *DB) ClaimOnce(id string, expires time.Time) (bool, error) {
	return d.eng.SetIfAbsent(fmt.Appendf(nil, "%s%012d:%s", prefixOneUse, expires.Unix(), id), []byte("1"))
}

// PutAppCode stores a code under its hash.
func (d *DB) PutAppCode(hash string, c AppCode) error { return d.set(prefixAppCode+hash, c) }

// TakeAppCode removes a code and returns what it stood for, in one transaction, so a code is returned at most once.
func (d *DB) TakeAppCode(hash string) (*AppCode, error) {
	var out AppCode
	err := d.eng.Update(func(txn engine.Txn) error {
		out = AppCode{}
		key := []byte(prefixAppCode + hash)
		val, err := txn.Get(key)
		if errors.Is(err, engine.ErrNotFound) {
			return ErrNotFound
		}
		if err != nil {
			return err
		}
		if err := json.Unmarshal(val, &out); err != nil {
			return err
		}
		return txn.Delete(key)
	})
	if err != nil {
		return nil, err
	}
	return &out, nil
}

// ConnectCode is what an app connection code stands for: what an admin approved.
type ConnectCode struct {
	UserID      string    `json:"u"`
	Challenge   string    `json:"c"`
	Redirect    string    `json:"r"`
	Name        string    `json:"n"`
	Username    string    `json:"b"`
	Description string    `json:"d,omitempty"`
	WebhookURL  string    `json:"w,omitempty"`
	Scopes      []string  `json:"s"`
	Expires     time.Time `json:"x"`
}

// PutConnectCode stores a code under its hash.
func (d *DB) PutConnectCode(hash string, c ConnectCode) error { return d.set(prefixConnect+hash, c) }

// TakeConnectCode removes a code and returns what it stood for, in one transaction, so a code is returned at most once.
func (d *DB) TakeConnectCode(hash string) (*ConnectCode, error) {
	var out ConnectCode
	err := d.eng.Update(func(txn engine.Txn) error {
		out = ConnectCode{}
		key := []byte(prefixConnect + hash)
		val, err := txn.Get(key)
		if errors.Is(err, engine.ErrNotFound) {
			return ErrNotFound
		}
		if err != nil {
			return err
		}
		if err := json.Unmarshal(val, &out); err != nil {
			return err
		}
		return txn.Delete(key)
	})
	if err != nil {
		return nil, err
	}
	return &out, nil
}

// SweepOneUse deletes the used marks and unused codes that expired a while ago.
func (d *DB) SweepOneUse(now time.Time) error {
	before := now.Add(-sweepMargin)
	var old [][]byte
	limit := fmt.Sprintf("%s%012d", prefixOneUse, before.Unix())
	err := d.eng.Scan([]byte(prefixOneUse), engine.ScanOpts{KeysOnly: true}, func(k, _ []byte) error {
		if string(k) >= limit {
			return engine.ErrStopScan
		}
		old = append(old, k)
		return nil
	})
	if err != nil {
		return err
	}
	err = d.eng.Scan([]byte(prefixAppCode), engine.ScanOpts{}, func(k, v []byte) error {
		var c AppCode
		if json.Unmarshal(v, &c) == nil && c.Expires.Before(before) {
			old = append(old, k)
		}
		return nil
	})
	if err != nil {
		return err
	}
	for _, prefix := range []string{prefixSSOTest, prefixConfirm, prefixConnect} {
		err = d.eng.Scan([]byte(prefix), engine.ScanOpts{}, func(k, v []byte) error {
			var r struct {
				Expires time.Time `json:"x"`
			}
			if json.Unmarshal(v, &r) == nil && r.Expires.Before(before) {
				old = append(old, k)
			}
			return nil
		})
		if err != nil {
			return err
		}
	}
	for _, k := range old {
		if err := d.eng.Delete(k); err != nil {
			return err
		}
	}
	return nil
}
