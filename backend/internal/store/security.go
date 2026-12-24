package store

import (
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

// RemoveTwoStep turns two-step sign-in off for username from the command line: it audits the change and tells the
// person through their Cove chat. wasOn is false when there was nothing to remove.
func (s *Store) RemoveTwoStep(username string, kek []byte) (wasOn bool, err error) {
	u, err := s.GetUserByUsername(username)
	if err != nil {
		return false, err
	}
	err = s.UpdateUserSecurity(u.ID, func(sec *models.UserSecurity) error {
		wasOn = sec.TwoStep()
		sec.TurnOffTwoStep()
		return nil
	})
	if err != nil || !wasOn {
		return false, err
	}
	if err := s.Audit(nil, "user.reset_protection", u.Username+" (server command)"); err != nil {
		logger.Warnf("store: could not write audit entry for remove-two-step: %v", err)
	}
	const notice = "Two-step sign-in was removed from your account on the server.\n\nTurn it on again in Settings, Sign-in."
	if _, _, _, err := s.PostSystemMessage(u.ID, notice, kek); err != nil {
		logger.Warnf("store: two-step notice for user %s: %v", u.ID, err)
	}
	return true, nil
}
