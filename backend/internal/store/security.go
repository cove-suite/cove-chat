package store

import (
	"time"

	"cove/backend/internal/db"
	"cove/backend/internal/logger"
	"cove/backend/internal/models"
)

// UserSecurity returns the user's sign-in protection; an account without any has an empty record.
func (s *Store) UserSecurity(userID string) (*models.UserSecurity, error) {
	return s.db.GetUserSecurity(userID)
}

// UpdateUserSecurity changes the user's sign-in protection in one transaction.
func (s *Store) UpdateUserSecurity(userID string, fn func(sec *models.UserSecurity) error) error {
	return s.db.UpdateUserSecurity(userID, fn)
}

// UsersAskedToProtect lists the accounts whose time to set up sign-in protection is running.
func (s *Store) UsersAskedToProtect() ([]string, error) { return s.db.UsersAskedToProtect() }

// ClaimOnce marks id as used and reports whether this caller was the first.
func (s *Store) ClaimOnce(id string, expires time.Time) (bool, error) {
	return s.db.ClaimOnce(id, expires)
}

// PutAppCode stores an app sign-in code under its hash.
func (s *Store) PutAppCode(hash string, c db.AppCode) error { return s.db.PutAppCode(hash, c) }

// TakeAppCode removes an app sign-in code and returns what it stood for, at most once.
func (s *Store) TakeAppCode(hash string) (*db.AppCode, error) { return s.db.TakeAppCode(hash) }

// SweepOneUse deletes expired one-use records.
func (s *Store) SweepOneUse(now time.Time) error { return s.db.SweepOneUse(now) }

// RemoveTwoStep removes two-step sign-in and passkeys for username from the command line: it audits the change and
// tells the person through their Cove chat. wasOn is false when there was nothing to remove.
func (s *Store) RemoveTwoStep(username string, kek []byte) (wasOn bool, err error) {
	u, err := s.GetUserByUsername(username)
	if err != nil {
		return false, err
	}
	err = s.UpdateUserSecurity(u.ID, func(sec *models.UserSecurity) error {
		wasOn = sec.TwoStep() || len(sec.Passkeys) > 0
		sec.ResetProtection()
		return nil
	})
	if err != nil || !wasOn {
		return false, err
	}
	if err := s.Audit(nil, "user.reset_protection", u.Username+" (server command)"); err != nil {
		logger.Warnf("store: could not write audit entry for remove-two-step: %v", err)
	}
	const notice = "Two-step sign-in and passkeys were removed from your account on the server.\n\nSet them up again in Settings, Sign-in."
	if _, _, _, err := s.PostSystemMessage(u.ID, notice, kek); err != nil {
		logger.Warnf("store: two-step notice for user %s: %v", u.ID, err)
	}
	return true, nil
}
