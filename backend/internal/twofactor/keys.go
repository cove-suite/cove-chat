package twofactor

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"strings"
	"time"

	"cove/backend/internal/crypto"
)

const (
	// RecoveryCodes is how many recovery codes a set holds.
	RecoveryCodes = 10
	// ChallengeTTL is how long the second step may take after the password was accepted.
	ChallengeTTL = 5 * time.Minute
	// recoveryAlphabet has 32 characters (no i, l, o or u), so 8 of them carry 40 bits.
	recoveryAlphabet = "0123456789abcdefghjkmnpqrstvwxyz"
	recoveryLength   = 8
)

// ErrChallenge is returned for a challenge that is damaged, forged or expired.
var ErrChallenge = errors.New("twofactor: challenge is not valid")

// derive gives each use its own key from the server's key encryption key.
func derive(kek []byte, parts ...string) []byte {
	mac := hmac.New(sha256.New, kek)
	mac.Write([]byte("cove:two-step:v1:" + strings.Join(parts, "\x00")))
	return mac.Sum(nil)
}

// SealSecret encrypts an authenticator secret for one user: the key depends on the user id, so a sealed secret
// copied to another user's record does not open.
func SealSecret(kek []byte, userID string, secret []byte) ([]byte, error) {
	return crypto.EncryptAES256GCM(derive(kek, "secret", userID), secret)
}

// OpenSecret reverses SealSecret.
func OpenSecret(kek []byte, userID string, sealed []byte) ([]byte, error) {
	return crypto.DecryptAES256GCM(derive(kek, "secret", userID), sealed)
}

// NewRecoveryCodes returns a fresh set of codes to show once, and the hashes to keep.
func NewRecoveryCodes(kek []byte, userID string) (codes []string, hashes [][]byte, err error) {
	for range RecoveryCodes {
		b := make([]byte, recoveryLength)
		if _, err := rand.Read(b); err != nil {
			return nil, nil, err
		}
		for i := range b {
			b[i] = recoveryAlphabet[int(b[i])%len(recoveryAlphabet)]
		}
		codes = append(codes, string(b[:4])+"-"+string(b[4:]))
		hashes = append(hashes, HashRecoveryCode(kek, userID, string(b)))
	}
	return codes, hashes, nil
}

// Normalize removes what a person may add when typing a code: capitals, spaces and dashes.
func Normalize(code string) string {
	return strings.Map(func(r rune) rune {
		switch r {
		case ' ', '-', '\t', '\r', '\n':
			return -1
		}
		return r
	}, strings.ToLower(code))
}

// HashRecoveryCode is the stored form of a recovery code.
func HashRecoveryCode(kek []byte, userID, code string) []byte {
	mac := hmac.New(sha256.New, derive(kek, "recovery", userID))
	mac.Write([]byte(Normalize(code)))
	return mac.Sum(nil)
}

type challenge struct {
	UserID   string `json:"u"`
	Expires  int64  `json:"e"`
	Password []byte `json:"p"`
}

func passwordMark(pwdHash []byte) []byte {
	sum := sha256.Sum256(pwdHash)
	return sum[:16]
}

// NewChallenge states, in a form only this server can read, that userID just gave the right password. Every node of a
// cluster can check it, and it stops working when the password changes.
func NewChallenge(kek []byte, userID string, pwdHash []byte, now time.Time) (string, error) {
	data, err := json.Marshal(challenge{UserID: userID, Expires: now.Add(ChallengeTTL).Unix(), Password: passwordMark(pwdHash)})
	if err != nil {
		return "", err
	}
	sealed, err := crypto.EncryptAES256GCM(derive(kek, "challenge"), data)
	if err != nil {
		return "", err
	}
	return base64.RawURLEncoding.EncodeToString(sealed), nil
}

// Challenge is an opened challenge.
type Challenge struct {
	UserID   string
	password []byte
}

// SamePassword reports whether the password is still the one the challenge was issued for.
func (c Challenge) SamePassword(pwdHash []byte) bool {
	return len(pwdHash) > 0 && hmac.Equal(c.password, passwordMark(pwdHash))
}

// OpenChallenge reads a challenge made by NewChallenge that has not expired.
func OpenChallenge(kek []byte, token string, now time.Time) (Challenge, error) {
	sealed, err := base64.RawURLEncoding.Strict().DecodeString(token)
	if err != nil {
		return Challenge{}, ErrChallenge
	}
	data, err := crypto.DecryptAES256GCM(derive(kek, "challenge"), sealed)
	if err != nil {
		return Challenge{}, ErrChallenge
	}
	var c challenge
	if err := json.Unmarshal(data, &c); err != nil || c.UserID == "" || now.Unix() >= c.Expires {
		return Challenge{}, ErrChallenge
	}
	return Challenge{UserID: c.UserID, password: c.Password}, nil
}
