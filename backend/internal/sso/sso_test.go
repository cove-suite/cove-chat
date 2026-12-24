package sso

import (
	"strings"
	"testing"
	"time"
)

func TestUsername(t *testing.T) {
	for _, c := range []struct{ preferred, email, want string }{
		{"ana", "x@example.com", "ana"},
		{"  Ana   Maria  ", "", "Ana Maria"},
		{"", "bob.smith@example.com", "bob.smith"},
		{"carol@corp.example", "", "carol"},
		{"a\x00n\u200bn\n", "", "ann"},
		{"ab", "dora@example.com", "dora"},
		{"Cove", "eve@example.com", "eve"},
		{"@", "@example.com", "user"},
		{"", "", "user"},
		{strings.Repeat("é", 100), "", strings.Repeat("é", 64)},
	} {
		if got := Username(Identity{PreferredUsername: c.preferred, Email: c.email}); got != c.want {
			t.Errorf("Username(%q, %q) = %q, want %q", c.preferred, c.email, got, c.want)
		}
	}
}

func TestCheckIssuer(t *testing.T) {
	for issuer, ok := range map[string]bool{
		"https://id.example.com/realms/a/":                   true,
		"http://id.example.com":                              false,
		"https://127.0.0.1":                                  false,
		"https://[::1]":                                      false,
		"https://localhost":                                  false,
		"https://a.localhost":                                false,
		"https://user@id.example.com":                        false,
		"https://id.example.com?x=1":                         false,
		"https://id.example.com#x":                           false,
		"ftp://id.example.com":                               false,
		"https://":                                           false,
		"https://id.example.com/" + strings.Repeat("a", 600): false,
	} {
		if _, err := CheckIssuer(issuer, false); (err == nil) != ok {
			t.Errorf("CheckIssuer(%q) = %v", issuer, err)
		}
	}
	if local, err := CheckIssuer("http://localhost:8080/x", true); err != nil || !local {
		t.Errorf("development localhost = %v %v", local, err)
	}
	if _, err := CheckIssuer("http://localhost:8080", false); err == nil {
		t.Error("localhost accepted outside development")
	}
}

func TestState(t *testing.T) {
	kek := []byte("0123456789abcdef0123456789abcdef")
	now := time.Unix(1000, 0)
	sealed, err := Seal(kek, State{ID: "i", For: ForWeb}, now)
	if err != nil {
		t.Fatal(err)
	}
	if s, err := Open(kek, sealed, now.Add(StateTTL-time.Second)); err != nil || s.For != ForWeb {
		t.Errorf("open = %+v %v", s, err)
	}
	for name, open := range map[string]func() (State, error){
		"expired":   func() (State, error) { return Open(kek, sealed, now.Add(StateTTL)) },
		"other key": func() (State, error) { return Open([]byte("another"), sealed, now) },
		"changed":   func() (State, error) { return Open(kek, "A"+sealed, now) },
	} {
		if _, err := open(); err == nil {
			t.Errorf("%s was accepted", name)
		}
	}
}
