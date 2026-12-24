package sso

import (
	"strings"
	"unicode"

	"cove/backend/internal/store"
)

// Username picks a name for a new account: the provider's preferred name, then the part of the email before "@",
// then "user", cleaned to the server's rules. A number is added later when the name is taken.
func Username(id Identity) string {
	for _, raw := range []string{id.PreferredUsername, id.Email} {
		if name := clean(raw); store.ValidUsername(name) && !store.IsReservedUsername(name) {
			return name
		}
	}
	return "user"
}

func clean(raw string) string {
	// An address is not made into a name: only what is before "@" is used.
	raw, _, _ = strings.Cut(raw, "@")
	var b []rune
	space := false
	for _, r := range raw {
		switch {
		case unicode.IsSpace(r):
			space = len(b) > 0
		case unicode.IsControl(r), unicode.Is(unicode.Cf, r), !unicode.IsPrint(r), r == unicode.ReplacementChar:
		default:
			if space {
				b = append(b, ' ')
				space = false
			}
			b = append(b, r)
		}
		if len(b) >= store.MaxUsernameRunes {
			break
		}
	}
	return strings.TrimSpace(string(b[:min(len(b), store.MaxUsernameRunes)]))
}
