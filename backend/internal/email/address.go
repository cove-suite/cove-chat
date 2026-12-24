package email

import (
	"net"
	"net/mail"
	"net/netip"
	"net/url"
	"strings"
	"unicode"

	"cove/backend/internal/config"
)

const maxAddress = 254

func hasControl(s string) bool { return strings.ContainsFunc(s, unicode.IsControl) }

// ValidAddress reports whether s is one plain ASCII address, as a person types it: no name, no brackets, no list.
func ValidAddress(s string) bool {
	if len(s) == 0 || len(s) > maxAddress || strings.ContainsFunc(s, func(r rune) bool { return r <= ' ' || r > '~' }) ||
		strings.ContainsAny(s, "<>()[],;:\\\"") {
		return false
	}
	a, err := mail.ParseAddress(s)
	if err != nil || a.Address != s {
		return false
	}
	at := strings.LastIndexByte(s, '@')
	return at > 0 && validHost(s[at+1:])
}

func validHost(h string) bool {
	if ip, err := netip.ParseAddr(h); err == nil {
		return ip.Zone() == ""
	}
	if h == "" || len(h) > 253 {
		return false
	}
	for _, label := range strings.Split(strings.TrimSuffix(h, "."), ".") {
		if label == "" || len(label) > 63 || strings.ContainsFunc(label, func(r rune) bool {
			return !(r == '-' || r == '_' || r >= 'a' && r <= 'z' || r >= 'A' && r <= 'Z' || r >= '0' && r <= '9')
		}) {
			return false
		}
	}
	return true
}

// isLoopbackName reports whether h names this machine without asking a resolver.
func isLoopbackName(h string) bool {
	ip := net.ParseIP(h)
	return h == "localhost" || ip != nil && ip.IsLoopback()
}

// parseFrom reads the sender: an address, or a name with an address.
func parseFrom(s string) (*mail.Address, bool) {
	if hasControl(s) || len(s) > 400 {
		return nil, false
	}
	a, err := mail.ParseAddress(s)
	if err != nil || !ValidAddress(a.Address) || hasControl(a.Name) {
		return nil, false
	}
	return a, true
}

// ValidServerURL reports whether s can be the link in the emails: an http or https address with a host and nothing
// that could smuggle something along.
func ValidServerURL(s string) bool {
	if len(s) > 512 || strings.ContainsFunc(s, func(r rune) bool { return r <= ' ' || r > '~' || r == '<' || r == '>' || r == '"' }) {
		return false
	}
	u, err := url.Parse(s)
	return err == nil && (u.Scheme == "http" || u.Scheme == "https") && u.User == nil && validHost(u.Hostname()) &&
		u.RawQuery == "" && u.Fragment == ""
}

// Check says which field of a mail server configuration is wrong, as a short name, or "" when it can be used.
func Check(c config.EmailConfig) string {
	switch {
	case !validHost(c.Host):
		return "host"
	case c.Port < 1 || c.Port > 65535:
		return "port"
	case c.Security != config.EmailStartTLS && c.Security != config.EmailTLS && c.Security != config.EmailPlain,
		c.Security == config.EmailPlain && !isLoopbackName(c.Host):
		return "security"
	case len(c.Username) > 255 || hasControl(c.Username):
		return "username"
	}
	if _, ok := parseFrom(c.From); !ok {
		return "from"
	}
	if !ValidServerURL(c.ServerURL) {
		return "server_url"
	}
	return ""
}
