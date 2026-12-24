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
	// SSO holds the sign-in provider accounts linked to this one, at most one per provider.
	SSO []SSOLink `json:"sso,omitempty"`
}

// SSOLink is one linked provider account.
type SSOLink struct {
	ProviderID string `json:"provider_id"`
	// Key is the hash of the provider id and the provider's `sub`, the key of the index that finds the account.
	Key      string    `json:"key"`
	LinkedAt time.Time `json:"linked_at"`
}

// Link returns the link to a provider, if there is one.
func (s *UserSecurity) Link(providerID string) (SSOLink, bool) {
	for _, l := range s.SSO {
		if l.ProviderID == providerID {
			return l, true
		}
	}
	return SSOLink{}, false
}

// SSOProvider is one OpenID Connect provider people can sign in with.
type SSOProvider struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	Issuer   string `json:"issuer"`
	ClientID string `json:"client_id"`
	// Secret is the client secret, sealed with the server key. It never leaves the server.
	Secret []byte `json:"secret"`
	// Fingerprint names the issuer, client id and secret together, so a test counts only for what was tested.
	Fingerprint    string    `json:"fingerprint"`
	CreateAccounts bool      `json:"create_accounts"`
	Enabled        bool      `json:"enabled"`
	CreatedAt      time.Time `json:"created_at"`
}

// MaxSSOProviders is how many providers a server can have.
const MaxSSOProviders = 5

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
	*s = UserSecurity{UserID: s.UserID, PasswordChangedAt: s.PasswordChangedAt, Passkeys: s.Passkeys, AskedAt: s.AskedAt, SSO: s.SSO}
}

// ResetProtection removes two-step sign-in and every passkey.
func (s *UserSecurity) ResetProtection() {
	*s = UserSecurity{UserID: s.UserID, PasswordChangedAt: s.PasswordChangedAt, SSO: s.SSO}
}
