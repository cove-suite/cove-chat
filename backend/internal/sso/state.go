package sso

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"time"

	"cove/backend/internal/crypto"
)

// StateTTL is how long a sign-in may take at the provider.
const StateTTL = 10 * time.Minute

// What a sign-in is for.
const (
	ForWeb  = "web"
	ForApp  = "app"
	ForLink = "link"
	ForTest = "test"
	// ForTicket is the address that starts a test; it is never accepted back from a provider.
	ForTicket = "ticket"
)

// ErrState is returned for a state that is damaged, forged or expired.
var ErrState = errors.New("sso: state is not valid")

// State is everything needed when the provider sends the browser back. It travels sealed.
type State struct {
	ID  string `json:"i"`
	For string `json:"f"`
	// Provider is the provider id, or the id of the configuration under test.
	Provider    string `json:"p"`
	Fingerprint string `json:"g,omitempty"`
	Nonce       string `json:"n,omitempty"`
	Verifier    string `json:"v,omitempty"`
	// Browser is the hash of the cookie of the browser that started.
	Browser []byte `json:"b,omitempty"`
	// Challenge, AppState and Port are the app sign-in's.
	Challenge string `json:"c,omitempty"`
	AppState  string `json:"s,omitempty"`
	Port      string `json:"o,omitempty"`
	// UserID and SessionID bind a link to who asked for it; UserID is the admin for a test.
	UserID    string `json:"u,omitempty"`
	SessionID string `json:"d,omitempty"`
	// Confirm is a signed-in person proving who they are, not a sign-in.
	Confirm bool `json:"m,omitempty"`
	// Privacy is the privacy notice version the person accepted.
	Privacy string `json:"y,omitempty"`
	Expires int64  `json:"e"`
}

// Key derives a key for one use from the server key.
func Key(kek []byte, use string) []byte {
	mac := hmac.New(sha256.New, kek)
	mac.Write([]byte("cove:sso:v1:" + use))
	return mac.Sum(nil)
}

// Random returns 32 random bytes as base64url.
func Random() (string, error) {
	raw := make([]byte, 32)
	if _, err := rand.Read(raw); err != nil {
		return "", err
	}
	return base64.RawURLEncoding.EncodeToString(raw), nil
}

// Hash is SHA-256.
func Hash(s string) []byte {
	sum := sha256.Sum256([]byte(s))
	return sum[:]
}

// LinkKey names a provider account: the provider and its `sub`, nothing else.
func LinkKey(providerID, subject string) string {
	return hex.EncodeToString(Hash(providerID + "\x00" + subject))
}

// Seal encrypts a state that lasts StateTTL from now. Every node of a cluster can open it.
func Seal(kek []byte, s State, now time.Time) (string, error) {
	s.Expires = now.Add(StateTTL).Unix()
	data, err := json.Marshal(s)
	if err != nil {
		return "", err
	}
	sealed, err := crypto.EncryptAES256GCM(Key(kek, "state"), data)
	if err != nil {
		return "", err
	}
	return base64.RawURLEncoding.EncodeToString(sealed), nil
}

// Open reads a state made by Seal that has not expired.
func Open(kek []byte, token string, now time.Time) (State, error) {
	sealed, err := base64.RawURLEncoding.Strict().DecodeString(token)
	if err != nil {
		return State{}, ErrState
	}
	data, err := crypto.DecryptAES256GCM(Key(kek, "state"), sealed)
	if err != nil {
		return State{}, ErrState
	}
	var s State
	if err := json.Unmarshal(data, &s); err != nil || s.ID == "" || now.Unix() >= s.Expires {
		return State{}, ErrState
	}
	return s, nil
}
