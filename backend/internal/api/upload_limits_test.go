package api

import "testing"

func TestSignupSource(t *testing.T) {
	for in, want := range map[string]string{
		"203.0.113.7": "203.0.113.7", "::ffff:203.0.113.7": "203.0.113.7",
		"2001:db8:1:2:aaaa::1": "2001:db8:1:2::/64", "2001:db8:1:2:bbbb::9": "2001:db8:1:2::/64", "odd": "odd",
	} {
		if got := signupSource(in); got != want {
			t.Errorf("%s: got %s, want %s", in, got, want)
		}
	}
}
