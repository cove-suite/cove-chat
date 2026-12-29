package bots

import (
	"crypto/sha256"
	"encoding/base64"
	"net"
	"net/url"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"unicode"
	"unicode/utf8"

	"cove/backend/internal/models"
)

// One-step connection of an external app (docs/bots-api.md): the rules of what an app may ask for.

const maxConnectNameRunes = 64

var (
	connectStateRe    = regexp.MustCompile(`^[A-Za-z0-9_-]{16,128}$`)
	connectVerifierRe = regexp.MustCompile(`^[A-Za-z0-9._~-]{43,128}$`)
	connectHostRe     = regexp.MustCompile(`^[A-Za-z0-9_-]+(\.[A-Za-z0-9_-]+)*\.?$`)
)

// ConnectParams are the parameters an app puts on the connection page.
type ConnectParams struct {
	Name                string
	Username            string
	Description         string
	RedirectURI         string
	WebhookURL          string
	Scopes              string // space separated
	State               string
	CodeChallenge       string
	CodeChallengeMethod string
}

// Connect is a connection request that passed every rule.
type Connect struct {
	ConnectParams
	ScopeList []string
	// Host and WebhookHost are what a person is shown: lower case, without the default port.
	Host        string
	WebhookHost string
}

// ValidConnectVerifier reports whether v has the shape of a code verifier.
func ValidConnectVerifier(v string) bool { return connectVerifierRe.MatchString(v) }

// ValidateConnect checks the parameters. On failure it returns the name of the first bad one, else "".
// Plain http is accepted for loopback addresses only with allowLoopbackHTTP (development servers).
func ValidateConnect(p ConnectParams, allowLoopbackHTTP bool) (Connect, string) {
	p.Name = strings.TrimSpace(p.Name)
	p.Username = strings.TrimSpace(p.Username)
	p.Description = strings.TrimSpace(p.Description)
	c := Connect{ConnectParams: p}
	if p.Name == "" || utf8.RuneCountInString(p.Name) > maxConnectNameRunes || !plainText(p.Name, false) {
		return c, "name"
	}
	if !ValidBotName(p.Username) {
		return c, "username"
	}
	if ValidateDescription(p.Description) != nil || !plainText(p.Description, true) {
		return c, "description"
	}
	redirect, ok := connectURL(p.RedirectURI, allowLoopbackHTTP)
	if !ok || strings.ContainsAny(p.RedirectURI, "?#") {
		return c, "redirect_uri"
	}
	c.Host = shownHost(redirect)
	if p.WebhookURL != "" {
		hook, ok := connectURL(p.WebhookURL, allowLoopbackHTTP)
		if !ok || origin(hook) != origin(redirect) {
			return c, "webhook_url"
		}
		c.WebhookHost = shownHost(hook)
	}
	if c.ScopeList, ok = connectScopes(p.Scopes); !ok {
		return c, "scopes"
	}
	if !connectStateRe.MatchString(p.State) {
		return c, "state"
	}
	if b, err := base64.RawURLEncoding.Strict().DecodeString(p.CodeChallenge); err != nil || len(b) != sha256.Size {
		return c, "code_challenge"
	}
	if p.CodeChallengeMethod != "S256" {
		return c, "code_challenge_method"
	}
	return c, ""
}

// hiddenRune reports the letters, marks and selectors that Unicode says are not drawn.
func hiddenRune(r rune) bool {
	return unicode.In(r, unicode.Other_Default_Ignorable_Code_Point, unicode.Variation_Selector)
}

// blankRune reports the other characters that show as nothing: format characters (zero width, soft hyphen, the ones
// that reorder text, tags), private use, line separators and the blank symbols.
func blankRune(r rune) bool {
	switch r {
	case '\u2800', '\ufffc', '\U00016fe4', '\U0001d159':
		return true
	}
	return hiddenRune(r) || unicode.In(r, unicode.Cc, unicode.Cf, unicode.Co, unicode.Zl, unicode.Zp)
}

// visibleRune reports a character that leaves a mark of its own.
func visibleRune(r rune) bool {
	return !blankRune(r) && unicode.In(r, unicode.L, unicode.N, unicode.P, unicode.S)
}

// plainText refuses text that could disguise what is shown: anything that is not drawn or reorders, and text with
// nothing visible in it. What writing needs stays: the joiners (U+200C, U+200D) between two drawn characters, for
// Persian and emoji, and the emoji selectors (U+FE0E, U+FE0F) after one. Empty text passes.
func plainText(s string, lines bool) bool {
	if !utf8.ValidString(s) {
		return false
	}
	seen := false
	runes := []rune(s)
	drawn := func(i int) bool {
		return i >= 0 && i < len(runes) && !blankRune(runes[i]) && !unicode.IsSpace(runes[i])
	}
	for i, r := range runes {
		switch {
		case lines && (r == '\n' || r == '\r'):
		case r == zwnj || r == '\u200d':
			before := i - 1
			if before >= 0 && (runes[before] == '\ufe0e' || runes[before] == '\ufe0f') {
				before--
			}
			if !drawn(before) || !drawn(i+1) {
				return false
			}
		case r == '\ufe0e' || r == '\ufe0f':
			if !drawn(i - 1) {
				return false
			}
		case blankRune(r):
			return false
		}
		seen = seen || visibleRune(r)
	}
	return seen || s == ""
}

// connectURL accepts an absolute https address written in visible ASCII, without user info or fragment, so that
// a browser and this server read the same host from it.
func connectURL(raw string, allowLoopbackHTTP bool) (*url.URL, bool) {
	if raw == "" || len(raw) > MaxURLBytes || strings.ContainsAny(raw, `\#`) {
		return nil, false
	}
	for i := 0; i < len(raw); i++ {
		if raw[i] < 0x21 || raw[i] > 0x7e {
			return nil, false
		}
	}
	u, err := url.Parse(raw)
	if err != nil || u.Opaque != "" || u.User != nil || u.Host == "" || strings.HasSuffix(u.Host, ":") {
		return nil, false
	}
	for _, r := range u.Path {
		if unicode.IsControl(r) {
			return nil, false
		}
	}
	host := u.Hostname()
	if strings.HasPrefix(u.Host, "[") {
		if ip := net.ParseIP(host); ip == nil || ip.To4() != nil {
			return nil, false
		}
	} else if !connectHostRe.MatchString(host) {
		return nil, false
	}
	if port := u.Port(); port != "" {
		if n, err := strconv.Atoi(port); err != nil || n < 1 || n > 65535 {
			return nil, false
		}
	}
	switch u.Scheme {
	case "https":
		return u, true
	case "http":
		h := strings.ToLower(host)
		return u, allowLoopbackHTTP && (h == "localhost" || h == "127.0.0.1" || h == "::1")
	}
	return nil, false
}

// shownHost is the host in lower case, with the port only when it is not the scheme's own.
func shownHost(u *url.URL) string {
	host := strings.ToLower(u.Hostname())
	if strings.Contains(host, ":") {
		host = "[" + host + "]"
	}
	port := u.Port()
	if n, err := strconv.Atoi(port); err == nil {
		port = strconv.Itoa(n)
	}
	if port == "" || (u.Scheme == "https" && port == "443") || (u.Scheme == "http" && port == "80") {
		return host
	}
	return host + ":" + port
}

func origin(u *url.URL) string { return u.Scheme + "://" + shownHost(u) }

// SameConnectOrigin reports whether webhookURL is an address a connected app may have: a well formed one on the same
// origin as its redirect address.
func SameConnectOrigin(redirectURI, webhookURL string, allowLoopbackHTTP bool) bool {
	hook, ok := connectURL(webhookURL, allowLoopbackHTTP)
	if !ok {
		return false
	}
	redirect, err := url.Parse(redirectURI)
	return err == nil && origin(hook) == origin(redirect)
}

// ConnectHost is the host a person is shown for a stored redirect address.
func ConnectHost(redirectURI string) string {
	u, err := url.Parse(redirectURI)
	if err != nil {
		return ""
	}
	return shownHost(u)
}

// connectScopes reads a space separated scope list. Unknown and repeated scopes are refused; none means messages.send.
func connectScopes(raw string) ([]string, bool) {
	out := []string{}
	seen := map[string]bool{}
	for _, s := range strings.Split(raw, " ") {
		if s == "" {
			continue
		}
		known := false
		for _, k := range models.AllBotScopes {
			known = known || s == k
		}
		if !known || seen[s] {
			return nil, false
		}
		seen[s] = true
		out = append(out, s)
	}
	if len(out) == 0 {
		return []string{models.ScopeMessagesSend}, true
	}
	sort.Strings(out)
	return out, true
}
