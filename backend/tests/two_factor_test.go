package tests

import (
	"bytes"
	"encoding/base32"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"os"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"cove/backend/internal/api"
	"cove/backend/internal/apistd"
	"cove/backend/internal/db"
	"cove/backend/internal/db/engine"
	"cove/backend/internal/logger"
	"cove/backend/internal/models"
	"cove/backend/internal/store"
	"cove/backend/internal/twofactor"
)

// faultyEngine fails every access to the sign-in protection records while broken is set.
type faultyEngine struct {
	engine.Engine
	broken atomic.Bool
}

var errDisk = errors.New("disk on fire")

func (f *faultyEngine) Get(key []byte) ([]byte, error) {
	if f.broken.Load() && bytes.HasPrefix(key, []byte("us:")) {
		return nil, errDisk
	}
	return f.Engine.Get(key)
}

func (f *faultyEngine) Update(fn func(engine.Txn) error) error {
	return f.Engine.Update(func(t engine.Txn) error { return fn(faultyTxn{t, f}) })
}

type faultyTxn struct {
	engine.Txn
	f *faultyEngine
}

func (t faultyTxn) Get(key []byte) ([]byte, error) {
	if t.f.broken.Load() && bytes.HasPrefix(key, []byte("us:")) {
		return nil, errDisk
	}
	return t.Txn.Get(key)
}

type tfEnv struct {
	*adminEnv
	engine *faultyEngine
	offset atomic.Int64
}

var tfStart = time.Unix(1_900_000_000, 0)

func newTFEnv(t *testing.T) *tfEnv {
	t.Helper()
	e := &tfEnv{adminEnv: newAdminEnv(t, "open")}
	e.engine = &faultyEngine{Engine: e.db.Engine()}
	e.store = store.New(db.OpenEngine(e.engine))
	e.handler.Store = e.store
	e.handler.Now = e.now
	return e
}

func (e *tfEnv) now() time.Time          { return tfStart.Add(time.Duration(e.offset.Load())) }
func (e *tfEnv) advance(d time.Duration) { e.offset.Add(int64(d)) }

// code is the authenticator's code `ahead` steps from the server's clock.
func (e *tfEnv) code(secret []byte, ahead int64) string {
	return twofactor.Code(secret, twofactor.Step(e.now())+ahead)
}

type tfBody struct {
	Error     string   `json:"error"`
	Challenge string   `json:"challenge"`
	Token     string   `json:"token"`
	Secret    string   `json:"secret"`
	URI       string   `json:"uri"`
	Codes     []string `json:"recovery_codes"`
}

// call sends a request and returns the status, the decoded fields, the raw body and the headers.
func (e *tfEnv) call(t *testing.T, method, path, token string, body any) (int, tfBody, string, http.Header) {
	t.Helper()
	resp := e.do(t, method, path, token, body)
	defer resp.Body.Close()
	raw, err := io.ReadAll(resp.Body)
	if err != nil {
		t.Fatal(err)
	}
	var out tfBody
	_ = json.Unmarshal(raw, &out)
	return resp.StatusCode, out, string(raw), resp.Header
}

func pw(password string) map[string]string { return map[string]string{"password": password} }

// enable turns two-step sign-in on. The code of the step before is used, so the current one stays unused.
func (e *tfEnv) enable(t *testing.T, token string) ([]byte, []string) {
	t.Helper()
	status, setup, raw, hdr := e.call(t, "POST", "/api/me/two-factor/setup", token, pw(testPassword))
	if status != 200 || hdr.Get("Cache-Control") != "no-store" {
		t.Fatalf("setup = %d %s %q", status, raw, hdr.Get("Cache-Control"))
	}
	secret, err := base32.StdEncoding.WithPadding(base32.NoPadding).DecodeString(setup.Secret)
	if err != nil || len(secret) != 20 {
		t.Fatalf("secret %q: %v", setup.Secret, err)
	}
	status, on, raw, hdr := e.call(t, "POST", "/api/me/two-factor/enable", token, map[string]string{"code": e.code(secret, -1)})
	if status != 200 || len(on.Codes) != 10 || hdr.Get("Cache-Control") != "no-store" {
		t.Fatalf("enable = %d %s", status, raw)
	}
	return secret, on.Codes
}

// user registers name, signs in and turns two-step on.
func (e *tfEnv) user(t *testing.T, name string) (token string, secret []byte, codes []string) {
	t.Helper()
	e.mustRegister(t, name)
	token = e.login(t, name)
	secret, codes = e.enable(t, token)
	return token, secret, codes
}

func (e *tfEnv) password(t *testing.T, name, password string) (int, tfBody, string, http.Header) {
	t.Helper()
	return e.call(t, "POST", "/api/login", "", map[string]string{"username": name, "password": password})
}

func (e *tfEnv) challenge(t *testing.T, name string) string {
	t.Helper()
	status, out, raw, _ := e.password(t, name, testPassword)
	if status != 403 || out.Error != "auth.errors.second_step_required" || out.Challenge == "" {
		t.Fatalf("login with two-step = %d %s", status, raw)
	}
	return out.Challenge
}

func (e *tfEnv) second(t *testing.T, challenge, code string) (int, tfBody) {
	t.Helper()
	status, out, _, _ := e.call(t, "POST", "/api/login/second-step", "", map[string]string{"challenge": challenge, "code": code})
	return status, out
}

func (e *tfEnv) status(t *testing.T, token string) api.SecurityResponse {
	t.Helper()
	resp := e.do(t, "GET", "/api/me/security", token, nil)
	wantStatus(t, resp, 200)
	var out api.SecurityResponse
	readJSON(t, resp, &out)
	return out
}

// notices counts the messages the Cove account sent to a user.
func (e *tfEnv) notices(t *testing.T, name string) int {
	t.Helper()
	ch, err := e.store.FindSystemDM(e.userID(t, name))
	if errors.Is(err, db.ErrNotFound) {
		return 0
	}
	if err != nil {
		t.Fatal(err)
	}
	msgs, err := e.db.ListMessages(ch.ID, "", 100)
	if err != nil {
		t.Fatal(err)
	}
	return len(msgs)
}

func TestTwoFactor_SignInFlow(t *testing.T) {
	t.Parallel()
	e := newTFEnv(t)
	e.mustRegister(t, "plain")

	// Without two-step, sign-in is as it was: a session and cookies.
	status, out, raw, hdr := e.password(t, "plain", testPassword)
	if status != 200 || out.Token == "" || len(hdr.Values("Set-Cookie")) != 2 {
		t.Fatalf("plain login = %d %s", status, raw)
	}
	_, _, plainWrong, _ := e.password(t, "plain", "wrong-password")
	if s := e.status(t, out.Token); s.TwoFactor.Enabled || s.TwoFactor.EnabledAt != nil || s.PasswordChangedAt != nil {
		t.Fatalf("status = %+v", s)
	}

	e.mustRegister(t, "alice")
	token := e.login(t, "alice")
	status, out, _, _ = e.call(t, "POST", "/api/me/two-factor/setup", token, pw("wrong-password"))
	if status != 403 || out.Error != "admin.errors.password_invalid" {
		t.Fatalf("setup with wrong password = %d %q", status, out.Error)
	}
	if status, out, _, _ = e.call(t, "POST", "/api/me/two-factor/enable", token, map[string]string{"code": "000000"}); status != 409 || out.Error != "security.errors.setup_expired" {
		t.Fatalf("enable without setup = %d %q", status, out.Error)
	}
	_, setup, _, _ := e.call(t, "POST", "/api/me/two-factor/setup", token, pw(testPassword))
	if setup.URI != "otpauth://totp/Cove:alice?secret="+setup.Secret+"&issuer=Cove" {
		t.Fatalf("uri = %q", setup.URI)
	}
	// A setup that was not confirmed changes nothing, and runs out.
	if status, _, _, _ = e.password(t, "alice", testPassword); status != 200 {
		t.Fatalf("login during setup = %d", status)
	}
	if status, out, _, _ = e.call(t, "POST", "/api/me/two-factor/enable", token, map[string]string{"code": "abc"}); status != 400 || out.Error != "auth.errors.invalid_code" {
		t.Fatalf("enable with a wrong code = %d %q", status, out.Error)
	}
	e.advance(15 * time.Minute)
	if status, out, _, _ = e.call(t, "POST", "/api/me/two-factor/enable", token, map[string]string{"code": "000000"}); status != 409 {
		t.Fatalf("enable after 15 minutes = %d %q", status, out.Error)
	}

	before := e.notices(t, "alice")
	secret, codes := e.enable(t, token)
	for _, c := range codes {
		if len(c) != 9 || c[4] != '-' || strings.ToLower(c) != c {
			t.Fatalf("recovery code shape %q", c)
		}
	}
	if s := e.status(t, token); !s.TwoFactor.Enabled || s.TwoFactor.EnabledAt == nil || s.TwoFactor.RecoveryLeft != 10 {
		t.Fatalf("status = %+v", s)
	}
	if got := e.notices(t, "alice"); got != before+1 {
		t.Fatalf("notices after enable = %d, want %d", got, before+1)
	}

	// The password alone gives no session, no cookies and no notice.
	sessions := len(e.handler.Sessions.ListByUser(e.userID(t, "alice")))
	status, out, raw, hdr = e.password(t, "alice", testPassword)
	if status != 403 || out.Challenge == "" || out.Token != "" || len(hdr.Values("Set-Cookie")) != 0 ||
		!strings.Contains(raw, `"code":"forbidden"`) {
		t.Fatalf("login = %d %s %v", status, raw, hdr.Values("Set-Cookie"))
	}
	if got := len(e.handler.Sessions.ListByUser(e.userID(t, "alice"))); got != sessions {
		t.Fatalf("sessions = %d, want %d", got, sessions)
	}
	if got := e.notices(t, "alice"); got != before+1 {
		t.Fatalf("a password alone sent a notice (%d)", got)
	}
	// A wrong password answers the same with and without two-step.
	if status, _, raw, _ := e.password(t, "alice", "wrong-password"); status != 401 || raw != plainWrong {
		t.Fatalf("wrong password = %d %s, want %s", status, raw, plainWrong)
	}

	// The code used to turn it on cannot sign in.
	if status, got := e.second(t, out.Challenge, e.code(secret, -1)); status != 401 || got.Error != "auth.errors.invalid_code" {
		t.Fatalf("enable code again = %d %q", status, got.Error)
	}
	code := e.code(secret, 0)
	status, _, raw, hdr = e.call(t, "POST", "/api/login/second-step", "", map[string]string{"challenge": out.Challenge, "code": code})
	if status != 200 || len(hdr.Values("Set-Cookie")) != 2 || !strings.Contains(raw, `"token":"`) || !strings.Contains(raw, `"username":"alice"`) {
		t.Fatalf("second step = %d %s", status, raw)
	}
	if status, got := e.second(t, e.challenge(t, "alice"), code); status != 401 || got.Error != "auth.errors.invalid_code" {
		t.Fatalf("same code twice = %d %q", status, got.Error)
	}

	// A recovery code works once, however it is typed.
	before = e.notices(t, "alice")
	typed := " " + strings.ToUpper(strings.ReplaceAll(codes[0], "-", " ")) + " "
	if status, got := e.second(t, e.challenge(t, "alice"), typed); status != 200 || got.Token == "" {
		t.Fatalf("recovery code = %d %q", status, got.Error)
	}
	if status, _ := e.second(t, e.challenge(t, "alice"), codes[0]); status != 401 {
		t.Fatalf("recovery code twice = %d", status)
	}
	if s := e.status(t, token); s.TwoFactor.RecoveryLeft != 9 {
		t.Fatalf("recovery left = %d", s.TwoFactor.RecoveryLeft)
	}
	if got := e.notices(t, "alice"); got != before+1 {
		t.Fatalf("notices after a recovery code = %d, want %d", got, before+1)
	}

	// Setup is refused while it is on, and the authenticator keeps working.
	if status, got, _, _ := e.call(t, "POST", "/api/me/two-factor/setup", token, pw(testPassword)); status != 409 || got.Error != "security.errors.already_on" {
		t.Fatalf("setup while on = %d %q", status, got.Error)
	}
	if status, _ := e.second(t, e.challenge(t, "alice"), e.code(secret, 1)); status != 200 {
		t.Fatalf("authenticator after a refused setup = %d", status)
	}

	// New recovery codes replace the old ones.
	status, fresh, _, hdr := e.call(t, "POST", "/api/me/two-factor/recovery-codes", token, pw(testPassword))
	if status != 200 || len(fresh.Codes) != 10 || hdr.Get("Cache-Control") != "no-store" {
		t.Fatalf("new recovery codes = %d", status)
	}
	if status, _ := e.second(t, e.challenge(t, "alice"), codes[1]); status != 401 {
		t.Fatalf("old recovery code = %d", status)
	}
	if status, _ := e.second(t, e.challenge(t, "alice"), fresh.Codes[0]); status != 200 {
		t.Fatalf("new recovery code = %d", status)
	}

	// Off again.
	pending := e.challenge(t, "alice")
	before = e.notices(t, "alice")
	if status, got, _, _ := e.call(t, "POST", "/api/me/two-factor/disable", token, pw("wrong-password")); status != 403 {
		t.Fatalf("disable with a wrong password = %d %q", status, got.Error)
	}
	if status, _, _, _ := e.call(t, "POST", "/api/me/two-factor/disable", token, pw(testPassword)); status != 204 {
		t.Fatalf("disable = %d", status)
	}
	if status, got := e.second(t, pending, fresh.Codes[1]); status != 401 || got.Error != "auth.errors.challenge_expired" {
		t.Fatalf("second step after disable = %d %q", status, got.Error)
	}
	if status, _, _, _ := e.password(t, "alice", testPassword); status != 200 {
		t.Fatalf("login after disable = %d", status)
	}
	if status, got, _, _ := e.call(t, "POST", "/api/me/two-factor/recovery-codes", token, pw(testPassword)); status != 409 || got.Error != "security.errors.not_on" {
		t.Fatalf("recovery codes while off = %d %q", status, got.Error)
	}
	if e.notices(t, "alice") <= before {
		t.Fatal("no notice after disable")
	}
}

func TestTwoFactor_OneUseUnderConcurrency(t *testing.T) {
	t.Parallel()
	e := newTFEnv(t)
	_, secret, codes := e.user(t, "alice")
	for _, code := range []string{e.code(secret, 0), codes[0]} {
		challenge := e.challenge(t, "alice")
		var ok atomic.Int32
		var wg sync.WaitGroup
		start := make(chan struct{})
		// Both rounds together stay under the limit of 10 wrong codes.
		for range 4 {
			wg.Add(1)
			go func() {
				defer wg.Done()
				<-start
				resp := e.do(t, "POST", "/api/login/second-step", "", map[string]string{"challenge": challenge, "code": code})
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
			t.Fatalf("%d sign-ins with one code, want 1", ok.Load())
		}
	}
}

func TestTwoFactor_ChallengeDies(t *testing.T) {
	t.Parallel()
	e := newTFEnv(t)
	token, secret, codes := e.user(t, "alice")
	challenge := e.challenge(t, "alice")

	tampered := []byte(challenge)
	tampered[10] ^= 1
	for _, bad := range []string{string(tampered), "", "nonsense"} {
		if status, got := e.second(t, bad, codes[0]); status != 401 || got.Error != "auth.errors.challenge_expired" {
			t.Fatalf("challenge %q = %d %q", bad, status, got.Error)
		}
	}
	e.advance(5 * time.Minute)
	if status, got := e.second(t, challenge, e.code(secret, 0)); status != 401 || got.Error != "auth.errors.challenge_expired" {
		t.Fatalf("expired = %d %q", status, got.Error)
	}

	challenge = e.challenge(t, "alice")
	resp := e.do(t, "PATCH", "/api/users/me", token, map[string]string{"old_password": testPassword, "password": "another-long-password"})
	wantStatus(t, resp, 200)
	resp.Body.Close()
	if status, got := e.second(t, challenge, e.code(secret, 0)); status != 401 || got.Error != "auth.errors.challenge_expired" {
		t.Fatalf("after password change = %d %q", status, got.Error)
	}
	if s := e.status(t, token); s.PasswordChangedAt == nil || !s.PasswordChangedAt.Equal(e.now()) || !s.TwoFactor.Enabled {
		t.Fatalf("status after password change = %+v", s)
	}
}

func TestTwoFactor_WrongCodesLock(t *testing.T) {
	t.Parallel()
	e := newTFEnv(t)
	_, secret, _ := e.user(t, "alice")
	challenge := e.challenge(t, "alice")
	for i := range 10 {
		if status, _ := e.second(t, challenge, "nope"); status != 401 {
			t.Fatalf("wrong code %d = %d", i+1, status)
		}
		if i == 8 {
			challenge = e.challenge(t, "alice") // a right password must not reset the count
		}
	}
	for _, c := range []string{challenge, e.challenge(t, "alice")} {
		if status, got := e.second(t, c, e.code(secret, 0)); status != 429 || got.Error != "auth.errors.too_many_attempts" {
			t.Fatalf("after 10 wrong codes = %d %q", status, got.Error)
		}
	}
}

func TestTwoFactor_StorageFailureFailsClosed(t *testing.T) {
	t.Parallel()
	e := newTFEnv(t)
	token, secret, _ := e.user(t, "alice")
	e.mustRegister(t, "plain")
	challenge := e.challenge(t, "alice")

	e.engine.broken.Store(true)
	for _, name := range []string{"alice", "plain"} {
		status, out, raw, hdr := e.password(t, name, testPassword)
		if status != 500 || out.Token != "" || len(hdr.Values("Set-Cookie")) != 0 || strings.Contains(raw, "disk") {
			t.Fatalf("%s login with broken storage = %d %s", name, status, raw)
		}
	}
	if status, got := e.second(t, challenge, e.code(secret, 0)); status != 500 || got.Token != "" {
		t.Fatalf("second step with broken storage = %d", status)
	}
	if status, _, _, _ := e.call(t, "GET", "/api/me/security", token, nil); status != 500 {
		t.Fatalf("status with broken storage = %d", status)
	}
}

// Not parallel: it captures the shared log output.
func TestTwoFactor_NothingSecretLeaves(t *testing.T) {
	var logs syncBuffer
	logger.SetOutput(&logs)
	defer logger.SetOutput(os.Stdout)

	e := newTFEnv(t)
	e.mustRegister(t, "owner")
	owner := e.login(t, "owner")
	token, secret, codes := e.user(t, "alice")
	id := e.userID(t, "alice")
	e.second(t, e.challenge(t, "alice"), codes[0])

	sec, err := e.store.UserSecurity(id)
	if err != nil {
		t.Fatal(err)
	}
	stored, err := e.engine.Get([]byte("us:" + id))
	if err != nil {
		t.Fatal(err)
	}
	private := []string{twofactor.EncodeSecret(secret), codes[1], strings.ReplaceAll(codes[1], "-", "")}
	for _, p := range private {
		if strings.Contains(string(stored), p) {
			t.Errorf("the record holds %q in the clear", p)
		}
	}
	// JSON writes byte slices as base64.
	for _, b := range [][]byte{secret, sec.Secret, sec.Recovery[0]} {
		enc, _ := json.Marshal(b)
		private = append(private, strings.Trim(string(enc), `"`))
	}
	if bytes.Contains(sec.Secret, secret) {
		t.Error("the secret is not sealed")
	}

	var seen strings.Builder
	for _, c := range []struct{ path, token string }{
		{"/api/me", token}, {"/api/me/security", token}, {"/api/users/" + id, owner},
		{"/api/users?q=alice", owner}, {"/api/sessions", token},
		{"/api/admin/audit", owner}, {"/api/admin/audit/export", owner}, {"/api/admin/admins", owner},
	} {
		status, _, raw, _ := e.call(t, "GET", c.path, c.token, nil)
		if status != 200 {
			t.Fatalf("%s = %d", c.path, status)
		}
		seen.WriteString(raw)
	}
	seen.WriteString(logs.String())
	for _, p := range private {
		if strings.Contains(seen.String(), p) {
			t.Errorf("%q appears in a response or the log", p)
		}
	}
	if strings.Contains(seen.String(), "recovery_codes") || strings.Contains(seen.String(), "pwd_hash") {
		t.Error("private fields appear in a response or the log")
	}
}

func TestTwoFactor_AdminReset(t *testing.T) {
	t.Parallel()
	e := newTFEnv(t)
	owner, admin, member := e.seedRoles(t)
	moderator := e.seedModerator(t, owner)
	if _, err := e.store.CreateUser("admin2", testPassword, "chat.test"); err != nil {
		t.Fatal(err)
	}
	resp := e.do(t, "PUT", "/api/admin/admins/admin2", owner, pw(testPassword))
	wantStatus(t, resp, 200)
	resp.Body.Close()
	for _, tok := range []string{owner, e.login(t, "admin2"), member, moderator} {
		e.enable(t, tok)
	}

	reset := func(token, name, password string) int {
		status, _, _, _ := e.call(t, "POST", "/api/admin/users/"+e.userID(t, name)+"/reset-protection", token, pw(password))
		return status
	}
	on := func(name string) bool {
		sec, err := e.store.UserSecurity(e.userID(t, name))
		if err != nil {
			t.Fatal(err)
		}
		return sec.TwoStep()
	}
	for _, c := range []struct {
		who, token, target string
		want               int
	}{
		{"moderator", moderator, "member", 403},
		{"member", member, "owner", 403},
		{"admin on owner", admin, "owner", 403},
		{"admin on admin", admin, "admin2", 403},
	} {
		if got := reset(c.token, c.target, testPassword); got != c.want || !on(c.target) {
			t.Errorf("%s = %d (still on %v), want %d", c.who, got, on(c.target), c.want)
		}
	}
	if got := reset(admin, "member", "wrong-password"); got != 403 || !on("member") {
		t.Errorf("wrong password = %d", got)
	}
	before := e.notices(t, "member")
	if got := reset(admin, "member", testPassword); got != 204 || on("member") {
		t.Errorf("admin on member = %d", got)
	}
	if e.notices(t, "member") != before+1 {
		t.Error("no notice after a reset")
	}
	if got := reset(admin, "moderator", testPassword); got != 204 || on("moderator") {
		t.Errorf("admin on moderator = %d", got)
	}
	if got := reset(owner, "admin2", testPassword); got != 204 || on("admin2") {
		t.Errorf("owner on admin = %d", got)
	}
	resp = e.do(t, "GET", "/api/admin/audit", owner, nil)
	body, _ := io.ReadAll(resp.Body)
	resp.Body.Close()
	if n := strings.Count(string(body), `"user.reset_protection"`); n != 3 {
		t.Errorf("%d audit entries, want 3", n)
	}

	// Accounts that never sign in with a password are not targets.
	for _, u := range []*models.User{
		{ID: "bot-1", Username: "robot", Kind: models.UserKindBot, OwnerID: "x"},
		{ID: "remote-1", Username: "far", Kind: models.UserKindRemote, Domain: "other.test"},
	} {
		if err := e.db.SetUser(u); err != nil {
			t.Fatal(err)
		}
	}
	for _, id := range []string{"bot-1", "remote-1", models.SystemUserID, "nobody"} {
		if status, _, _, _ := e.call(t, "POST", "/api/admin/users/"+id+"/reset-protection", owner, pw(testPassword)); status != 404 {
			t.Errorf("reset %s = %d, want 404", id, status)
		}
	}
	if status, _, _, _ := e.call(t, "GET", "/api/me/security", "bot-1.secret", nil); status != 401 {
		t.Errorf("bot-like token = %d", status)
	}
}

func TestTwoFactor_AccountDeletionServerCommandAndReset(t *testing.T) {
	t.Parallel()
	e := newTFEnv(t)
	e.mustRegister(t, "owner")
	owner := e.login(t, "owner")
	e.enable(t, owner)
	token, _, _ := e.user(t, "alice")
	id := e.userID(t, "alice")
	e.user(t, "bob")

	resp := e.do(t, "DELETE", "/api/users/me", token, pw(testPassword))
	wantStatus(t, resp, 200)
	resp.Body.Close()
	if _, err := e.engine.Get([]byte("us:" + id)); !errors.Is(err, engine.ErrNotFound) {
		t.Fatalf("record of a deleted account: %v", err)
	}

	kek := e.handler.KEK
	if on, err := e.store.RemoveTwoStep("bob", kek); err != nil || !on {
		t.Fatalf("remove = %v %v", on, err)
	}
	if status, _, _, _ := e.password(t, "bob", testPassword); status != 200 {
		t.Fatalf("login after the server command = %d", status)
	}
	if on, err := e.store.RemoveTwoStep("bob", kek); err != nil || on {
		t.Fatalf("remove twice = %v %v", on, err)
	}
	if _, err := e.store.RemoveTwoStep("nobody", kek); !errors.Is(err, db.ErrNotFound) {
		t.Fatalf("remove unknown = %v", err)
	}

	// Wiping the server's data keeps the owner protected.
	u, err := e.store.GetUserByUsername("owner")
	if err != nil {
		t.Fatal(err)
	}
	if err := e.store.ResetKeepOwner(u); err != nil {
		t.Fatal(err)
	}
	if sec, err := e.store.UserSecurity(u.ID); err != nil || !sec.TwoStep() {
		t.Fatalf("owner after reset: %v", err)
	}
}

func TestTwoFactor_Capability(t *testing.T) {
	t.Parallel()
	e := newTFEnv(t)
	resp := e.do(t, "GET", "/api/version", "", nil)
	var v api.VersionResponse
	readJSON(t, resp, &v)
	if !slices.Contains(v.Capabilities, apistd.CapTwoFactor) {
		t.Fatalf("capabilities = %v", v.Capabilities)
	}
}
