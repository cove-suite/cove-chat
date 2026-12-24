package tests

import (
	"crypto/sha256"
	"encoding/base64"
	"io"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"testing"
	"time"

	"cove/backend/internal/api"
	"cove/backend/internal/db"
	"cove/backend/internal/models"
)

type ssoEnv struct {
	*tfEnv
	idp   *fakeIdP
	owner string
}

// newSSOEnv is a server with an owner, one provider that makes accounts, and nothing else.
func newSSOEnv(t *testing.T) *ssoEnv {
	t.Helper()
	e := &ssoEnv{tfEnv: newPKEnv(t), idp: newFakeIdP(t)}
	e.handler.SSONet = e.idp.net()
	e.owner = e.member(t, "boss")
	return e
}

func providerBody(changes map[string]any) map[string]any {
	body := map[string]any{
		"name": "Keycloak", "issuer": idpIssuer, "client_id": idpClient, "client_secret": idpSecret,
		"create_accounts": true, "password": testPassword,
	}
	for k, v := range changes {
		body[k] = v
	}
	return body
}

func (e *ssoEnv) add(t *testing.T, changes map[string]any) api.SSOProviderResponse {
	t.Helper()
	status, raw, _ := e.post(t, "/api/admin/sso", e.owner, providerBody(changes))
	if status != 201 {
		t.Fatalf("add provider = %d %s", status, raw)
	}
	if strings.Contains(raw, idpSecret) {
		t.Fatalf("the secret is in the answer: %s", raw)
	}
	return decode[api.SSOProviderResponse](t, raw)
}

// browser keeps cookies and follows nothing by itself. Addresses of the server's web origin go to the test server.
type browser struct {
	base    string
	cookies map[string]string
}

func (e *ssoEnv) browser() *browser { return &browser{base: e.srv.URL, cookies: map[string]string{}} }

func (b *browser) keep(h http.Header) {
	for _, c := range (&http.Response{Header: h}).Cookies() {
		if c.MaxAge < 0 {
			delete(b.cookies, c.Name)
		} else {
			b.cookies[c.Name] = c.Value
		}
	}
}

// get returns the status, where it redirects to and the page.
func (b *browser) get(t *testing.T, address string) (int, string, string) {
	t.Helper()
	req, err := http.NewRequest("GET", strings.Replace(address, testOrigin, b.base, 1), nil)
	if err != nil {
		t.Fatal(err)
	}
	for name, value := range b.cookies {
		req.AddCookie(&http.Cookie{Name: name, Value: value})
	}
	client := &http.Client{CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	res, err := client.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	body, _ := io.ReadAll(res.Body)
	b.keep(res.Header)
	return res.StatusCode, res.Header.Get("Location"), string(body)
}

// start opens the start address and returns where the browser ends up: the provider, or a sign-in error.
func (b *browser) start(t *testing.T, address string) string {
	t.Helper()
	status, location, body := b.get(t, address)
	if status == 302 && strings.HasPrefix(location, testOrigin+"/api/sso/") {
		status, location, body = b.get(t, location)
	}
	if status != 302 {
		t.Fatalf("start = %d %s", status, body)
	}
	return location
}

func startURL(providerID, query string) string {
	return testOrigin + "/api/sso/" + providerID + "/start?" + query
}

func (b *browser) finish(t *testing.T, callback string) string {
	t.Helper()
	status, location, body := b.get(t, callback)
	if status != 302 {
		t.Fatalf("callback = %d %s", status, body)
	}
	return location
}

// signInSSO runs a whole web sign-in and returns where it ended and the browser.
func (e *ssoEnv) signInSSO(t *testing.T, providerID string, u idpUser) (string, *browser) {
	t.Helper()
	b := e.browser()
	address := b.start(t, startURL(providerID, "to=web"))
	if !strings.HasPrefix(address, idpIssuer) {
		return address, b
	}
	return b.finish(t, e.idp.authorize(t, address, u)), b
}

// sso signs in and returns the session token.
func (e *ssoEnv) sso(t *testing.T, providerID string, u idpUser) string {
	t.Helper()
	end, b := e.signInSSO(t, providerID, u)
	if end != testOrigin+"/?sso=done" || b.cookies["cove_session"] == "" || b.cookies["csrf_token"] == "" && len(b.cookies) < 2 {
		t.Fatalf("sso sign-in ended at %q with cookies %v", end, b.cookies)
	}
	return b.cookies["cove_session"]
}

func wantSSOError(t *testing.T, end, key string) {
	t.Helper()
	if want := testOrigin + "/login?sso_error=" + url.QueryEscape("auth.errors."+key); end != want {
		t.Errorf("ended at %q, want %q", end, want)
	}
}

// accounts counts the people, the system account aside.
func (e *ssoEnv) accounts(t *testing.T) int {
	t.Helper()
	users, err := e.db.ListUsers()
	if err != nil {
		t.Fatal(err)
	}
	n := 0
	for _, u := range users {
		if !u.IsSystem && u.Status != "deleted" {
			n++
		}
	}
	return n
}

var ana = idpUser{sub: "sub-ana", preferred: "ana", email: "ana@example.com"}

func TestSSO_WebSignInMakesOneAccount(t *testing.T) {
	t.Parallel()
	e := newSSOEnv(t)
	p := e.add(t, nil)

	_, _, version, _ := e.call(t, "GET", "/api/version", "", nil)
	v := decode[api.VersionResponse](t, version)
	if !v.SignIn.Password || len(v.SignIn.SSO) != 1 || v.SignIn.SSO[0].ID != p.ID || v.SignIn.SSO[0].Name != "Keycloak" {
		t.Fatalf("sign_in = %+v", v.SignIn)
	}

	token := e.sso(t, p.ID, ana)
	status := e.status(t, token)
	if status.HasPassword || len(status.SSO) != 1 || !status.SSO[0].Connected {
		t.Errorf("security = %+v", status)
	}
	u, err := e.store.GetUserByUsername("ana")
	if err != nil || len(u.PwdHash) != 0 || u.ServerRole != "" {
		t.Fatalf("account = %+v %v", u, err)
	}
	// The same `sub` is the same account, whatever the names say now.
	again := e.sso(t, p.ID, idpUser{sub: ana.sub, preferred: "boss", email: "boss@example.com"})
	_, _, me, _ := e.call(t, "GET", "/api/me", again, nil)
	if !strings.Contains(me, u.ID) || e.accounts(t) != 2 {
		t.Errorf("second sign-in: %s, %d accounts", me, e.accounts(t))
	}
	// Another `sub` with the same names is another account.
	e.sso(t, p.ID, idpUser{sub: "sub-other", preferred: "ana", email: ana.email})
	if _, err := e.store.GetUserByUsername("ana2"); err != nil {
		t.Errorf("collision: %v", err)
	}
	e.sso(t, p.ID, idpUser{sub: "sub-boss", preferred: "BOSS"})
	if _, err := e.store.GetUserByUsername("BOSS2"); err != nil {
		t.Errorf("collision ignoring case: %v", err)
	}

	// A password sign-in of an account without one answers like a wrong password.
	code, body, _, _ := e.password(t, "ana", "whatever-password")
	wrong, wrongBody, _, _ := e.password(t, "boss", "whatever-password")
	if code != 401 || code != wrong || body.Error != wrongBody.Error {
		t.Errorf("passwordless login = %d %s, wrong password = %d %s", code, body.Error, wrong, wrongBody.Error)
	}

	_, _, audit, _ := e.call(t, "GET", "/api/admin/audit", e.owner, nil)
	_, _, list, _ := e.call(t, "GET", "/api/admin/sso", e.owner, nil)
	if !strings.Contains(audit, "sso.create") || strings.Contains(audit, idpSecret) || strings.Contains(list, idpSecret) {
		t.Errorf("audit or list: %s %s", audit, list)
	}
	stored, _ := e.store.SSOProviders()
	if strings.Contains(string(stored[0].Secret), idpSecret) {
		t.Error("the secret is stored in the clear")
	}
}

func TestSSO_OwnerlessServerStaysOwnerless(t *testing.T) {
	t.Parallel()
	e := newSSOEnv(t)
	p := e.add(t, nil)
	if err := e.db.SetOwnerID(""); err != nil {
		t.Fatal(err)
	}
	e.sso(t, p.ID, ana)
	u, _ := e.store.GetUserByUsername("ana")
	if u.ServerRole != "" {
		t.Errorf("role = %q", u.ServerRole)
	}
	if owner, _ := e.db.OwnerID(); owner == u.ID {
		t.Error("an SSO account became the owner")
	}
}

func TestSSO_CreateAccountsOffAndRegistrationClosed(t *testing.T) {
	t.Parallel()
	e := newSSOEnv(t)
	p := e.add(t, map[string]any{"create_accounts": false})
	end, _ := e.signInSSO(t, p.ID, ana)
	wantSSOError(t, end, "sso_no_account")
	if e.accounts(t) != 1 {
		t.Error("an account was made")
	}
	status, _, raw, _ := e.call(t, "PATCH", "/api/admin/sso/"+p.ID, e.owner, map[string]any{"create_accounts": true, "password": testPassword})
	if status != 200 {
		t.Fatalf("patch = %d %s", status, raw)
	}
	e.settings.SetRegistrationMode("closed")
	e.sso(t, p.ID, ana)
}

func TestSSO_RefusedAnswers(t *testing.T) {
	t.Parallel()
	past := time.Now().Add(-time.Hour).Unix()
	for name, spoil := range map[string]func(p *fakeIdP){
		"nonce":     func(p *fakeIdP) { p.claims = map[string]any{"nonce": "another"} },
		"no nonce":  func(p *fakeIdP) { p.claims = map[string]any{"nonce": ""} },
		"audience":  func(p *fakeIdP) { p.claims = map[string]any{"aud": "someone-else"} },
		"issuer":    func(p *fakeIdP) { p.claims = map[string]any{"iss": "https://evil.example.com"} },
		"expired":   func(p *fakeIdP) { p.claims = map[string]any{"exp": past} },
		"no sub":    func(p *fakeIdP) { p.claims = map[string]any{"sub": ""} },
		"signature": func(p *fakeIdP) { p.signOther = true },
		"alg none":  func(p *fakeIdP) { p.unsigned = true },
		"error that repeats the secret": func(p *fakeIdP) {
			p.token = func(w http.ResponseWriter, _ *http.Request) bool {
				w.WriteHeader(400)
				_, _ = w.Write([]byte(`{"error":"` + idpSecret + `"}`))
				return true
			}
		},
		"redirect to another host": func(p *fakeIdP) {
			p.token = func(w http.ResponseWriter, r *http.Request) bool {
				http.Redirect(w, r, "https://evil.example.com/token", http.StatusTemporaryRedirect)
				return true
			}
		},
		"endless answer": func(p *fakeIdP) {
			p.token = func(w http.ResponseWriter, _ *http.Request) bool {
				chunk := []byte(strings.Repeat(" ", 1<<16))
				for range 64 {
					if _, err := w.Write(chunk); err != nil {
						break
					}
				}
				_, _ = w.Write([]byte(`{}`))
				return true
			}
		},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			e := newSSOEnv(t)
			p := e.add(t, nil)
			spoil(e.idp)
			end, b := e.signInSSO(t, p.ID, ana)
			wantSSOError(t, end, "sso_failed")
			if e.accounts(t) != 1 || b.cookies["cove_session"] != "" {
				t.Error("signed in all the same")
			}
		})
	}
}

func TestSSO_StateIsBoundAndUsedOnce(t *testing.T) {
	t.Parallel()
	e := newSSOEnv(t)
	p := e.add(t, nil)

	b := e.browser()
	address := b.start(t, startURL(p.ID, "to=web"))
	callback := e.idp.authorize(t, address, ana)
	// Somebody else opens the link: no cookie, or their own. Neither uses the state up.
	wantSSOError(t, e.browser().finish(t, callback), "sso_expired")
	stranger := e.browser()
	stranger.start(t, startURL(p.ID, "to=web"))
	wantSSOError(t, stranger.finish(t, callback), "sso_expired")
	cookie := b.cookies["cove_sso"]
	if end := b.finish(t, callback); end != testOrigin+"/?sso=done" {
		t.Fatalf("own callback = %q", end)
	}
	b.cookies["cove_sso"] = cookie
	wantSSOError(t, b.finish(t, callback), "sso_expired")

	b = e.browser()
	callback = e.idp.authorize(t, b.start(t, startURL(p.ID, "to=web")), ana)
	e.advance(11 * time.Minute)
	wantSSOError(t, b.finish(t, callback), "sso_expired")

	wantSSOError(t, b.finish(t, testOrigin+"/api/sso/done?code=x&state=rubbish"), "sso_expired")

	b = e.browser()
	callback = e.idp.authorize(t, b.start(t, startURL(p.ID, "to=web")), ana)
	state := url.QueryEscape(mustQuery(t, callback, "state"))
	wantSSOError(t, b.finish(t, testOrigin+"/api/sso/done?error=access_denied&error_description=x&state="+state), "sso_cancelled")

	b = e.browser()
	callback = e.idp.authorize(t, b.start(t, startURL(p.ID, "to=web")), ana)
	wantSSOError(t, b.finish(t, callback+"&iss="+url.QueryEscape("https://evil.example.com")), "sso_failed")

	// A link cannot be started with an address.
	wantSSOError(t, e.browser().start(t, startURL(p.ID, "to=link")), "sso_failed")
}

func mustQuery(t *testing.T, address, key string) string {
	t.Helper()
	u, err := url.Parse(address)
	if err != nil {
		t.Fatal(err)
	}
	return u.Query().Get(key)
}

func TestSSO_CookieAndStartHost(t *testing.T) {
	t.Parallel()
	e := newSSOEnv(t)
	p := e.add(t, nil)
	// Another address of the same server: sent to the configured one first, and no cookie yet.
	req, _ := http.NewRequest("GET", e.srv.URL+"/api/sso/"+p.ID+"/start?to=web", nil)
	req.Host = "evil.example.com"
	res, err := http.DefaultTransport.RoundTrip(req)
	if err != nil {
		t.Fatal(err)
	}
	res.Body.Close()
	if res.Header.Get("Location") != startURL(p.ID, "at=1&to=web") || len(res.Cookies()) != 0 {
		t.Errorf("first hop = %q %v", res.Header.Get("Location"), res.Cookies())
	}
	req, _ = http.NewRequest("GET", e.srv.URL+"/api/sso/"+p.ID+"/start?to=web&at=1", nil)
	if res, err = http.DefaultTransport.RoundTrip(req); err != nil {
		t.Fatal(err)
	}
	res.Body.Close()
	cookies := res.Cookies()
	if len(cookies) != 1 || !cookies[0].HttpOnly || !cookies[0].Secure || cookies[0].SameSite != http.SameSiteLaxMode || cookies[0].MaxAge != 600 {
		t.Errorf("cookie = %+v", cookies)
	}
}

func TestSSO_ProviderSwitchedOffOrChangedUnderWay(t *testing.T) {
	t.Parallel()
	for name, change := range map[string]func(t *testing.T, e *ssoEnv, id string){
		"disabled": func(t *testing.T, e *ssoEnv, id string) {
			e.call(t, "PATCH", "/api/admin/sso/"+id, e.owner, map[string]any{"enabled": false, "password": testPassword})
		},
		"removed": func(t *testing.T, e *ssoEnv, id string) {
			e.call(t, "POST", "/api/admin/sso/"+id+"/remove", e.owner, pw(testPassword))
		},
		"secret changed": func(t *testing.T, e *ssoEnv, id string) {
			e.call(t, "PATCH", "/api/admin/sso/"+id, e.owner, map[string]any{"client_secret": "new-one", "password": testPassword})
		},
	} {
		for _, when := range []string{"before return", "while exchanging"} {
			t.Run(name+" "+when, func(t *testing.T) {
				t.Parallel()
				e := newSSOEnv(t)
				p := e.add(t, nil)
				b := e.browser()
				callback := e.idp.authorize(t, b.start(t, startURL(p.ID, "to=web")), ana)
				if when == "before return" {
					change(t, e, p.ID)
				} else {
					e.idp.during = func() { change(t, e, p.ID) }
				}
				wantSSOError(t, b.finish(t, callback), "sso_unavailable")
				if e.accounts(t) != 1 {
					t.Error("an account was made")
				}
			})
		}
	}
}

func TestSSO_AddressGuard(t *testing.T) {
	t.Parallel()
	e := newSSOEnv(t)
	p := e.add(t, nil)
	for _, address := range []string{"127.0.0.1", "10.0.0.5", "192.168.1.2", "169.254.169.254", "100.64.0.1", "::1", "fd00::1", "::ffff:127.0.0.1", "0.0.0.0"} {
		e.idp.resolve(address)
		before := e.idp.dials.Load()
		wantSSOError(t, e.browser().start(t, startURL(p.ID, "to=web")), "sso_failed")
		if e.idp.dials.Load() != before {
			t.Errorf("%s was dialled", address)
		}
	}
	// The name changes between two requests: the check is made on the address that is dialled, every time.
	e.idp.resolve("93.184.216.34", "127.0.0.1")
	before := e.idp.dials.Load()
	b := e.browser()
	if end := b.start(t, startURL(p.ID, "to=web")); !strings.HasPrefix(end, idpIssuer) || e.idp.dials.Load() != before+1 {
		t.Errorf("first lookup is public: %q", end)
	}
	before = e.idp.dials.Load()
	wantSSOError(t, b.start(t, startURL(p.ID, "to=web")), "sso_failed")
	if e.idp.dials.Load() != before {
		t.Error("the changed address was dialled")
	}
	e.idp.resolve("93.184.216.34")
	callback := e.idp.authorize(t, b.start(t, startURL(p.ID, "to=web")), ana)
	e.idp.resolve("93.184.216.34", "127.0.0.1")
	wantSSOError(t, b.finish(t, callback), "sso_failed")

	// Private networks only when the server says so; loopback and link-local never.
	e.idp.resolve("10.0.0.5")
	e.settings.SetSSO(true, true)
	if end := e.browser().start(t, startURL(p.ID, "to=web")); !strings.HasPrefix(end, idpIssuer) {
		t.Errorf("private address allowed by the setting: %q", end)
	}
	for _, address := range []string{"127.0.0.1", "169.254.169.254"} {
		e.idp.resolve(address)
		wantSSOError(t, e.browser().start(t, startURL(p.ID, "to=web")), "sso_failed")
	}
	e.settings.SetSSO(true, false)
	e.idp.resolve("93.184.216.34")

	// Addresses the discovery document names.
	for key, value := range map[string]string{
		"token_endpoint":         "http://idp.example.com/token",
		"jwks_uri":               "file:///etc/passwd",
		"authorization_endpoint": "javascript:alert(1)",
	} {
		e.idp.discovery = map[string]string{key: value}
		wantSSOError(t, e.browser().start(t, startURL(p.ID, "to=web")), "sso_failed")
	}
	// A key or token address inside the network is refused when it is connected to.
	for _, key := range []string{"token_endpoint", "jwks_uri"} {
		e.idp.discovery = map[string]string{key: "https://169.254.169.254/x"}
		end, _ := e.signInSSO(t, p.ID, ana)
		wantSSOError(t, end, "sso_failed")
	}
}

func TestSSO_AdminChecks(t *testing.T) {
	t.Parallel()
	e := newSSOEnv(t)
	for name, c := range map[string]struct {
		changes map[string]any
		status  int
		key     string
	}{
		"http issuer":    {map[string]any{"issuer": "http://idp.example.com"}, 400, "admin.errors.sso_issuer"},
		"address issuer": {map[string]any{"issuer": "https://10.0.0.1"}, 400, "admin.errors.sso_issuer"},
		"localhost":      {map[string]any{"issuer": "https://localhost:8443"}, 400, "admin.errors.sso_issuer"},
		"no name":        {map[string]any{"name": " "}, 400, "admin.errors.sso_name"},
		"no client":      {map[string]any{"client_id": ""}, 400, "admin.errors.sso_client_id"},
		"no secret":      {map[string]any{"client_secret": ""}, 400, "admin.errors.sso_secret_required"},
		"wrong password": {map[string]any{"password": "nope-nope-nope"}, 403, "admin.errors.password_invalid"},
	} {
		status, raw, _ := e.post(t, "/api/admin/sso", e.owner, providerBody(c.changes))
		if status != c.status || !strings.Contains(raw, c.key) {
			t.Errorf("%s = %d %s", name, status, raw)
		}
	}
	p := e.add(t, nil)
	moderator := e.seedModerator(t, e.owner)
	member := e.member(t, "someone")
	for _, token := range []string{moderator, member} {
		for _, r := range [][2]string{{"GET", ""}, {"POST", ""}, {"POST", "/test"}, {"PATCH", "/" + p.ID}, {"POST", "/" + p.ID + "/remove"}} {
			if status, _, raw, _ := e.call(t, r[0], "/api/admin/sso"+r[1], token, providerBody(nil)); status != 403 {
				t.Errorf("%s %s = %d %s", r[0], r[1], status, raw)
			}
		}
	}
	// The issuer stays while people are connected.
	e.sso(t, p.ID, ana)
	status, _, raw, _ := e.call(t, "PATCH", "/api/admin/sso/"+p.ID, e.owner,
		map[string]any{"issuer": "https://other.example.com", "client_secret": "x", "password": testPassword})
	if status != 409 || !strings.Contains(raw, "sso_issuer_in_use") {
		t.Errorf("issuer change = %d %s", status, raw)
	}
	// A test with another issuer never sends the stored secret there.
	status, raw, _ = e.post(t, "/api/admin/sso/test", e.owner, map[string]any{"id": p.ID, "issuer": "https://other.example.com", "password": testPassword})
	if status != 400 || !strings.Contains(raw, "sso_secret_required") {
		t.Errorf("test with another issuer = %d %s", status, raw)
	}
	for range models.MaxSSOProviders - 1 {
		e.add(t, nil)
	}
	status, raw, _ = e.post(t, "/api/admin/sso", e.owner, providerBody(nil))
	if status != 409 || !strings.Contains(raw, "sso_limit") {
		t.Errorf("sixth provider = %d %s", status, raw)
	}
	// Removing keeps the accounts and takes the connections away.
	if status, _, raw, _ := e.call(t, "POST", "/api/admin/sso/"+p.ID+"/remove", e.owner, pw(testPassword)); status != 204 {
		t.Fatalf("remove = %d %s", status, raw)
	}
	u, err := e.store.GetUserByUsername("ana")
	sec, _ := e.store.UserSecurity(u.ID)
	if err != nil || len(sec.SSO) != 0 {
		t.Errorf("after removal: %+v %v", sec, err)
	}
}

func TestSSO_ParallelFirstSignInsMakeOneAccount(t *testing.T) {
	t.Parallel()
	e := newSSOEnv(t)
	p := e.add(t, nil)
	const n = 6
	browsers, callbacks, ends := make([]*browser, n), make([]string, n), make([]string, n)
	for i := range n {
		browsers[i] = e.browser()
		callbacks[i] = e.idp.authorize(t, browsers[i].start(t, startURL(p.ID, "to=web")), ana)
	}
	var wg sync.WaitGroup
	for i := range n {
		wg.Go(func() { _, ends[i], _ = browsers[i].get(t, callbacks[i]) })
	}
	wg.Wait()
	for i, end := range ends {
		if end != testOrigin+"/?sso=done" {
			t.Errorf("sign-in %d ended at %q", i, end)
		}
	}
	if got := e.accounts(t); got != 2 {
		t.Errorf("%d accounts, want the owner and one", got)
	}
}

func TestSSO_DeletedAccountIsRefused(t *testing.T) {
	t.Parallel()
	e := newSSOEnv(t)
	p := e.add(t, nil)
	e.sso(t, p.ID, ana)
	u, _ := e.store.GetUserByUsername("ana")
	u.Status = "deleted"
	if err := e.db.SetUser(u); err != nil {
		t.Fatal(err)
	}
	end, _ := e.signInSSO(t, p.ID, ana)
	wantSSOError(t, end, "sso_refused")
}

func TestSSO_AppSignIn(t *testing.T) {
	t.Parallel()
	e := newSSOEnv(t)
	p := e.add(t, nil)
	verifier := strings.Repeat("v", 43)
	confirm := ""
	app := func(port string) (string, *browser) {
		b := e.browser()
		address := b.start(t, startURL(p.ID, url.Values{
			"to": {"app"}, "challenge": {s256(verifier)}, "state": {"app-state_1"}, "port": {port}, "confirm": {confirm},
		}.Encode()))
		if !strings.HasPrefix(address, idpIssuer) {
			return address, b
		}
		return b.finish(t, e.idp.authorize(t, address, ana)), b
	}
	for port, prefix := range map[string]string{"51000": "http://127.0.0.1:51000/done?", "android": "intent://sign-in?"} {
		end, b := app(port)
		if !strings.HasPrefix(end, prefix) || mustQuery(t, end, "state") != "app-state_1" || b.cookies["cove_session"] != "" {
			t.Fatalf("app sign-in to %s ended at %q", port, end)
		}
		status, raw, _ := e.trade(t, mustQuery(t, end, "code"), verifier)
		if status != 200 {
			t.Fatalf("trade = %d %s", status, raw)
		}
		token := decode[api.LoginResponse](t, raw).Token
		// Only signing in proves nothing about who is at the screen now: the provider may not have asked.
		if status, raw, _ := e.post(t, "/api/me/two-factor/setup", token, pw("")); status != 403 {
			t.Errorf("setup on a fresh app session = %d %s", status, raw)
		}
		confirm = "1"
		end, _ = app(port)
		confirm = ""
		_, raw, _ = e.trade(t, mustQuery(t, end, "code"), verifier)
		token = decode[api.LoginResponse](t, raw).Token
		if status, raw, _ := e.post(t, "/api/me/two-factor/setup", token, pw("")); status != 200 {
			t.Errorf("setup after confirming = %d %s", status, raw)
		}
		e.advance(6 * time.Minute)
		if status, raw, _ := e.post(t, "/api/me/two-factor/setup", token, pw("")); status != 403 || !strings.Contains(raw, "confirm_required") {
			t.Errorf("setup after 6 minutes = %d %s", status, raw)
		}
	}
	for _, port := range []string{"", "80", "65536", "05000", "evil.example.com", "ios"} {
		end, _ := app(port)
		wantSSOError(t, end, "sso_failed")
	}
	end, _ := app("51000")
	e.call(t, "PATCH", "/api/admin/sso/"+p.ID, e.owner, map[string]any{"enabled": false, "password": testPassword})
	if status, raw, _ := e.trade(t, mustQuery(t, end, "code"), verifier); status == 200 {
		t.Errorf("code of a disabled provider = %d %s", status, raw)
	}
}

// link connects the signed-in person of token and returns where it ended.
func (e *ssoEnv) link(t *testing.T, providerID, token string, u idpUser) string {
	t.Helper()
	status, raw, hdr := e.post(t, "/api/me/sso/"+providerID+"/link", token, pw(testPassword))
	if status != 200 {
		t.Fatalf("link = %d %s", status, raw)
	}
	b := e.browser()
	b.keep(hdr)
	b.cookies["cove_session"] = token
	return b.finish(t, e.idp.authorize(t, decode[api.SSOLinkResponse](t, raw).URL, u))
}

func TestSSO_LinkAndUnlink(t *testing.T) {
	t.Parallel()
	e := newSSOEnv(t)
	p := e.add(t, map[string]any{"create_accounts": false})
	bob := e.member(t, "bob")
	eve := e.member(t, "eve")

	if status, raw, _ := e.post(t, "/api/me/sso/"+p.ID+"/link", bob, pw("wrong-password-1")); status != 403 {
		t.Errorf("link with a wrong password = %d %s", status, raw)
	}
	// Eve sends Bob the provider address of her own link: his browser has not her cookie and session, and hers is not
	// his. Nothing is linked either way.
	status, raw, hdr := e.post(t, "/api/me/sso/"+p.ID+"/link", eve, pw(testPassword))
	if status != 200 {
		t.Fatalf("link = %d %s", status, raw)
	}
	callback := e.idp.authorize(t, decode[api.SSOLinkResponse](t, raw).URL, idpUser{sub: "sub-bob"})
	victim := e.browser()
	victim.cookies["cove_session"] = bob
	wantSSOError(t, victim.finish(t, callback), "sso_expired")
	// Even with her cookie, another session does not finish it.
	mixed := e.browser()
	mixed.keep(hdr)
	mixed.cookies["cove_session"] = bob
	wantSSOError(t, mixed.finish(t, callback), "sso_expired")

	if end := e.link(t, p.ID, bob, idpUser{sub: "sub-bob"}); end != testOrigin+"/" {
		t.Fatalf("link ended at %q", end)
	}
	if s := e.status(t, bob); !s.SSO[0].Connected || !s.HasPassword {
		t.Errorf("security = %+v", s)
	}
	wantSSOError(t, e.link(t, p.ID, eve, idpUser{sub: "sub-bob"}), "sso_already_linked")
	if status, raw, _ := e.post(t, "/api/me/sso/"+p.ID+"/link", bob, pw(testPassword)); status != 409 {
		t.Errorf("second link of one provider = %d %s", status, raw)
	}
	e.sso(t, p.ID, idpUser{sub: "sub-bob"})

	if status, raw, _ := e.post(t, "/api/me/sso/"+p.ID+"/unlink", bob, pw(testPassword)); status != 204 {
		t.Fatalf("unlink = %d %s", status, raw)
	}
	if status, raw, _ := e.post(t, "/api/me/sso/"+p.ID+"/unlink", bob, pw(testPassword)); status != 404 {
		t.Errorf("unlink again = %d %s", status, raw)
	}
	end, _ := e.signInSSO(t, p.ID, idpUser{sub: "sub-bob"})
	wantSSOError(t, end, "sso_no_account")
}

func TestSSO_AccountWithoutPassword(t *testing.T) {
	t.Parallel()
	e := newSSOEnv(t)
	p := e.add(t, nil)
	token := e.sso(t, p.ID, ana)

	refuse := func(method, path string, body any) {
		t.Helper()
		status, _, raw, _ := e.call(t, method, path, token, body)
		if status != 403 || !strings.Contains(raw, "security.errors.confirm_required") {
			t.Errorf("%s %s unconfirmed = %d %s", method, path, status, raw)
		}
	}
	refuse("POST", "/api/me/two-factor/setup", pw(""))
	refuse("POST", "/api/me/passkeys/start", pw(testPassword))
	refuse("POST", "/api/me/sso/"+p.ID+"/unlink", pw(""))
	refuse("DELETE", "/api/users/me", pw(""))
	refuse("PATCH", "/api/users/me", map[string]string{"password": "a-new-password-1"})

	b := e.browser()
	b.cookies["cove_session"] = token
	again := func(query string, u idpUser, signedInAgo time.Duration) string {
		t.Helper()
		e.idp.mu.Lock()
		e.idp.claims = map[string]any{"auth_time": time.Now().Add(-signedInAgo).Unix()}
		e.idp.mu.Unlock()
		address := b.start(t, startURL(p.ID, query))
		if asks := mustQuery(t, address, "max_age") == "300"; asks != strings.Contains(query, "confirm=1") {
			t.Errorf("%s: max_age in %q", query, address)
		}
		return b.finish(t, e.idp.authorize(t, address, u))
	}
	// A sign-in nobody was asked for confirms nothing, and neither does an old one or another account.
	again("to=web", ana, 0)
	refuse("POST", "/api/me/two-factor/setup", pw(""))
	wantSSOError(t, again("to=web&confirm=1", ana, time.Hour), "sso_expired")
	refuse("POST", "/api/me/two-factor/setup", pw(""))
	e.sso(t, p.ID, idpUser{sub: "sub-other", preferred: "other"})
	wantSSOError(t, again("to=web&confirm=1", idpUser{sub: "sub-other"}, 0), "sso_other_account")
	wantSSOError(t, again("to=web&confirm=1", idpUser{sub: "sub-unknown"}, 0), "sso_no_account")
	refuse("POST", "/api/me/two-factor/setup", pw(""))
	// Asked again in the browser that has the session, that session is confirmed.
	if end := again("to=web&confirm=1", ana, time.Minute); end != testOrigin+"/?sso=confirmed" || !e.status(t, token).Confirmed || b.cookies["cove_session"] != token {
		t.Fatalf("sign in again ended at %q", end)
	}
	// The only way in cannot be removed.
	status, raw, _ := e.post(t, "/api/me/sso/"+p.ID+"/unlink", token, pw(""))
	if status != 409 || !strings.Contains(raw, "security.errors.last_sign_in") {
		t.Errorf("unlink of the only way = %d %s", status, raw)
	}
	// A passkey is a way in, and confirms too.
	status, raw, _ = e.post(t, "/api/me/passkeys/start", token, pw(""))
	if status != 200 {
		t.Fatalf("passkey start = %d %s", status, raw)
	}
	start := decode[pkStart](t, raw)
	key := newSoftAuth(t)
	if status, raw := e.finishAdd(t, token, start.State, key.attest(t, start.Options.PublicKey.Challenge, start.Options.PublicKey.User.ID), "k"); status != 201 {
		t.Fatalf("add passkey = %d %s", status, raw)
	}
	e.advance(6 * time.Minute)
	refuse("POST", "/api/me/two-factor/setup", pw(""))
	status, raw, _ = e.post(t, "/api/me/passkeys/confirm/start", token, map[string]string{})
	if status != 200 {
		t.Fatalf("confirm start = %d %s", status, raw)
	}
	confirm := decode[pkStart](t, raw)
	assertion := key.assert(t, confirm.Options.PublicKey.Challenge)
	body := map[string]any{"state": confirm.State, "credential": assertion}
	if status, raw, _ := e.post(t, "/api/me/passkeys/confirm", token, body); status != 204 {
		t.Fatalf("confirm = %d %s", status, raw)
	}
	if status, raw, _ := e.post(t, "/api/me/passkeys/confirm", token, body); status != 400 {
		t.Errorf("confirm replayed = %d %s", status, raw)
	}
	if status, raw, _ := e.post(t, "/api/me/sso/"+p.ID+"/unlink", token, pw("")); status != 204 {
		t.Errorf("unlink with a passkey left = %d %s", status, raw)
	}
	// Now the passkey is the only way.
	id := e.status(t, token).Passkeys[0].ID
	status, raw, _ = e.post(t, "/api/me/passkeys/"+id+"/remove", token, pw(""))
	if status != 409 || !strings.Contains(raw, "last_sign_in") {
		t.Errorf("remove the only passkey = %d %s", status, raw)
	}
	// Setting a password.
	status, _, raw, _ = e.call(t, "PATCH", "/api/users/me", token, map[string]string{"password": "a-new-password-1"})
	if status != 200 {
		t.Fatalf("set password = %d %s", status, raw)
	}
	if code, _, raw, _ := e.password(t, "ana", "a-new-password-1"); code != 200 {
		t.Errorf("sign-in with the new password = %d %s", code, raw)
	}
}

// test runs the admin's test sign-in and returns the result page.
func (e *ssoEnv) test(t *testing.T, providerID string) string {
	t.Helper()
	status, raw, _ := e.post(t, "/api/admin/sso/test", e.owner, map[string]any{"id": providerID, "password": testPassword})
	if status != 200 {
		t.Fatalf("test = %d %s", status, raw)
	}
	address := decode[api.SSOTestResponse](t, raw).URL
	b := e.browser()
	callback := e.idp.authorize(t, b.start(t, address), idpUser{sub: "sub-tester"})
	status, _, page := b.get(t, callback)
	if status != 200 || b.cookies["cove_session"] != "" {
		t.Fatalf("test result = %d %s", status, page)
	}
	// The address works once.
	wantSSOError(t, e.browser().start(t, address), "sso_expired")
	return page
}

func (e *ssoEnv) passwords(t *testing.T, token string, on bool) (int, string) {
	t.Helper()
	status, _, raw, _ := e.call(t, "PATCH", "/api/admin/config", token,
		map[string]any{"changes": map[string]any{"security.password_sign_in": on}, "password": testPassword})
	return status, raw
}

func TestSSO_PasswordSignInOff(t *testing.T) {
	t.Parallel()
	e := newSSOEnv(t)
	bob := e.member(t, "bob")
	if status, raw := e.passwords(t, e.owner, false); status != 409 || !strings.Contains(raw, "sso_off_needs_provider") {
		t.Errorf("off without a provider = %d %s", status, raw)
	}
	p := e.add(t, nil)
	if status, raw := e.passwords(t, e.owner, false); status != 409 || !strings.Contains(raw, "sso_off_needs_provider") {
		t.Errorf("off without a test = %d %s", status, raw)
	}
	if page := e.test(t, p.ID); !strings.Contains(page, "Sign-in works") {
		t.Fatalf("page = %s", page)
	}
	if e.accounts(t) != 2 {
		t.Error("a test made an account")
	}
	if status, raw := e.passwords(t, e.owner, false); status != 409 || !strings.Contains(raw, "sso_off_needs_admin") {
		t.Errorf("off without a link = %d %s", status, raw)
	}
	if end := e.link(t, p.ID, e.owner, idpUser{sub: "sub-boss"}); end != testOrigin+"/" {
		t.Fatalf("link ended at %q", end)
	}
	if status, raw := e.passwords(t, e.owner, false); status != 200 {
		t.Fatalf("off = %d %s", status, raw)
	}
	code, body, _, _ := e.password(t, "bob", testPassword)
	if code != 403 || body.Error != "auth.errors.password_off" {
		t.Errorf("member = %d %s", code, body.Error)
	}
	if code, body, _, _ := e.password(t, "bob", "wrong-password-1"); code != 401 || body.Error == "auth.errors.password_off" {
		t.Errorf("wrong password = %d %s", code, body.Error)
	}
	if code, _, raw, _ := e.password(t, "boss", testPassword); code != 200 {
		t.Errorf("owner = %d %s", code, raw)
	}
	if status := e.register(t, "carol", ""); status != 403 {
		t.Errorf("register = %d", status)
	}
	_, _, version, _ := e.call(t, "GET", "/api/version", "", nil)
	if decode[api.VersionResponse](t, version).SignIn.Password {
		t.Error("version still offers passwords")
	}
	// Signed-in people stay, and a password still confirms changes.
	if status, raw, _ := e.post(t, "/api/me/two-factor/setup", bob, pw(testPassword)); status != 200 {
		t.Errorf("confirm with a password while off = %d %s", status, raw)
	}
	// The owner keeps a password, so the connection may go.
	if status, raw, _ := e.post(t, "/api/me/sso/"+p.ID+"/unlink", e.owner, pw(testPassword)); status != 204 {
		t.Errorf("owner unlink = %d %s", status, raw)
	}

	// No enabled, tested provider left: passwords come back by themselves, and go again with it.
	for _, enabled := range []bool{false, true} {
		e.call(t, "PATCH", "/api/admin/sso/"+p.ID, e.owner, map[string]any{"enabled": enabled, "password": testPassword})
		want := 200
		if enabled {
			want = 403
		}
		if code, _, raw, _ := e.password(t, "bob", testPassword); code != want {
			t.Errorf("enabled=%v: member = %d %s", enabled, code, raw)
		}
	}
	// A changed secret is untested.
	e.call(t, "PATCH", "/api/admin/sso/"+p.ID, e.owner, map[string]any{"client_secret": "another", "password": testPassword})
	if code, _, raw, _ := e.password(t, "bob", testPassword); code != 200 {
		t.Errorf("untested provider: member = %d %s", code, raw)
	}
	if status, raw := e.passwords(t, e.owner, true); status != 200 {
		t.Errorf("on = %d %s", status, raw)
	}
}

// Switching passwords off and removing the other way in must never both succeed.
func TestSSO_NoLockoutInParallel(t *testing.T) {
	t.Parallel()
	e := newSSOEnv(t)
	p := e.add(t, nil)
	e.test(t, p.ID)
	u, err := e.store.CreateUser("admin", testPassword, "localhost")
	if err != nil {
		t.Fatal(err)
	}
	if status, _, raw, _ := e.call(t, "PUT", "/api/admin/admins/admin", e.owner, pw(testPassword)); status != 200 {
		t.Fatalf("grant admin = %d %s", status, raw)
	}
	admin := e.login(t, "admin")
	for i := range 8 {
		if end := e.link(t, p.ID, admin, idpUser{sub: "sub-admin"}); end != testOrigin+"/" {
			t.Fatalf("link ended at %q", end)
		}
		var off, unlink int
		var wg sync.WaitGroup
		wg.Go(func() { off, _ = e.passwords(t, admin, false) })
		wg.Go(func() { unlink, _, _ = e.post(t, "/api/me/sso/"+p.ID+"/unlink", admin, pw(testPassword)) })
		wg.Wait()
		sec, _ := e.store.UserSecurity(u.ID)
		_, linked := sec.Link(p.ID)
		if off == 200 && !linked {
			t.Fatalf("round %d: passwords off and no other way in (off %d, unlink %d)", i, off, unlink)
		}
		if linked {
			e.passwords(t, e.owner, true)
			if status, raw, _ := e.post(t, "/api/me/sso/"+p.ID+"/unlink", admin, pw(testPassword)); status != 204 {
				t.Fatalf("clean up = %d %s", status, raw)
			}
		} else {
			e.passwords(t, e.owner, true)
		}
	}
}

func TestSSO_OwnerNeedsAPassword(t *testing.T) {
	t.Parallel()
	e := newSSOEnv(t)
	p := e.add(t, nil)
	e.sso(t, p.ID, ana)
	status, _, raw, _ := e.call(t, "POST", "/api/admin/owner/transfer", e.owner, map[string]string{"username": "ana", "password": testPassword, "confirm": "TRANSFER"})
	if status != 400 || !strings.Contains(raw, "admin.errors.owner_needs_password") {
		t.Errorf("transfer = %d %s", status, raw)
	}
	if err := e.store.RecoverOwner("ana"); err != nil {
		t.Fatal(err)
	}
	u, _ := e.store.GetUserByUsername("ana")
	if owner, _ := e.db.OwnerID(); owner == u.ID {
		t.Error("recovery made it the owner")
	}
	if _, err := e.store.SSOUser("nothing"); err != db.ErrNotFound {
		t.Errorf("unknown link = %v", err)
	}
}

// s256 is the PKCE challenge of a verifier.
func s256(verifier string) string {
	sum := sha256.Sum256([]byte(verifier))
	return base64.RawURLEncoding.EncodeToString(sum[:])
}
