package main

import (
	"crypto/sha256"
	"encoding/base64"
	"io"
	"net/http"
	"net/url"
	"strings"
	"testing"
	"time"
)

type signInResult struct {
	values map[string]string
	err    error
}

// startSignIn runs AppSignIn and returns the address it opened in the "browser".
func startSignIn(t *testing.T, a *App) (*url.URL, chan signInResult) {
	t.Helper()
	opened := make(chan string, 1)
	a.signIn.openURL = func(address string) { opened <- address }
	result := make(chan signInResult, 1)
	go func() {
		values, err := a.AppSignIn("https://chat.example.org/app-sign-in", "Back to <Cove>")
		result <- signInResult{values, err}
	}()
	select {
	case address := <-opened:
		u, err := url.Parse(address)
		if err != nil {
			t.Fatal(err)
		}
		return u, result
	case <-time.After(5 * time.Second):
		t.Fatal("no address was opened")
		return nil, nil
	}
}

func fetch(t *testing.T, method, address string) (int, string) {
	t.Helper()
	req, err := http.NewRequest(method, address, nil)
	if err != nil {
		t.Fatal(err)
	}
	client := &http.Client{Timeout: 5 * time.Second, Transport: &http.Transport{DisableKeepAlives: true}}
	res, err := client.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	body, _ := io.ReadAll(res.Body)
	return res.StatusCode, string(body)
}

func wait(t *testing.T, result chan signInResult) signInResult {
	t.Helper()
	select {
	case r := <-result:
		return r
	case <-time.After(5 * time.Second):
		t.Fatal("sign-in did not end")
		return signInResult{}
	}
}

func TestAppSignInReturnsTheCodeForTheRightState(t *testing.T) {
	a := &App{}
	u, result := startSignIn(t, a)
	q := u.Query()
	if u.Host != "chat.example.org" || u.Path != "/app-sign-in" {
		t.Fatalf("opened %s://%s%s", u.Scheme, u.Host, u.Path)
	}
	base := "http://127.0.0.1:" + q.Get("to")

	for _, bad := range []struct{ method, path string }{
		{http.MethodGet, "/done?code=abc&state=wrong"},
		{http.MethodGet, "/done?code=abc"},
		{http.MethodGet, "/done?state=" + q.Get("state")},
		{http.MethodPost, "/done?code=abc&state=" + q.Get("state")},
		{http.MethodGet, "/?code=abc&state=" + q.Get("state")},
	} {
		if status, _ := fetch(t, bad.method, base+bad.path); status == http.StatusOK {
			t.Fatalf("%s %s was accepted", bad.method, strings.SplitN(bad.path, "?", 2)[0])
		}
	}

	status, body := fetch(t, http.MethodGet, base+"/done?code=abc&state="+q.Get("state"))
	if status != http.StatusOK || !strings.Contains(body, "Back to &lt;Cove&gt;") || strings.Contains(body, "http") {
		t.Fatalf("unexpected page: %d %q", status, body)
	}
	r := wait(t, result)
	if r.err != nil || r.values["code"] != "abc" {
		t.Fatalf("result: %v", r.err)
	}
	sum := sha256.Sum256([]byte(r.values["verifier"]))
	if len(r.values["verifier"]) != 43 || base64.RawURLEncoding.EncodeToString(sum[:]) != q.Get("challenge") {
		t.Fatal("the verifier does not match the challenge")
	}
	// The listener is closed afterwards.
	client := &http.Client{Timeout: 2 * time.Second, Transport: &http.Transport{DisableKeepAlives: true}}
	if res, err := client.Get(base + "/done"); err == nil {
		res.Body.Close()
		t.Fatal("the listener is still open")
	}
}

func TestAppSignInStopsOnCancelTimeoutAndASecondStart(t *testing.T) {
	a := &App{}
	_, first := startSignIn(t, a)
	_, second := startSignIn(t, a)
	if r := wait(t, first); r.err != errSignInCancelled {
		t.Fatalf("first: %v", r.err)
	}
	a.CancelAppSignIn()
	if r := wait(t, second); r.err != errSignInCancelled {
		t.Fatalf("second: %v", r.err)
	}
	a.signIn.timeout = 20 * time.Millisecond
	_, third := startSignIn(t, a)
	if r := wait(t, third); r.err != errSignInTimedOut {
		t.Fatalf("third: %v", r.err)
	}
}

func TestAppSignInOnlyOpensHTTPSOrLocalhost(t *testing.T) {
	for address, ok := range map[string]bool{
		"https://chat.example.org/app-sign-in": true,
		"http://localhost:5173/app-sign-in":    true,
		"http://127.0.0.1:4000/app-sign-in":    true,
		"http://chat.example.org/app-sign-in":  false,
		"http://localhost.example.org/":        false,
		"https://user@chat.example.org/":       false,
		"file:///etc/passwd":                   false,
		"cove://sign-in":                       false,
		"":                                     false,
	} {
		if _, err := appSignInAddress(address); (err == nil) != ok {
			t.Errorf("%q: accepted = %v, want %v", address, err == nil, ok)
		}
	}
}

func TestSingleSignOnOnlyUsesTheServerInUse(t *testing.T) {
	a := &App{config: Config{ServerURL: "https://chat.example.org"}}
	opened := make(chan string, 1)
	a.signIn.openURL = func(address string) { opened <- address }

	for _, address := range []string{
		"https://evil.example.org/api/sso/x/start?to=app",
		"https://chat.example.org.evil.example/api/sso/x/start?to=app",
		"http://chat.example.org/api/sso/x/start?to=app",
		"file:///etc/passwd",
	} {
		if _, err := a.AppSignIn(address, "done"); err == nil {
			t.Errorf("%q was accepted by AppSignIn", address)
		}
		if a.OpenServerPage(address) == nil {
			t.Errorf("%q was accepted by OpenServerPage", address)
		}
	}
	if len(opened) != 0 {
		t.Fatal("an address was opened")
	}

	if err := a.OpenServerPage("https://chat.example.org/api/sso/link/abc"); err != nil || <-opened != "https://chat.example.org/api/sso/link/abc" {
		t.Fatalf("the server's own page was not opened: %v", err)
	}

	result := make(chan signInResult, 1)
	go func() {
		values, err := a.AppSignIn("https://chat.example.org/api/sso/x/start?to=app", "done")
		result <- signInResult{values, err}
	}()
	select {
	case address := <-opened:
		u, err := url.Parse(address)
		if err != nil {
			t.Fatal(err)
		}
		q := u.Query()
		if q.Get("to") != "app" || q.Get("port") == "" || q.Get("challenge") == "" || q.Get("state") == "" {
			t.Fatal("the start address is missing a parameter")
		}
		fetch(t, http.MethodGet, "http://127.0.0.1:"+q.Get("port")+"/done?code=abc&state="+q.Get("state"))
	case <-time.After(5 * time.Second):
		t.Fatal("no address was opened")
	}
	if r := wait(t, result); r.err != nil || r.values["code"] != "abc" {
		t.Fatalf("result: %v", r.err)
	}
}
