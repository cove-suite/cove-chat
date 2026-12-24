package db

import (
	"encoding/json"
	"errors"
	"time"

	"cove/backend/internal/db/engine"
	"cove/backend/internal/models"
)

// Single sign-on records:
//
//	oidc:providers          the providers, one record
//	oidc:link:{hash}        the account a provider account is linked to (see models.SSOLink)
//	oidc:tested:{hash}      a provider configuration that completed a test sign-in
//	oidc:test:{id}          a configuration under test
//	oidc:confirm:{session}  a session that just proved who it is
//	oidc:off                present while password sign-in is switched off

const (
	keySSOProviders = "oidc:providers"
	keyPasswordOff  = "oidc:off"
	prefixSSOLink   = "oidc:link:"
	prefixSSOTested = "oidc:tested:"
	prefixSSOTest   = "oidc:test:"
	prefixConfirm   = "oidc:confirm:"
)

// ErrSSOTaken is returned when the provider account, or the Cove account's place for that provider, is in use.
var ErrSSOTaken = errors.New("db: provider account is linked already")

// SSOTest is a provider configuration waiting for its test sign-in.
type SSOTest struct {
	Provider models.SSOProvider `json:"p"`
	Expires  time.Time          `json:"x"`
}

// Confirmation says that a session proved who it is, for the changes that ask for that.
type Confirmation struct {
	UserID  string    `json:"u"`
	Expires time.Time `json:"x"`
}

// txnGet reads key into dst and reports whether it exists.
func txnGet(txn engine.Reader, key string, dst any) (bool, error) {
	val, err := txn.Get([]byte(key))
	if errors.Is(err, engine.ErrNotFound) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	return true, json.Unmarshal(val, dst)
}

func txnSet(txn engine.Txn, key string, v any) error {
	data, err := json.Marshal(v)
	if err != nil {
		return err
	}
	return txn.Set([]byte(key), data)
}

// SSOProviders lists the providers.
func (d *DB) SSOProviders() ([]models.SSOProvider, error) {
	var list []models.SSOProvider
	if err := d.get(keySSOProviders, &list); err != nil && !errors.Is(err, ErrNotFound) {
		return nil, err
	}
	return list, nil
}

// UpdateSSOProviders changes the providers in one transaction. fn may run again after a conflict.
func (d *DB) UpdateSSOProviders(fn func(list []models.SSOProvider) ([]models.SSOProvider, error)) error {
	return d.eng.Update(func(txn engine.Txn) error {
		var list []models.SSOProvider
		if _, err := txnGet(txn, keySSOProviders, &list); err != nil {
			return err
		}
		list, err := fn(list)
		if err != nil {
			return err
		}
		return txnSet(txn, keySSOProviders, list)
	})
}

// SSOUser returns the account a provider account is linked to, or ErrNotFound.
func (d *DB) SSOUser(key string) (string, error) {
	var id string
	err := d.get(prefixSSOLink+key, &id)
	return id, err
}

// LinkSSO links a provider account to userID in one transaction, so a provider account belongs to one Cove account
// however many try at once. The provider must still be there and switched on (ErrNotFound otherwise). With
// ErrSSOTaken, owner is the account that already has the provider account, or empty when userID has another account
// of that provider.
func (d *DB) LinkSSO(userID, providerID, key string, at time.Time) (owner string, err error) {
	err = d.eng.Update(func(txn engine.Txn) error {
		owner = ""
		var list []models.SSOProvider
		if _, err := txnGet(txn, keySSOProviders, &list); err != nil {
			return err
		}
		enabled := false
		for _, p := range list {
			enabled = enabled || p.ID == providerID && p.Enabled
		}
		if !enabled {
			return ErrNotFound
		}
		var current string
		linked, err := txnGet(txn, prefixSSOLink+key, &current)
		if err != nil {
			return err
		}
		if linked && current != userID {
			owner = current
			return ErrSSOTaken
		}
		sec := models.UserSecurity{}
		if _, err := txnGet(txn, securityKey(userID), &sec); err != nil {
			return err
		}
		sec.UserID = userID
		if l, ok := sec.Link(providerID); ok {
			if l.Key == key {
				return nil
			}
			return ErrSSOTaken
		}
		sec.SSO = append(sec.SSO, models.SSOLink{ProviderID: providerID, Key: key, LinkedAt: at})
		if err := txnSet(txn, securityKey(userID), sec); err != nil {
			return err
		}
		return txnSet(txn, prefixSSOLink+key, userID)
	})
	return owner, err
}

// SignInFacts is what decides whether an account keeps a way to sign in, read in the same transaction as a change.
type SignInFacts struct {
	Providers []models.SSOProvider
	// PasswordOff is true while password sign-in is switched off.
	PasswordOff bool
}

// UpdateSignIn changes an account's ways to sign in. It reads the providers and the password switch in the same
// transaction, so removing a way and switching passwords off cannot both win. Index entries of removed links go too.
func (d *DB) UpdateSignIn(userID string, fn func(sec *models.UserSecurity, facts SignInFacts) error) error {
	return d.eng.Update(func(txn engine.Txn) error {
		var facts SignInFacts
		if _, err := txnGet(txn, keySSOProviders, &facts.Providers); err != nil {
			return err
		}
		if _, err := txnGet(txn, keyPasswordOff, &facts.PasswordOff); err != nil {
			return err
		}
		sec := models.UserSecurity{}
		if _, err := txnGet(txn, securityKey(userID), &sec); err != nil {
			return err
		}
		sec.UserID = userID
		before := append([]models.SSOLink(nil), sec.SSO...)
		if err := fn(&sec, facts); err != nil {
			return err
		}
		for _, l := range before {
			if now, ok := sec.Link(l.ProviderID); !ok || now.Key != l.Key {
				if err := txn.Delete([]byte(prefixSSOLink + l.Key)); err != nil {
					return err
				}
			}
		}
		return txnSet(txn, securityKey(userID), sec)
	})
}

// SwitchPasswordsOff records that password sign-in is off, after check accepted the acting admin's own ways to sign
// in. tested reports whether a provider configuration completed a test.
func (d *DB) SwitchPasswordsOff(adminID string, check func(sec *models.UserSecurity, providers []models.SSOProvider, tested func(fingerprint string) (bool, error)) error) error {
	return d.eng.Update(func(txn engine.Txn) error {
		var list []models.SSOProvider
		if _, err := txnGet(txn, keySSOProviders, &list); err != nil {
			return err
		}
		sec := models.UserSecurity{}
		if _, err := txnGet(txn, securityKey(adminID), &sec); err != nil {
			return err
		}
		sec.UserID = adminID
		err := check(&sec, list, func(fp string) (bool, error) {
			var ok bool
			found, err := txnGet(txn, prefixSSOTested+fp, &ok)
			return found && ok, err
		})
		if err != nil {
			return err
		}
		// The record is written back unchanged, so a removal running at the same time conflicts with this.
		if err := txnSet(txn, securityKey(adminID), sec); err != nil {
			return err
		}
		return txnSet(txn, keyPasswordOff, true)
	})
}

// SwitchPasswordsOn forgets that password sign-in was off.
func (d *DB) SwitchPasswordsOn() error { return d.delete(keyPasswordOff) }

// MarkSSOTested records that a configuration completed a test sign-in.
func (d *DB) MarkSSOTested(fingerprint string) error { return d.set(prefixSSOTested+fingerprint, true) }

// SSOTested reports whether a configuration completed a test sign-in.
func (d *DB) SSOTested(fingerprint string) (bool, error) {
	var ok bool
	err := d.get(prefixSSOTested+fingerprint, &ok)
	if errors.Is(err, ErrNotFound) {
		return false, nil
	}
	return ok, err
}

// PutSSOTest stores a configuration under test.
func (d *DB) PutSSOTest(id string, t SSOTest) error { return d.set(prefixSSOTest+id, t) }

// GetSSOTest returns a configuration under test.
func (d *DB) GetSSOTest(id string) (*SSOTest, error) {
	var t SSOTest
	if err := d.get(prefixSSOTest+id, &t); err != nil {
		return nil, err
	}
	return &t, nil
}

// ConfirmSession records that a session just proved who it is.
func (d *DB) ConfirmSession(sessionID string, c Confirmation) error {
	return d.set(prefixConfirm+sessionID, c)
}

// SessionConfirmation returns a session's proof, or ErrNotFound.
func (d *DB) SessionConfirmation(sessionID string) (*Confirmation, error) {
	var c Confirmation
	if err := d.get(prefixConfirm+sessionID, &c); err != nil {
		return nil, err
	}
	return &c, nil
}

// SSOLinkedUsers lists the accounts linked to each provider.
func (d *DB) SSOLinkedUsers() (map[string][]string, error) {
	out := map[string][]string{}
	err := d.eng.Scan([]byte(prefixUserSecurity), engine.ScanOpts{}, func(_, val []byte) error {
		var sec models.UserSecurity
		if err := json.Unmarshal(val, &sec); err != nil {
			return err
		}
		for _, l := range sec.SSO {
			out[l.ProviderID] = append(out[l.ProviderID], sec.UserID)
		}
		return nil
	})
	return out, err
}
