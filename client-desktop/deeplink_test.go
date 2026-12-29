package main

import (
	"net/url"
	"strings"
	"testing"
	"time"
)

func deepLinkFor(server, path string) string {
	return "cove://open?server=" + url.QueryEscape(server) + "&path=" + url.QueryEscape(path)
}

func TestParseDeepLink(t *testing.T) {
	for _, path := range []string{"/c/abc", "/c/A-b_9/m/x-1", "/c/abc/call", "/c/" + strings.Repeat("a", 128)} {
		link, err := parseDeepLink(deepLinkFor("https://chat.example.com", path))
		if err != nil || link.path != path || link.server.Host != "chat.example.com" {
			t.Errorf("%q: %v", path, err)
		}
	}
	if _, err := parseDeepLink("cove://open/?server=http%3A%2F%2F192.168.1.5%3A8080%2F&path=%2Fc%2Fa"); err != nil {
		t.Errorf("trailing slashes and a port: %v", err)
	}

	good := deepLinkFor("https://chat.example.com", "/c/a")
	bad := []string{
		"", "cove://", "cove://open", "cove://sign-in?code=1&state=2", "cove://stickers/abc",
		strings.Replace(good, "cove:", "http:", 1),
		strings.Replace(good, "//open?", "//open.evil?", 1),
		strings.Replace(good, "//open?", "//user@open?", 1),
		strings.Replace(good, "//open?", "//open:80?", 1),
		strings.Replace(good, "//open?", "//open/x?", 1),
		strings.Replace(good, "cove://open?", "cove:open?", 1),
		good + "#x", good + "&extra=1", good + "&path=%2Fc%2Fb", good + "&server=https%3A%2F%2Fevil.example",
		good + "&x=" + strings.Repeat("a", maxDeepLink),
		deepLinkFor("ftp://chat.example.com", "/c/a"),
		deepLinkFor("javascript:alert(1)", "/c/a"),
		deepLinkFor("chat.example.com", "/c/a"),
		deepLinkFor("https://", "/c/a"),
		deepLinkFor("https://user:pw@chat.example.com", "/c/a"),
		deepLinkFor("https://chat.example.com/path", "/c/a"),
		deepLinkFor("https://chat.example.com?q=1", "/c/a"),
		deepLinkFor("https://chat.example.com#f", "/c/a"),
		deepLinkFor("https://ch%C3%A4t.example", "/c/a"),
	}
	for _, path := range []string{"", "/", "/c", "/c/", "/c/a/", "/c/a/m", "/c/a/m/", "/c/a/x", "/c/a/call/", "/c/../admin",
		"/c/a?x=1", "/c/a#x", "/c/a b", "/c/%41", "//evil.example/c/a", "/c/a\n", "/c/" + strings.Repeat("a", 129)} {
		bad = append(bad, deepLinkFor("https://chat.example.com", path))
	}
	for _, raw := range bad {
		if link, err := parseDeepLink(raw); err == nil {
			t.Errorf("accepted %q as %q on %q", raw, link.path, link.server)
		}
	}
}

func TestTakeDeepLink(t *testing.T) {
	a := &App{config: Config{ServerURL: "https://chat.example.com"}}
	if got := a.TakeDeepLink(); len(got) != 0 {
		t.Fatalf("nothing waiting: %v", got)
	}

	a.receiveArgs([]string{"--open-link", deepLinkFor("https://CHAT.example.com", "/c/a/call")})
	if got := a.TakeDeepLink(); got["path"] != "/c/a/call" || got["other_host"] != "" {
		t.Fatalf("own server: %v", got)
	}
	if got := a.TakeDeepLink(); len(got) != 0 {
		t.Fatalf("taken once: %v", got)
	}

	for _, server := range []string{"https://other.example", "http://chat.example.com", "https://chat.example.com:8443"} {
		a.receiveDeepLink(deepLinkFor(server, "/c/a"))
		if got := a.TakeDeepLink(); got["path"] != "" || got["other_host"] == "" {
			t.Errorf("%s: %v", server, got)
		}
	}

	a.receiveDeepLink(deepLinkFor("https://chat.example.com", "/c/a"))
	a.links.at = time.Now().Add(-deepLinkLife - time.Second)
	if got := a.TakeDeepLink(); len(got) != 0 {
		t.Fatalf("an old link is dropped: %v", got)
	}

	a.receiveDeepLink("cove://open?server=nonsense")
	if a.links.pending != nil {
		t.Fatal("an invalid link was kept")
	}
}

func TestLaunchedByLink(t *testing.T) {
	if !launchedByLink([]string{"--open-link", "cove://open"}) || launchedByLink([]string{"--hidden"}) || launchedByLink(nil) || launchedByLink([]string{"x", "--open-link"}) {
		t.Fatal("only the registered first argument counts")
	}
}
