package passkey

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"time"

	"cove/backend/internal/crypto"
)

// StateTTL is how long a ceremony may take, from the start call to the finish call.
const StateTTL = 5 * time.Minute

// What a state was made for. One made for one purpose is refused for the other.
const (
	PurposeRegister = "register"
	PurposeSignIn   = "signin"
	// PurposeConfirm proves who a signed-in person is before a change.
	PurposeConfirm = "confirm"
)

// ErrState is returned for a state that is damaged, forged, expired or made for something else.
var ErrState = errors.New("passkey: state is not valid")

// State is what the server remembers about one ceremony, sealed and held by the client.
type State struct {
	Purpose string `json:"p"`
	// UserID is the account: always set for a registration, and for a sign-in only as a second step.
	UserID string `json:"u,omitempty"`
	// Challenge is what the authenticator signs.
	Challenge string `json:"c"`
	Expires   int64  `json:"e"`
	// Password marks the password the account had at the start.
	Password []byte `json:"m,omitempty"`
}

func key(kek []byte) []byte {
	mac := hmac.New(sha256.New, kek)
	mac.Write([]byte("cove:passkey:v1:state"))
	return mac.Sum(nil)
}

// PasswordMark identifies a password hash without carrying it.
func PasswordMark(pwdHash []byte) []byte {
	sum := sha256.Sum256(pwdHash)
	return sum[:16]
}

// SamePassword reports whether the password is still the one the state was made with.
func (s State) SamePassword(pwdHash []byte) bool {
	return hmac.Equal(s.Password, PasswordMark(pwdHash))
}

// ID names the ceremony, so it can be marked as used.
func (s State) ID() string {
	sum := sha256.Sum256([]byte(s.Challenge))
	return hex.EncodeToString(sum[:])
}

// Seal encrypts a state that lasts StateTTL from now. Every node of a cluster can open it.
func Seal(kek []byte, s State, now time.Time) (string, error) {
	s.Expires = now.Add(StateTTL).Unix()
	data, err := json.Marshal(s)
	if err != nil {
		return "", err
	}
	sealed, err := crypto.EncryptAES256GCM(key(kek), data)
	if err != nil {
		return "", err
	}
	return base64.RawURLEncoding.EncodeToString(sealed), nil
}

// Open reads a state made by Seal for purpose that has not expired.
func Open(kek []byte, token, purpose string, now time.Time) (State, error) {
	sealed, err := base64.RawURLEncoding.Strict().DecodeString(token)
	if err != nil {
		return State{}, ErrState
	}
	data, err := crypto.DecryptAES256GCM(key(kek), sealed)
	if err != nil {
		return State{}, ErrState
	}
	var s State
	if err := json.Unmarshal(data, &s); err != nil || s.Purpose != purpose || s.Challenge == "" || now.Unix() >= s.Expires {
		return State{}, ErrState
	}
	return s, nil
}
