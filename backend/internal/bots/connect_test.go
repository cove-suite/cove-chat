package bots

import (
	"strings"
	"testing"
)

func connectParams() ConnectParams {
	return ConnectParams{
		Name: "Task board", Username: "taskbot", RedirectURI: "https://app.example.com/cove/callback",
		State: strings.Repeat("s", 16), CodeChallenge: "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM", CodeChallengeMethod: "S256",
	}
}

func TestValidateConnect(t *testing.T) {
	t.Parallel()
	cases := []struct {
		name  string
		edit  func(p *ConnectParams)
		dev   bool
		field string
	}{
		{"plain", func(*ConnectParams) {}, false, ""},
		{"persian name", func(p *ConnectParams) { p.Name = "می\u200cشود" }, false, ""},
		{"no name", func(p *ConnectParams) { p.Name = "  " }, false, "name"},
		{"long name", func(p *ConnectParams) { p.Name = strings.Repeat("a", 65) }, false, "name"},
		{"name with control", func(p *ConnectParams) { p.Name = "a\nb" }, false, "name"},
		{"name that reorders", func(p *ConnectParams) { p.Name = "a\u202eb" }, false, "name"},
		{"capital username", func(p *ConnectParams) { p.Username = "TaskBot" }, false, "username"},
		{"long description", func(p *ConnectParams) { p.Description = strings.Repeat("a", 401) }, false, "description"},
		{"two line description", func(p *ConnectParams) { p.Description = "a\nb" }, false, ""},
		{"http", func(p *ConnectParams) { p.RedirectURI = "http://app.example.com/cb" }, true, "redirect_uri"},
		{"http loopback dev", func(p *ConnectParams) { p.RedirectURI = "http://127.0.0.1:8080/cb" }, true, ""},
		{"http loopback v6 dev", func(p *ConnectParams) { p.RedirectURI = "http://[::1]:8080/cb" }, true, ""},
		{"http loopback real server", func(p *ConnectParams) { p.RedirectURI = "http://127.0.0.1:8080/cb" }, false, "redirect_uri"},
		{"user info", func(p *ConnectParams) { p.RedirectURI = "https://a@app.example.com/cb" }, false, "redirect_uri"},
		{"query", func(p *ConnectParams) { p.RedirectURI += "?a=1" }, false, "redirect_uri"},
		{"empty query", func(p *ConnectParams) { p.RedirectURI += "?" }, false, "redirect_uri"},
		{"fragment", func(p *ConnectParams) { p.RedirectURI += "#x" }, false, "redirect_uri"},
		{"empty fragment", func(p *ConnectParams) { p.RedirectURI += "#" }, false, "redirect_uri"},
		{"control character", func(p *ConnectParams) { p.RedirectURI += "\n" }, false, "redirect_uri"},
		{"encoded control character", func(p *ConnectParams) { p.RedirectURI += "%0a" }, false, "redirect_uri"},
		{"backslash", func(p *ConnectParams) { p.RedirectURI = `https://evil.example\@app.example.com/cb` }, false, "redirect_uri"},
		{"space", func(p *ConnectParams) { p.RedirectURI += " a" }, false, "redirect_uri"},
		{"non-ascii host", func(p *ConnectParams) { p.RedirectURI = "https://аpp.example.com/cb" }, false, "redirect_uri"},
		{"no host", func(p *ConnectParams) { p.RedirectURI = "https:///cb" }, false, "redirect_uri"},
		{"relative", func(p *ConnectParams) { p.RedirectURI = "/cb" }, false, "redirect_uri"},
		{"other scheme", func(p *ConnectParams) { p.RedirectURI = "javascript:alert(1)" }, false, "redirect_uri"},
		{"bad port", func(p *ConnectParams) { p.RedirectURI = "https://app.example.com:99999/cb" }, false, "redirect_uri"},
		{"too long", func(p *ConnectParams) { p.RedirectURI += "/" + strings.Repeat("a", 2048) }, false, "redirect_uri"},
		{"webhook same origin", func(p *ConnectParams) { p.WebhookURL = "HTTPS://APP.Example.com:443/hook?k=1" }, false, ""},
		{"webhook other host", func(p *ConnectParams) { p.WebhookURL = "https://api.example.com/hook" }, false, "webhook_url"},
		{"webhook other port", func(p *ConnectParams) { p.WebhookURL = "https://app.example.com:8443/hook" }, false, "webhook_url"},
		{"webhook other scheme", func(p *ConnectParams) { p.WebhookURL = "http://app.example.com/hook" }, true, "webhook_url"},
		{"webhook user info", func(p *ConnectParams) { p.WebhookURL = "https://a@app.example.com/hook" }, false, "webhook_url"},
		{"webhook fragment", func(p *ConnectParams) { p.WebhookURL = "https://app.example.com/hook#a" }, false, "webhook_url"},
		{"unknown scope", func(p *ConnectParams) { p.Scopes = "messages.send admin" }, false, "scopes"},
		{"repeated scope", func(p *ConnectParams) { p.Scopes = "messages.send messages.send" }, false, "scopes"},
		{"short state", func(p *ConnectParams) { p.State = "abc" }, false, "state"},
		{"state characters", func(p *ConnectParams) { p.State = strings.Repeat("=", 20) }, false, "state"},
		{"short challenge", func(p *ConnectParams) { p.CodeChallenge = "abc" }, false, "code_challenge"},
		{"plain method", func(p *ConnectParams) { p.CodeChallengeMethod = "plain" }, false, "code_challenge_method"},
	}
	for _, c := range cases {
		p := connectParams()
		c.edit(&p)
		if _, field := ValidateConnect(p, c.dev); field != c.field {
			t.Errorf("%s: field = %q, want %q", c.name, field, c.field)
		}
	}
}

func TestValidateConnect_ScopesAndHost(t *testing.T) {
	t.Parallel()
	p := connectParams()
	p.RedirectURI = "https://App.Example.com:443/cb"
	c, field := ValidateConnect(p, false)
	if field != "" || c.Host != "app.example.com" || strings.Join(c.ScopeList, " ") != "messages.send" {
		t.Fatalf("field %q, connect %+v", field, c)
	}
	p.RedirectURI, p.Scopes = "https://app.example.com:8443/cb", " messages.send  members.read "
	c, field = ValidateConnect(p, false)
	if field != "" || c.Host != "app.example.com:8443" || strings.Join(c.ScopeList, " ") != "members.read messages.send" {
		t.Fatalf("field %q, connect %+v", field, c)
	}
}

func TestPlainText(t *testing.T) {
	for _, ok := range []string{"", "Boards", "می\u200cخواهم", "👨\u200d👩\u200d👧", "❤\ufe0f", "🏳\ufe0f\u200d🌈", "a b"} {
		if !plainText(ok, false) {
			t.Errorf("refused %q", ok)
		}
	}
	for _, bad := range []string{
		"a\u200bb", "a\u3164b", "\u2800", "a\u00adb", "a\U000e0041", "a\u2060", "\ufeffa", "a\u200f", "a\u202eb", "a\u034fb", "a\uffa0", "a\ue000",
		"a\u2028b", "a\U000e0100", "\u200cab", "ab\u200c", "a \u200d b", "a\u200c\u200cb", "\ufe0f", "   ", "\u0301", "a\tb",
	} {
		if plainText(bad, false) {
			t.Errorf("accepted %q", bad)
		}
	}
	if !plainText("a\nb", true) || plainText("\n", true) {
		t.Error("line rules")
	}
}
