package twofactor

import (
	"fmt"
	"testing"
	"time"
)

// RFC 6238 appendix B, the SHA-1 rows (8 digits).
func TestRFC6238Vectors(t *testing.T) {
	secret := []byte("12345678901234567890")
	for _, v := range []struct {
		unix int64
		code string
	}{
		{59, "94287082"},
		{1111111109, "07081804"},
		{1111111111, "14050471"},
		{1234567890, "89005924"},
		{2000000000, "69279037"},
		{20000000000, "65353130"},
	} {
		step := Step(time.Unix(v.unix, 0))
		if got := fmt.Sprintf("%08d", hotp(secret, uint64(step))%100_000_000); got != v.code {
			t.Errorf("t=%d: %s, want %s", v.unix, got, v.code)
		}
		if got := Code(secret, step); got != v.code[2:] {
			t.Errorf("t=%d: 6 digits %s, want %s", v.unix, got, v.code[2:])
		}
	}
}

func TestMatchWindowAndReplay(t *testing.T) {
	secret := []byte("12345678901234567890")
	now := time.Unix(1111111111, 0)
	cur := Step(now)
	for off := int64(-2); off <= 2; off++ {
		step, ok := Match(secret, Code(secret, cur+off), now, 0)
		if want := off >= -1 && off <= 1; ok != want || (ok && step != cur+off) {
			t.Errorf("offset %d: step %d ok %v", off, step, ok)
		}
	}
	if _, ok := Match(secret, Code(secret, cur), now, cur); ok {
		t.Error("the accepted step matched again")
	}
	if _, ok := Match(secret, Code(secret, cur-1), now, cur); ok {
		t.Error("an older step matched")
	}
}

func TestChallengeAndSecretBinding(t *testing.T) {
	kek := make([]byte, 32)
	now := time.Unix(1_700_000_000, 0)
	token, err := NewChallenge(kek, "u1", []byte("hash"), now)
	if err != nil {
		t.Fatal(err)
	}
	c, err := OpenChallenge(kek, token, now.Add(ChallengeTTL-time.Second))
	if err != nil || c.UserID != "u1" || !c.SamePassword([]byte("hash")) || c.SamePassword([]byte("other")) || c.SamePassword(nil) {
		t.Fatalf("challenge = %+v, %v", c, err)
	}
	if _, err := OpenChallenge(kek, token, now.Add(ChallengeTTL)); err == nil {
		t.Error("expired challenge opened")
	}
	tampered := []byte(token)
	tampered[len(tampered)/2] ^= 1
	for _, bad := range []string{string(tampered), "", "!!", token[:len(token)-4]} {
		if _, err := OpenChallenge(kek, bad, now); err == nil {
			t.Errorf("bad challenge %q opened", bad)
		}
	}
	sealed, err := SealSecret(kek, "u1", []byte("secret"))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := OpenSecret(kek, "u2", sealed); err == nil {
		t.Error("a secret opened for another user")
	}
}
