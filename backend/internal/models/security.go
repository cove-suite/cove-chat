package models

import (
	"encoding/json"
	"time"
)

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
	Passkeys          []Passkey  `json:"passkeys,omitempty"`
	// AskedAt is when the server first asked this person to protect the account, while the rules require it.
	AskedAt *time.Time `json:"asked_at,omitempty"`
}

// MaxPasskeys is how many passkeys one account can hold.
const MaxPasskeys = 10

// Passkey is one saved passkey.
type Passkey struct {
	ID string `json:"id"`
	// Credential is the WebAuthn library's record: credential id, public key, sign count and flags.
	Credential json.RawMessage `json:"credential"`
	Name       string          `json:"name"`
	CreatedAt  time.Time       `json:"created_at"`
	LastUsedAt *time.Time      `json:"last_used_at,omitempty"`
}

// TwoStep reports whether two-step sign-in is on.
func (s *UserSecurity) TwoStep() bool { return len(s.Secret) > 0 }

// TurnOffTwoStep removes the authenticator, the recovery codes and any unfinished setup. Passkeys stay.
func (s *UserSecurity) TurnOffTwoStep() {
	*s = UserSecurity{UserID: s.UserID, PasswordChangedAt: s.PasswordChangedAt, Passkeys: s.Passkeys, AskedAt: s.AskedAt}
}

// ResetProtection removes two-step sign-in and every passkey.
func (s *UserSecurity) ResetProtection() {
	*s = UserSecurity{UserID: s.UserID, PasswordChangedAt: s.PasswordChangedAt}
}
