package models

import "time"

// UserSecurity is one account's sign-in protection. It is kept apart from User so no user endpoint, event or export
// can carry it, and it is deleted with the account.
type UserSecurity struct {
	UserID string `json:"user_id"`
	// Secret is the sealed authenticator secret; two-step sign-in is on when it is set.
	Secret    []byte     `json:"secret,omitempty"`
	EnabledAt *time.Time `json:"enabled_at,omitempty"`
	// LastStep is the time step of the last accepted code; that step and older ones are refused.
	LastStep int64 `json:"last_step,omitempty"`
	// Recovery holds keyed hashes of the unused recovery codes.
	Recovery [][]byte `json:"recovery,omitempty"`
	// PendingSecret is a setup that was started and not yet confirmed with a code.
	PendingSecret     []byte     `json:"pending_secret,omitempty"`
	PendingUntil      *time.Time `json:"pending_until,omitempty"`
	PasswordChangedAt *time.Time `json:"password_changed_at,omitempty"`
}

// TwoStep reports whether two-step sign-in is on.
func (s *UserSecurity) TwoStep() bool { return len(s.Secret) > 0 }

// TurnOffTwoStep removes the authenticator, the recovery codes and any unfinished setup.
func (s *UserSecurity) TurnOffTwoStep() {
	*s = UserSecurity{UserID: s.UserID, PasswordChangedAt: s.PasswordChangedAt}
}
