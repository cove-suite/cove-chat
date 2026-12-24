package tests

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"cove/backend/internal/api"
	"cove/backend/internal/apistd"
	"cove/backend/internal/db"
	"cove/backend/internal/models"
	"cove/backend/internal/ws"

	"github.com/coder/websocket"
)

// newPKEnv is a server whose web address is https://chat.test, so passkeys work.
func newPKEnv(t *testing.T) *tfEnv {
	t.Helper()
	e := newTFEnv(t)
	e.handler.FrontendOrigin = testOrigin
	return e
}

type pkStart struct {
	Error   string `json:"error"`
	State   string `json:"state"`
	Options struct {
		PublicKey struct {
			Challenge string `json:"challenge"`
			RPID      string `json:"rpId"`
			RP        struct {
				ID string `json:"id"`
			} `json:"rp"`
			User struct {
				ID string `json:"id"`
			} `json:"user"`
			UserVerification       string           `json:"userVerification"`
			Attestation            string           `json:"attestation"`
			AllowCredentials       []map[string]any `json:"allowCredentials"`
			ExcludeCredentials     []map[string]any `json:"excludeCredentials"`
			AuthenticatorSelection map[string]any   `json:"authenticatorSelection"`
		} `json:"publicKey"`
	} `json:"options"`
}

// post sends body and returns the status, the raw answer and the headers.
func (e *tfEnv) post(t *testing.T, path, token string, body any) (int, string, http.Header) {
	t.Helper()
	status, _, raw, hdr := e.call(t, "POST", path, token, body)
	return status, raw, hdr
}

func decode[T any](t *testing.T, raw string) (out T) {
	t.Helper()
	if err := json.Unmarshal([]byte(raw), &out); err != nil {
		t.Fatalf("decode %q: %v", raw, err)
	}
	return out
}

func (e *tfEnv) passkeyStart(t *testing.T, token string) pkStart {
	t.Helper()
	status, raw, hdr := e.post(t, "/api/me/passkeys/start", token, pw(testPassword))
	if status != 200 || hdr.Get("Cache-Control") != "no-store" {
		t.Fatalf("passkey start = %d %s", status, raw)
	}
	return decode[pkStart](t, raw)
}

func (e *tfEnv) finishAdd(t *testing.T, token, state string, credential any, name string) (int, string) {
	t.Helper()
	status, raw, _ := e.post(t, "/api/me/passkeys", token, map[string]any{"state": state, "credential": credential, "name": name})
	return status, raw
}

// addPasskey registers a new software authenticator for the signed-in person.
func (e *tfEnv) addPasskey(t *testing.T, token string) (*softAuth, api.PasskeyResponse) {
	t.Helper()
	a := newSoftAuth(t)
	start := e.passkeyStart(t, token)
	o := start.Options.PublicKey
	status, raw := e.finishAdd(t, token, start.State, a.attest(t, o.Challenge, o.User.ID), "  Test key ")
	if status != 201 {
		t.Fatalf("add passkey = %d %s", status, raw)
	}
	return a, decode[api.PasskeyResponse](t, raw)
}

func (e *tfEnv) signInStart(t *testing.T, challenge string) pkStart {
	t.Helper()
	body := map[string]string{}
	if challenge != "" {
		body["challenge"] = challenge
	}
	status, raw, _ := e.post(t, "/api/login/passkey/start", "", body)
	if status != 200 {
		t.Fatalf("sign-in start = %d %s", status, raw)
	}
	return decode[pkStart](t, raw)
}

func (e *tfEnv) signInFinish(t *testing.T, state string, credential any, appChallenge string) (int, string, http.Header) {
	t.Helper()
	body := map[string]any{"state": state, "credential": credential}
	if appChallenge != "" {
		body["app"] = map[string]string{"challenge": appChallenge}
	}
	return e.post(t, "/api/login/passkey/finish", "", body)
}

// signIn runs a whole passkey sign-in.
func (e *tfEnv) signIn(t *testing.T, a *softAuth) (int, string) {
	t.Helper()
	start := e.signInStart(t, "")
	status, raw, _ := e.signInFinish(t, start.State, a.assert(t, start.Options.PublicKey.Challenge), "")
	return status, raw
}

func (e *tfEnv) member(t *testing.T, name string) string {
	t.Helper()
	e.mustRegister(t, name)
	return e.login(t, name)
}

func wantError(t *testing.T, what string, status int, raw string, wantStatus int, key string) {
	t.Helper()
	if status != wantStatus || !strings.Contains(raw, `"error":"`+key+`"`) {
		t.Fatalf("%s = %d %s, want %d %s", what, status, raw, wantStatus, key)
	}
}

func TestPasskey_RegisterAndSignIn(t *testing.T) {
	t.Parallel()
	e := newPKEnv(t)
	token := e.member(t, "alice")

	status, raw, _ := e.post(t, "/api/me/passkeys/start", token, pw("wrong-password"))
	wantError(t, "start with a wrong password", status, raw, 403, "admin.errors.password_invalid")
	if s := e.status(t, token); s.Passkeys == nil || len(s.Passkeys) != 0 || s.Protection.Required {
		t.Fatalf("status = %+v", s)
	}

	start := e.passkeyStart(t, token)
	o := start.Options.PublicKey
	if o.RP.ID != testRPID || o.AuthenticatorSelection["userVerification"] != "required" ||
		o.AuthenticatorSelection["residentKey"] != "required" || o.Attestation != "none" || len(o.ExcludeCredentials) != 0 {
		t.Fatalf("options = %+v", o)
	}
	a := newSoftAuth(t)
	cred := a.attest(t, o.Challenge, o.User.ID)
	// A bad name does not use up the ceremony.
	for _, name := range []string{"   ", strings.Repeat("x", 41)} {
		status, raw := e.finishAdd(t, token, start.State, cred, name)
		wantError(t, "bad name", status, raw, 400, "security.errors.passkey_invalid")
	}
	before := e.notices(t, "alice")
	status, raw = e.finishAdd(t, token, start.State, cred, strings.Repeat("é", 40))
	if status != 201 {
		t.Fatalf("add = %d %s", status, raw)
	}
	added := decode[api.PasskeyResponse](t, raw)
	if e.notices(t, "alice") != before+1 {
		t.Fatal("no notice for a new passkey")
	}
	status, raw = e.finishAdd(t, token, start.State, cred, "again")
	wantError(t, "replayed registration", status, raw, 400, "security.errors.passkey_invalid")
	if o := e.passkeyStart(t, token).Options.PublicKey; len(o.ExcludeCredentials) != 1 {
		t.Fatalf("exclude = %v", o.ExcludeCredentials)
	}

	// Sign-in names no account, and needs neither password nor code.
	in := e.signInStart(t, "")
	if p := in.Options.PublicKey; len(p.AllowCredentials) != 0 || p.RPID != testRPID || p.UserVerification != "required" {
		t.Fatalf("sign-in options = %+v", p)
	}
	assertion := a.assert(t, in.Options.PublicKey.Challenge)
	status, raw, hdr := e.signInFinish(t, in.State, assertion, "")
	if status != 200 || len(hdr.Values("Set-Cookie")) != 2 || !strings.Contains(raw, `"username":"alice"`) || !strings.Contains(raw, `"token":"`) {
		t.Fatalf("sign-in = %d %s", status, raw)
	}
	s := e.status(t, token)
	if len(s.Passkeys) != 1 || s.Passkeys[0].ID != added.ID || s.Passkeys[0].LastUsedAt == nil {
		t.Fatalf("passkeys = %+v", s.Passkeys)
	}
	status, raw, _ = e.signInFinish(t, in.State, assertion, "")
	wantError(t, "replayed sign-in", status, raw, 401, "auth.errors.passkey_failed")
	// Nor with a fresh signature over the used state.
	status, raw, _ = e.signInFinish(t, in.State, a.assert(t, in.Options.PublicKey.Challenge), "")
	wantError(t, "used state", status, raw, 401, "auth.errors.passkey_failed")

	// Turning two-step on and off leaves passkeys alone.
	e.enable(t, token)
	if status, _, _ := e.post(t, "/api/me/two-factor/disable", token, pw(testPassword)); status != 204 {
		t.Fatalf("disable = %d", status)
	}
	if status, raw := e.signIn(t, a); status != 200 {
		t.Fatalf("sign-in after two-step off = %d %s", status, raw)
	}

	// Removing.
	status, raw, _ = e.post(t, "/api/me/passkeys/"+added.ID+"/remove", token, pw("wrong-password"))
	wantError(t, "remove with a wrong password", status, raw, 403, "admin.errors.password_invalid")
	other := e.member(t, "bob")
	if status, raw, _ := e.post(t, "/api/me/passkeys/"+added.ID+"/remove", other, pw(testPassword)); status != 404 {
		t.Fatalf("remove someone else's = %d %s", status, raw)
	}
	before = e.notices(t, "alice")
	if status, raw, _ := e.post(t, "/api/me/passkeys/"+added.ID+"/remove", token, pw(testPassword)); status != 204 {
		t.Fatalf("remove = %d %s", status, raw)
	}
	if e.notices(t, "alice") != before+1 {
		t.Fatal("no notice for a removed passkey")
	}
	status, raw = e.signIn(t, a)
	wantError(t, "removed passkey", status, raw, 401, "auth.errors.passkey_failed")

	// Ten at most.
	for range 10 {
		e.addPasskey(t, token)
	}
	status, raw, _ = e.post(t, "/api/me/passkeys/start", token, pw(testPassword))
	wantError(t, "eleventh", status, raw, 409, "security.errors.passkey_limit")
}

func TestPasskey_Refusals(t *testing.T) {
	t.Parallel()
	e := newPKEnv(t)
	e.member(t, "owner") // an owner cannot delete their account
	token := e.member(t, "alice")
	a, _ := e.addPasskey(t, token)

	// Registration checks origin, relying party, user verification, the state's age and whose it is.
	bob := e.member(t, "bob")
	for name, c := range map[string]struct {
		change func(*softAuth)
		late   time.Duration
		by     string
	}{
		"wrong origin":   {change: func(s *softAuth) { s.origin = "https://evil.test" }},
		"wrong rp id":    {change: func(s *softAuth) { s.rpID = "evil.test" }},
		"no user check":  {change: func(s *softAuth) { s.noUV = true }},
		"expired":        {late: 5 * time.Minute},
		"another person": {by: bob},
	} {
		start := e.passkeyStart(t, token)
		s := newSoftAuth(t)
		if c.change != nil {
			c.change(s)
		}
		cred := s.attest(t, start.Options.PublicKey.Challenge, start.Options.PublicKey.User.ID)
		e.advance(c.late)
		by := token
		if c.by != "" {
			by = c.by
		}
		status, raw := e.finishAdd(t, by, start.State, cred, "key")
		wantError(t, name, status, raw, 400, "security.errors.passkey_invalid")
	}

	fail := func(what string, state string, cred any) {
		t.Helper()
		status, raw, hdr := e.signInFinish(t, state, cred, "")
		wantError(t, what, status, raw, 401, "auth.errors.passkey_failed")
		if len(hdr.Values("Set-Cookie")) != 0 {
			t.Fatalf("%s set cookies", what)
		}
	}
	try := func(what string, change func(*softAuth)) {
		t.Helper()
		s := *a
		change(&s)
		s.counter += 100
		start := e.signInStart(t, "")
		fail(what, start.State, s.assert(t, start.Options.PublicKey.Challenge))
	}
	try("wrong origin", func(s *softAuth) { s.origin = "https://evil.test" })
	try("wrong rp id", func(s *softAuth) { s.rpID = "evil.test" })
	try("no user verification", func(s *softAuth) { s.noUV = true })
	try("unknown account", func(s *softAuth) { s.handle = []byte("nobody") })
	try("no user handle", func(s *softAuth) { s.handle = nil })
	try("another account's handle", func(s *softAuth) { s.handle = []byte(e.userID(t, "bob")) })
	try("unknown credential", func(s *softAuth) { other := newSoftAuth(t); s.key, s.id = other.key, other.id })
	try("wrong key", func(s *softAuth) { s.key = newSoftAuth(t).key })

	start := e.signInStart(t, "")
	cred := a.assert(t, start.Options.PublicKey.Challenge)
	fail("damaged state", start.State[:len(start.State)-2]+"AA", cred)
	fail("challenge of another state", e.signInStart(t, "").State, cred)
	fail("registration state", e.passkeyStart(t, token).State, cred)
	fail("junk credential", start.State, map[string]any{"id": "x"})
	e.advance(5 * time.Minute)
	fail("expired state", start.State, cred)

	// A counter that does not move forward means the key may be copied.
	if status, raw := e.signIn(t, a); status != 200 {
		t.Fatalf("sign-in = %d %s", status, raw)
	}
	stored := a.counter
	a.counter = stored - 1
	status, raw := e.signIn(t, a)
	wantError(t, "clone warning", status, raw, 401, "auth.errors.passkey_failed")
	a.counter = stored
	if status, raw := e.signIn(t, a); status != 200 {
		t.Fatalf("after the clone warning = %d %s", status, raw)
	}

	// Storage errors fail closed.
	start = e.signInStart(t, "")
	e.engine.broken.Store(true)
	status, raw, hdr := e.signInFinish(t, start.State, a.assert(t, start.Options.PublicKey.Challenge), "")
	e.engine.broken.Store(false)
	if status != 500 || len(hdr.Values("Set-Cookie")) != 0 || strings.Contains(raw, "disk") {
		t.Fatalf("broken storage = %d %s", status, raw)
	}

	// A deleted account.
	resp := e.do(t, "DELETE", "/api/users/me", token, pw(testPassword))
	wantStatus(t, resp, 200)
	resp.Body.Close()
	status, raw = e.signIn(t, a)
	wantError(t, "deleted account", status, raw, 401, "auth.errors.passkey_failed")
}

func TestPasskey_OffAndUnavailable(t *testing.T) {
	t.Parallel()
	e := newPKEnv(t)
	owner := e.member(t, "owner")
	token := e.member(t, "alice")
	a, added := e.addPasskey(t, token)
	e.settings.SetSignIn(true, "everyone", 7)

	version := func() api.VersionResponse {
		resp := e.do(t, "GET", "/api/version", "", nil)
		var v api.VersionResponse
		readJSON(t, resp, &v)
		return v
	}
	if v := version(); !slices.Contains(v.Capabilities, apistd.CapPasskeys) || v.AppSignInURL != testOrigin+"/app-sign-in" {
		t.Fatalf("version = %+v", v)
	}

	check := func(what string) {
		t.Helper()
		if v := version(); slices.Contains(v.Capabilities, apistd.CapPasskeys) || v.AppSignInURL != "" {
			t.Fatalf("%s: version = %+v", what, v)
		}
		for path, by := range map[string]string{
			"/api/login/passkey/start": "", "/api/login/passkey/finish": "",
			"/api/me/passkeys/start": token, "/api/me/passkeys": token, "/api/me/passkeys/" + added.ID + "/remove": token,
		} {
			status, raw, _ := e.post(t, path, by, pw(testPassword))
			wantError(t, what+" "+path, status, raw, 403, "security.errors.passkeys_off")
		}
		// A passkey is no second step now, so the password alone works and nobody is locked out.
		if status, _, raw, _ := e.password(t, "alice", testPassword); status != 200 {
			t.Fatalf("%s: password sign-in = %d %s", what, status, raw)
		}
		if s := e.status(t, token); len(s.Passkeys) != 1 || !s.Protection.Required {
			t.Fatalf("%s: status = %+v", what, s)
		}
	}

	patch := func(on bool) {
		t.Helper()
		resp := e.do(t, "PATCH", "/api/admin/config", owner, map[string]any{"changes": map[string]any{"security.passkeys": on}})
		wantStatus(t, resp, 200)
		resp.Body.Close()
	}
	// The live settings come from the file, so keep the rule there too.
	resp := e.do(t, "PATCH", "/api/admin/config", owner, map[string]any{"changes": map[string]any{"security.require_protection": "everyone"}})
	wantStatus(t, resp, 200)
	resp.Body.Close()
	patch(false)
	check("off")
	patch(true)
	if status, raw := e.signIn(t, a); status != 200 {
		t.Fatalf("saved passkey after switching on again = %d %s", status, raw)
	}
	for _, origin := range []string{"http://chat.test", "https://192.168.1.10", "http://localhost:5173", ""} {
		e.handler.FrontendOrigin = origin
		check("origin " + origin)
	}
}

func TestPasskey_SecondStepMethods(t *testing.T) {
	t.Parallel()
	e := newPKEnv(t)
	e.member(t, "owner") // so the others are ordinary members
	i := 0
	for _, twoStep := range []bool{false, true} {
		for _, hasKey := range []bool{false, true} {
			for _, available := range []bool{false, true} {
				for _, rule := range []string{"nobody", "team", "everyone"} {
					for _, staff := range []bool{false, true} {
						i++
						name := "u" + strings.Repeat("x", i%3) + string(rune('a'+i%26)) + string(rune('a'+i/26))
						if _, err := e.store.CreateUser(name, testPassword, "chat.test"); err != nil {
							t.Fatal(err)
						}
						e.settings.SetSignIn(true, "nobody", 7)
						e.handler.FrontendOrigin = testOrigin
						token := e.login(t, name)
						if hasKey {
							e.addPasskey(t, token)
						}
						if twoStep {
							e.enable(t, token)
						}
						if staff {
							if err := e.store.SetServerRole(e.userID(t, name), models.ServerRoleModerator); err != nil {
								t.Fatal(err)
							}
						}
						e.settings.SetSignIn(available, rule, 7)

						key := hasKey && available
						covered := rule == "everyone" || rule == "team" && staff
						var want []string
						switch {
						case twoStep && key:
							want = []string{"code", "passkey"}
						case twoStep:
							want = []string{"code"}
						case key && covered:
							want = []string{"passkey"}
						}
						status, _, raw, _ := e.password(t, name, testPassword)
						got := decode[api.SecondStepRequiredResponse](t, raw)
						if want == nil {
							if status != 200 {
								t.Errorf("two-step %v key %v available %v %s staff %v: %d %s", twoStep, hasKey, available, rule, staff, status, raw)
							}
						} else if status != 403 || !slices.Equal(got.Methods, want) || got.Challenge == "" {
							t.Errorf("two-step %v key %v available %v %s staff %v: %d %s, want %v", twoStep, hasKey, available, rule, staff, status, raw, want)
						}
					}
				}
			}
		}
	}
}

func TestPasskey_AsSecondStep(t *testing.T) {
	t.Parallel()
	e := newPKEnv(t)
	alice := e.member(t, "alice")
	a, _ := e.addPasskey(t, alice)
	bob := e.member(t, "bob")
	b, _ := e.addPasskey(t, bob)
	e.enable(t, alice)

	challenge := e.challenge(t, "alice")
	start := e.signInStart(t, challenge)
	if len(start.Options.PublicKey.AllowCredentials) != 1 {
		t.Fatalf("allowCredentials = %v", start.Options.PublicKey.AllowCredentials)
	}
	// Another account's passkey does not finish it, with its own handle or with a forged one.
	status, raw, _ := e.signInFinish(t, start.State, b.assert(t, start.Options.PublicKey.Challenge), "")
	wantError(t, "another account", status, raw, 401, "auth.errors.passkey_failed")
	start = e.signInStart(t, challenge)
	forged := *b
	forged.handle = a.handle
	status, raw, _ = e.signInFinish(t, start.State, forged.assert(t, start.Options.PublicKey.Challenge), "")
	wantError(t, "another account, forged handle", status, raw, 401, "auth.errors.passkey_failed")

	start = e.signInStart(t, challenge)
	if status, raw, _ := e.signInFinish(t, start.State, a.assert(t, start.Options.PublicKey.Challenge), ""); status != 200 || !strings.Contains(raw, `"username":"alice"`) {
		t.Fatalf("second step = %d %s", status, raw)
	}

	// A new password ends a started second step.
	start = e.signInStart(t, e.challenge(t, "alice"))
	resp := e.do(t, "PATCH", "/api/users/me", alice, map[string]string{"old_password": testPassword, "password": "another-long-password"})
	wantStatus(t, resp, 200)
	resp.Body.Close()
	status, raw, _ = e.signInFinish(t, start.State, a.assert(t, start.Options.PublicKey.Challenge), "")
	wantError(t, "password changed", status, raw, 401, "auth.errors.passkey_failed")
	status, raw, _ = e.post(t, "/api/login/passkey/start", "", map[string]string{"challenge": challenge})
	wantError(t, "old challenge", status, raw, 401, "auth.errors.challenge_expired")
}

func appChallenge(verifier string) string {
	sum := sha256.Sum256([]byte(verifier))
	return b64(sum[:])
}

func (e *tfEnv) appCode(t *testing.T, a *softAuth, verifier string) string {
	t.Helper()
	start := e.signInStart(t, "")
	status, raw, hdr := e.signInFinish(t, start.State, a.assert(t, start.Options.PublicKey.Challenge), appChallenge(verifier))
	if status != 200 || len(hdr.Values("Set-Cookie")) != 0 || strings.Contains(raw, "token") || hdr.Get("Cache-Control") != "no-store" {
		t.Fatalf("app sign-in code = %d %s", status, raw)
	}
	return decode[api.AppCodeResponse](t, raw).Code
}

func (e *tfEnv) trade(t *testing.T, code, verifier string) (int, string, http.Header) {
	t.Helper()
	return e.post(t, "/api/login/app", "", map[string]string{"code": code, "verifier": verifier})
}

func TestPasskey_AppSignIn(t *testing.T) {
	t.Parallel()
	e := newPKEnv(t)
	token := e.member(t, "alice")
	a, _ := e.addPasskey(t, token)
	id := e.userID(t, "alice")
	verifier := b64([]byte("0123456789abcdef0123456789abcdef"))

	sessions := len(e.handler.Sessions.ListByUser(id))
	code := e.appCode(t, a, verifier)
	if len(code) != 43 || len(e.handler.Sessions.ListByUser(id)) != sessions {
		t.Fatalf("code %d long, or a session was made before it was traded", len(code))
	}
	status, raw, _ := e.trade(t, code, verifier)
	if status != 200 || !strings.Contains(raw, `"token":"`) || !strings.Contains(raw, `"username":"alice"`) {
		t.Fatalf("trade = %d %s", status, raw)
	}
	refused := func(what, code, verifier string) {
		t.Helper()
		status, raw, hdr := e.trade(t, code, verifier)
		wantError(t, what, status, raw, 401, "auth.errors.app_code_invalid")
		if len(hdr.Values("Set-Cookie")) != 0 {
			t.Fatalf("%s set cookies", what)
		}
	}
	refused("used twice", code, verifier)
	code = e.appCode(t, a, verifier)
	refused("wrong verifier", code, "nope")
	refused("after a wrong verifier", code, verifier)
	code = e.appCode(t, a, verifier)
	e.advance(2 * time.Minute)
	refused("expired", code, verifier)
	refused("unknown", "nothing", verifier)

	// Bad app input gets no code.
	for _, bad := range []string{"short", appChallenge(verifier) + "=", b64([]byte("too short"))} {
		start := e.signInStart(t, "")
		status, raw, _ := e.signInFinish(t, start.State, a.assert(t, start.Options.PublicKey.Challenge), bad)
		wantError(t, "app challenge "+bad, status, raw, 401, "auth.errors.passkey_failed")
	}

	// Parallel use of one code.
	code = e.appCode(t, a, verifier)
	var ok atomic.Int32
	var wg sync.WaitGroup
	start := make(chan struct{})
	for range 8 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			<-start
			resp := e.do(t, "POST", "/api/login/app", "", map[string]string{"code": code, "verifier": verifier})
			resp.Body.Close()
			switch resp.StatusCode {
			case 200:
				ok.Add(1)
			case 401:
			default:
				t.Errorf("status %d", resp.StatusCode)
			}
		}()
	}
	close(start)
	wg.Wait()
	if ok.Load() != 1 {
		t.Fatalf("%d sign-ins with one code", ok.Load())
	}

	// The same for one passkey answer.
	in := e.signInStart(t, "")
	assertion := a.assert(t, in.Options.PublicKey.Challenge)
	ok.Store(0)
	start = make(chan struct{})
	for range 8 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			<-start
			resp := e.do(t, "POST", "/api/login/passkey/finish", "", map[string]any{"state": in.State, "credential": assertion})
			resp.Body.Close()
			if resp.StatusCode == 200 {
				ok.Add(1)
			}
		}()
	}
	close(start)
	wg.Wait()
	if ok.Load() != 1 {
		t.Fatalf("%d sign-ins with one answer", ok.Load())
	}

	// Expired records are swept, fresh ones kept.
	if fresh, err := e.store.ClaimOnce("old", e.now().Add(-time.Hour)); err != nil || !fresh {
		t.Fatal(fresh, err)
	}
	if err := e.store.PutAppCode("stale", db.AppCode{Expires: e.now().Add(-time.Hour)}); err != nil {
		t.Fatal(err)
	}
	e.store.ClaimOnce("new", e.now().Add(time.Hour))
	if err := e.store.SweepOneUse(e.now()); err != nil {
		t.Fatal(err)
	}
	if fresh, _ := e.store.ClaimOnce("old", e.now().Add(-time.Hour)); !fresh {
		t.Error("an expired mark was kept")
	}
	if fresh, _ := e.store.ClaimOnce("new", e.now().Add(time.Hour)); fresh {
		t.Error("a live mark was swept")
	}
	if _, err := e.store.TakeAppCode("stale"); !errors.Is(err, db.ErrNotFound) {
		t.Errorf("stale code: %v", err)
	}
}

func TestPasskey_ResetAndServerCommand(t *testing.T) {
	t.Parallel()
	e := newPKEnv(t)
	owner := e.member(t, "owner")
	alice := e.member(t, "alice")
	a, _ := e.addPasskey(t, alice)
	bob := e.member(t, "bob")
	b, _ := e.addPasskey(t, bob)
	e.settings.SetSignIn(true, "everyone", 7)

	before := e.notices(t, "alice")
	reset := func(password string) (int, string) {
		status, raw, _ := e.post(t, "/api/admin/users/"+e.userID(t, "alice")+"/reset-protection", owner, pw(password))
		return status, raw
	}
	if status, raw := reset("wrong-password"); status != 403 {
		t.Fatalf("wrong password = %d %s", status, raw)
	}
	if status, raw := reset(testPassword); status != 204 {
		t.Fatalf("reset = %d %s", status, raw)
	}
	sec, err := e.store.UserSecurity(e.userID(t, "alice"))
	if err != nil || len(sec.Passkeys) != 0 || sec.AskedAt == nil || !sec.AskedAt.Equal(e.now()) {
		t.Fatalf("after reset: %+v %v", sec, err)
	}
	if e.notices(t, "alice") != before+1 {
		t.Error("no notice after a reset")
	}
	status, raw := e.signIn(t, a)
	wantError(t, "reset passkey", status, raw, 401, "auth.errors.passkey_failed")

	if on, err := e.store.RemoveTwoStep("bob", e.handler.KEK); err != nil || !on {
		t.Fatalf("server command = %v %v", on, err)
	}
	status, raw = e.signIn(t, b)
	wantError(t, "removed by the command", status, raw, 401, "auth.errors.passkey_failed")
}

func (e *tfEnv) config(t *testing.T, owner string, changes map[string]any) {
	t.Helper()
	resp := e.do(t, "PATCH", "/api/admin/config", owner, map[string]any{"changes": changes})
	wantStatus(t, resp, 200)
	resp.Body.Close()
}

func (e *tfEnv) asked(t *testing.T, name string) *time.Time {
	t.Helper()
	sec, err := e.store.UserSecurity(e.userID(t, name))
	if err != nil {
		t.Fatal(err)
	}
	return sec.AskedAt
}

func TestProtection_Gate(t *testing.T) {
	t.Parallel()
	e := newPKEnv(t)
	owner := e.member(t, "owner")
	alice := e.member(t, "alice")
	day := 24 * time.Hour

	blocked := func(token string) bool {
		t.Helper()
		status, _, raw, _ := e.call(t, "GET", "/api/channels", token, nil)
		switch {
		case status == 200:
			return false
		case status == 403 && strings.Contains(raw, "security.errors.protection_required"):
			return true
		}
		t.Fatalf("channels = %d %s", status, raw)
		return false
	}

	// With nobody required the gate reads nothing.
	e.engine.broken.Store(true)
	if blocked(alice) {
		t.Fatal("blocked with nobody")
	}
	e.engine.broken.Store(false)

	e.config(t, owner, map[string]any{"security.require_protection": "team", "security.protection_days": 3})
	if s := e.status(t, alice); s.Protection.Required || s.Protection.DueAt != nil || blocked(alice) {
		t.Fatalf("a member under team = %+v", s.Protection)
	}
	s := e.status(t, owner)
	if !s.Protection.Required || s.Protection.DueAt == nil || !s.Protection.DueAt.Equal(e.now().Add(3*day)) || blocked(owner) {
		t.Fatalf("owner under team = %+v", s.Protection)
	}
	e.enable(t, owner) // the owner changes the settings below

	e.config(t, owner, map[string]any{"security.require_protection": "everyone"})
	// A session that was already there is asked by its next request, even if its app never reads the status.
	if blocked(alice) {
		t.Fatal("blocked right after being asked")
	}
	first := e.asked(t, "alice")
	if first == nil || !first.Equal(e.now()) {
		t.Fatalf("asked at = %v", first)
	}
	e.advance(3*day - time.Second)
	if blocked(alice) {
		t.Fatal("blocked before the due time")
	}
	e.status(t, alice) // asking again does not move the time
	e.advance(time.Second)
	if !blocked(alice) {
		t.Fatal("not blocked at the due time")
	}
	// Changing the days moves the due time, at once.
	e.settings.SetSignIn(true, "everyone", 7)
	if blocked(alice) {
		t.Fatal("blocked after the days were raised")
	}
	e.settings.SetSignIn(true, "everyone", 3)

	// The exceptions.
	for _, path := range []string{"/api/me", "/api/me/security", "/api/version"} {
		if status, _, raw, _ := e.call(t, "GET", path, alice, nil); status != 200 {
			t.Errorf("%s = %d %s", path, status, raw)
		}
	}
	for _, path := range []string{"/api/me/contact-details", "/api/sessions", "/api/me/drafts", "/api/files/x"} {
		status, _, raw, _ := e.call(t, "GET", path, alice, nil)
		wantError(t, path, status, raw, 403, "security.errors.protection_required")
	}

	// A broken read refuses rather than letting through.
	e.settings.SetSignIn(true, "everyone", 0)
	e.settings.SetSignIn(true, "everyone", 3)
	e.advance(time.Minute)
	e.engine.broken.Store(true)
	if status, _, raw, _ := e.call(t, "GET", "/api/channels", alice, nil); status != 500 {
		t.Fatalf("broken storage = %d %s", status, raw)
	}
	e.engine.broken.Store(false)

	// Setting up two-step opens the door at once, and clears the time.
	e.enable(t, alice)
	if blocked(alice) || e.asked(t, "alice") != nil {
		t.Fatal("still blocked after two-step on")
	}
	// Removing the last protection is allowed; the next time the server asks, the time starts again.
	if status, _, _ := e.post(t, "/api/me/two-factor/disable", alice, pw(testPassword)); status != 204 {
		t.Fatalf("disable = %d", status)
	}
	if s := e.status(t, alice); !s.Protection.Required || !s.Protection.DueAt.Equal(e.now().Add(3*day)) {
		t.Fatalf("after removal = %+v", s.Protection)
	}
	e.advance(3 * day)
	if !blocked(alice) {
		t.Fatal("not blocked again")
	}
	// A passkey counts too.
	a, added := e.addPasskey(t, alice)
	if blocked(alice) || e.asked(t, "alice") != nil {
		t.Fatal("still blocked with a passkey")
	}
	if status, raw := e.signIn(t, a); status != 200 {
		t.Fatalf("passkey sign-in = %d %s", status, raw)
	}
	if status, _, _ := e.post(t, "/api/me/passkeys/"+added.ID+"/remove", alice, pw(testPassword)); status != 204 {
		t.Fatalf("remove = %d", status)
	}
	e.status(t, alice)
	e.advance(3 * day)
	if !blocked(alice) {
		t.Fatal("not blocked after the passkey went")
	}

	// A rule that no longer covers someone forgets their time.
	e.config(t, owner, map[string]any{"security.require_protection": "team"})
	if blocked(alice) || e.asked(t, "alice") != nil {
		t.Fatal("time kept for someone no longer covered")
	}
	e.config(t, owner, map[string]any{"security.require_protection": "everyone", "security.protection_days": 0})
	if !blocked(alice) {
		t.Fatal("zero days does not block at once")
	}
	if status, _, _ := e.post(t, "/api/logout", alice, struct{}{}); status != 200 {
		t.Fatalf("logout while blocked = %d", status)
	}

	for _, bad := range []any{5, -1, 31} {
		resp := e.do(t, "PATCH", "/api/admin/config", owner, map[string]any{"changes": map[string]any{"security.protection_days": bad}})
		if resp.StatusCode == 200 {
			t.Errorf("protection_days %v accepted", bad)
		}
		resp.Body.Close()
	}
	// The panel is told whether passkeys can work at all.
	status, _, raw, _ := e.call(t, "GET", "/api/admin/config", owner, nil)
	if status != 200 || !strings.Contains(raw, `"passkeys_available":true`) {
		t.Fatalf("admin config = %d %s", status, raw)
	}
}

// A synced passkey (backup flags set, counter always zero) keeps working: its flags survive being stored.
func TestPasskey_Synced(t *testing.T) {
	t.Parallel()
	e := newPKEnv(t)
	token := e.member(t, "alice")
	a := newSoftAuth(t)
	a.synced = true
	start := e.passkeyStart(t, token)
	o := start.Options.PublicKey
	if status, raw := e.finishAdd(t, token, start.State, a.attest(t, o.Challenge, o.User.ID), "Phone"); status != 201 {
		t.Fatalf("add = %d %s", status, raw)
	}
	for range 2 {
		a.counter = ^uint32(0) // assert adds one, so the authenticator sends zero
		if status, raw := e.signIn(t, a); status != 200 {
			t.Fatalf("sign-in = %d %s", status, raw)
		}
	}
}

// Every signed-in route is behind the gate, except the ones named here.
func TestProtection_EveryRouteIsGated(t *testing.T) {
	t.Parallel()
	e := newPKEnv(t)
	owner := e.member(t, "owner")
	e.settings.SetSignIn(true, "everyone", 0)
	e.status(t, owner)
	open := map[string]bool{
		"GET /api/me": true, "GET /api/me/security": true,
		"POST /api/me/two-factor/setup": true, "POST /api/me/two-factor/enable": true,
		"POST /api/me/two-factor/disable": true, "POST /api/me/two-factor/recovery-codes": true,
		"POST /api/me/passkeys/start": true, "POST /api/me/passkeys": true, "POST /api/me/passkeys/{id}/remove": true,
		"POST /api/me/passkeys/confirm/start": true, "POST /api/me/passkeys/confirm": true,
		"POST /api/me/sso/{id}/link": true,
		"POST /api/logout":           true,
	}
	routes := append(registeredRoutes(t), "GET /api/admin/unknown-path")
	// Signing out ends the session, so it goes last.
	slices.SortStableFunc(routes, func(a, b string) int {
		return strings.Compare(map[bool]string{true: "1"}[a == "POST /api/logout"], map[bool]string{true: "1"}[b == "POST /api/logout"])
	})
	for _, route := range routes {
		if publicRoutes[route] || isBotTier(route) {
			continue
		}
		method, path := concretePath(route)
		status, _, raw, _ := e.call(t, method, path, owner, nil)
		gated := status == 403 && strings.Contains(raw, "security.errors.protection_required")
		if gated == open[route] {
			t.Errorf("%s: gated %v (%d %s)", route, gated, status, raw)
		}
	}
}

func TestProtection_WebSocket(t *testing.T) {
	t.Parallel()
	e := newPKEnv(t)
	hub := ws.NewHub(e.store, e.handler.Sessions, e.handler.KEK, true, "")
	hub.SetSessionCheckInterval(50 * time.Millisecond)
	e.handler.Hub = hub
	mux := http.NewServeMux()
	mux.Handle("/", api.NewRouter(e.handler, 1000, 1000))
	mux.Handle("/ws", e.handler.WrapWS(hub))
	srv := httptest.NewServer(mux)
	t.Cleanup(func() { srv.Close(); hub.Close() })
	e.srv = srv

	token := e.member(t, "alice")
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	dial := func() (*websocket.Conn, *http.Response, error) {
		return websocket.Dial(ctx, "ws"+srv.URL[4:]+"/ws", &websocket.DialOptions{
			HTTPHeader: http.Header{"Authorization": []string{"Bearer " + token}},
		})
	}
	conn, _, err := dial()
	if err != nil {
		t.Fatal(err)
	}
	defer conn.CloseNow()

	e.settings.SetSignIn(true, "everyone", 3)
	e.status(t, token)
	closed := make(chan error, 1)
	go func() {
		for {
			if _, _, err := conn.Read(ctx); err != nil {
				closed <- err
				return
			}
		}
	}()
	select {
	case err := <-closed:
		t.Fatalf("closed before the due time: %v", err)
	case <-time.After(300 * time.Millisecond):
	}
	e.advance(3 * 24 * time.Hour)
	select {
	case err := <-closed:
		if websocket.CloseStatus(err) != websocket.StatusPolicyViolation {
			t.Fatalf("close = %v", err)
		}
	case <-time.After(10 * time.Second):
		t.Fatal("the socket stayed open")
	}

	_, resp, err := dial()
	if err == nil || resp == nil || resp.StatusCode != 403 {
		t.Fatalf("dial while shut out = %v", err)
	}
	body, _ := io.ReadAll(resp.Body)
	if !strings.Contains(string(body), "security.errors.protection_required") {
		t.Fatalf("body = %s", body)
	}
}
