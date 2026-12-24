// Package twofactor holds the pieces of two-step sign-in: time-based codes (RFC 6238), recovery codes, the sealed
// authenticator secret and the short-lived challenge between the password and the code. It stores nothing.
package twofactor

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha1"
	"crypto/subtle"
	"encoding/base32"
	"encoding/binary"
	"fmt"
	"net/url"
	"strings"
	"time"
)

const (
	// SecretBytes is the length of an authenticator secret.
	SecretBytes = 20
	// Digits is the length of a time-based code.
	Digits = 6
	period = 30
	// skew is how many steps either side of the current one are accepted.
	skew = 1
)

var secretEncoding = base32.StdEncoding.WithPadding(base32.NoPadding)

// NewSecret returns a random authenticator secret.
func NewSecret() ([]byte, error) {
	b := make([]byte, SecretBytes)
	if _, err := rand.Read(b); err != nil {
		return nil, err
	}
	return b, nil
}

// EncodeSecret is the form a person types into an authenticator app.
func EncodeSecret(secret []byte) string { return secretEncoding.EncodeToString(secret) }

// URI is the otpauth address an authenticator app reads from a QR code.
func URI(username string, secret []byte) string {
	name := strings.ReplaceAll(url.QueryEscape(username), "+", "%20")
	return "otpauth://totp/Cove:" + name + "?secret=" + EncodeSecret(secret) + "&issuer=Cove"
}

// Step is the number of the 30 second period at is in.
func Step(at time.Time) int64 { return at.Unix() / period }

// Code is the 6 digit code of one step.
func Code(secret []byte, step int64) string {
	return fmt.Sprintf("%0*d", Digits, hotp(secret, uint64(step))%1_000_000)
}

// hotp is the RFC 4226 value before it is cut to a number of digits.
func hotp(secret []byte, counter uint64) uint32 {
	mac := hmac.New(sha1.New, secret)
	var msg [8]byte
	binary.BigEndian.PutUint64(msg[:], counter)
	mac.Write(msg[:])
	sum := mac.Sum(nil)
	off := sum[len(sum)-1] & 0x0f
	return binary.BigEndian.Uint32(sum[off:off+4]) & 0x7fffffff
}

// Match returns the step whose code is code: the current one or one either side, and only a step after `after`, so a
// code that was already accepted (or an older one) never matches again.
func Match(secret []byte, code string, now time.Time, after int64) (int64, bool) {
	current := Step(now)
	matched, found := int64(0), false
	for step := current - skew; step <= current+skew; step++ {
		if subtle.ConstantTimeCompare([]byte(Code(secret, step)), []byte(code)) == 1 && step > after {
			matched, found = step, true
		}
	}
	return matched, found
}
