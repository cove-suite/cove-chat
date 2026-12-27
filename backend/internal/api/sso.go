package api

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"html"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"

	"golang.org/x/oauth2"

	"cove/backend/internal/auth"
	"cove/backend/internal/db"
	"cove/backend/internal/logger"
	"cove/backend/internal/models"
	"cove/backend/internal/sso"
)

const (
	ssoCookie     = "cove_sso"
	ssoCookiePath = "/api/sso/"
	ssoTimeout    = 25 * time.Second
)

// The fixed values of /login?sso_error=. Nothing a provider says is ever put there.
const (
	ssoErrNoAccount     = "auth.errors.sso_no_account"
	ssoErrFailed        = "auth.errors.sso_failed"
	ssoErrExpired       = "auth.errors.sso_expired"
	ssoErrCancelled     = "auth.errors.sso_cancelled"
	ssoErrUnavailable   = "auth.errors.sso_unavailable"
	ssoErrRefused       = "auth.errors.sso_refused"
	ssoErrAlreadyLinked = "auth.errors.sso_already_linked"
	ssoErrPrivacy       = "auth.errors.privacy_notice_required"
	ssoErrOtherAccount  = "auth.errors.sso_other_account"
)

const (
	noticeSSOLinked   = "A sign-in provider was connected to your account.\n\nIf this wasn't you, change your password and disconnect it in Settings, Sign-in."
	noticeSSOUnlinked = "A sign-in provider was disconnected from your account.\n\nIf this wasn't you, change your password now."
)

var appStateRe = regexp.MustCompile(`^[A-Za-z0-9_-]{1,128}$`)

// validAppPort accepts "android" or a port from 1024 to 65535, written plainly.
func validAppPort(p string) bool {
	if p == "android" {
		return true
	}
	n, err := strconv.Atoi(p)
	return err == nil && n >= 1024 && n <= 65535 && strconv.Itoa(n) == p
}

// ssoFail sends the browser to the sign-in page with one of the fixed keys.
func (h *Handler) ssoFail(w http.ResponseWriter, r *http.Request, key string) {
	origin, _ := h.ssoOrigin()
	http.Redirect(w, r, origin+"/login?sso_error="+url.QueryEscape(key), http.StatusFound)
}

func ssoHeaders(w http.ResponseWriter) {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Referrer-Policy", "no-referrer")
}

func (h *Handler) setSSOCookie(w http.ResponseWriter, value string, maxAge int) {
	http.SetCookie(w, &http.Cookie{
		Name: ssoCookie, Value: value, Path: ssoCookiePath, MaxAge: maxAge,
		HttpOnly: true, Secure: !h.IsDev, SameSite: http.SameSiteLaxMode,
	})
}

func (h *Handler) secretKey(id string) []byte { return sso.Key(h.KEK, "secret:"+id) }

// fingerprint names a configuration, so a test counts only for exactly what was tested.
func (h *Handler) fingerprint(issuer, clientID, secret string) string {
	mac := hmac.New(sha256.New, sso.Key(h.KEK, "fingerprint"))
	mac.Write([]byte(issuer + "\x00" + clientID + "\x00" + secret))
	return base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
}

// discover reads the configuration of one provider.
func (h *Handler) discover(ctx context.Context, p *models.SSOProvider) (*sso.Provider, error) {
	secret, err := h.openSecret(p)
	if err != nil {
		return nil, err
	}
	_, allowPrivate := h.ssoSettings()
	return sso.Discover(ctx, h.SSONet, sso.Config{
		Issuer: p.Issuer, ClientID: p.ClientID, ClientSecret: secret, RedirectURL: h.ssoRedirectURI(),
		Dev: h.IsDev, AllowPrivate: allowPrivate,
	})
}

// beginSSO starts one sign-in at p: it seals what the return needs, ties it to this browser with a cookie and returns
// the provider's address. state says what the sign-in is for.
func (h *Handler) beginSSO(ctx context.Context, w http.ResponseWriter, p *models.SSOProvider, state sso.State) (string, error) {
	ctx, cancel := context.WithTimeout(ctx, ssoTimeout)
	defer cancel()
	provider, err := h.discover(ctx, p)
	if err != nil {
		return "", err
	}
	var random [3]string
	for i := range random {
		if random[i], err = sso.Random(); err != nil {
			return "", err
		}
	}
	browser := random[2]
	state.ID, state.Nonce, state.Verifier, state.Browser = random[0], random[1], oauth2.GenerateVerifier(), sso.Hash(browser)
	state.Provider, state.Fingerprint = p.ID, p.Fingerprint
	sealed, err := sso.Seal(h.KEK, state, h.now())
	if err != nil {
		return "", err
	}
	h.setSSOCookie(w, browser, int(sso.StateTTL/time.Second))
	// A provider that still knows the person would answer without asking, which proves nothing about who is there now.
	var maxAge time.Duration
	if state.Confirm {
		maxAge = confirmTTL
	}
	return provider.AuthURL(sealed, state.Nonce, state.Verifier, maxAge), nil
}

// StartSSO godoc
//
//	@Summary     Sign in with a provider
//	@Description Opened in a browser, not called by script. It first redirects to the server's own web address, then to
//	@Description the provider. `to=web` signs the browser in; `to=app` with `challenge`, `state` and `port` (a number
//	@Description from 1024 to 65535, or `android`) ends in the one-time code of app sign-in; `to=test` is the address
//	@Description an admin's test returns. With a privacy notice, new accounts need `privacy_notice_version`.
//	@Description Failures redirect to /login?sso_error=<key>.
//	@Description **Access:** Public.
//	@Tags        auth
//	@Param       id                     path  string true  "Provider ID"
//	@Param       to                     query string true  "web, app or test"
//	@Param       challenge              query string false "App sign-in challenge"
//	@Param       state                  query string false "App state"
//	@Param       port                   query string false "Port, or android"
//	@Param       privacy_notice_version query string false "Accepted privacy notice"
//	@Param       confirm                query string false "1 when a signed-in person proves who they are: the provider must have asked them in the last 5 minutes"
//	@Success     302
//	@Failure     429 {object} ErrorResponse
//	@Router      /api/sso/{id}/start [get]
func (h *Handler) StartSSO(w http.ResponseWriter, r *http.Request) {
	ssoHeaders(w)
	origin, ok := h.ssoOrigin()
	if !ok {
		h.ssoFail(w, r, ssoErrUnavailable)
		return
	}
	id, q := r.PathValue("id"), r.URL.Query()
	// The cookie must be set on the host the provider returns to, and an app may know the server by another one. So
	// the first request always goes to the configured address; the request's Host is not trusted to say which it was.
	if q.Get("at") != "1" {
		q.Set("at", "1")
		http.Redirect(w, r, origin+"/api/sso/"+url.PathEscape(id)+"/start?"+q.Encode(), http.StatusFound)
		return
	}
	if q.Get("to") == sso.ForTest {
		h.startSSOTest(w, r, id, q.Get("ticket"))
		return
	}
	state := sso.State{For: q.Get("to"), Privacy: q.Get("privacy_notice_version"), Confirm: q.Get("confirm") == "1"}
	if len(state.Privacy) > 64 {
		state.Privacy = ""
	}
	switch state.For {
	case sso.ForWeb:
	case sso.ForApp:
		state.Challenge, state.AppState, state.Port = q.Get("challenge"), q.Get("state"), q.Get("port")
		if !validAppChallenge(state.Challenge) || !appStateRe.MatchString(state.AppState) || !validAppPort(state.Port) {
			h.ssoFail(w, r, ssoErrFailed)
			return
		}
	default:
		// Linking starts with a signed-in POST, never with an address somebody could send.
		h.ssoFail(w, r, ssoErrFailed)
		return
	}
	p, err := h.enabledProvider(id)
	if errors.Is(err, db.ErrNotFound) {
		h.ssoFail(w, r, ssoErrUnavailable)
		return
	}
	var target string
	if err == nil {
		target, err = h.beginSSO(r.Context(), w, p, state)
	}
	if err != nil {
		logger.Warnf("sso: start with a provider: %v", err)
		h.ssoFail(w, r, ssoErrFailed)
		return
	}
	http.Redirect(w, r, target, http.StatusFound)
}

// FinishSSO godoc
//
//	@Summary     Return from a sign-in provider
//	@Description The one redirect address of every provider. Works once, in the browser that started.
//	@Description **Access:** Public.
//	@Tags        auth
//	@Param       code  query string false "Authorization code"
//	@Param       state query string true  "State"
//	@Success     302
//	@Failure     429 {object} ErrorResponse
//	@Router      /api/sso/done [get]
func (h *Handler) FinishSSO(w http.ResponseWriter, r *http.Request) {
	ssoHeaders(w)
	q := r.URL.Query()
	state, err := sso.Open(h.KEK, q.Get("state"), h.now())
	if err != nil || state.For == sso.ForTicket {
		h.ssoFail(w, r, ssoErrExpired)
		return
	}
	// The browser is checked before the state is used up, so a stranger cannot spend someone else's sign-in.
	cookie, err := r.Cookie(ssoCookie)
	if err != nil || !hmac.Equal(sso.Hash(cookie.Value), state.Browser) {
		h.ssoFail(w, r, ssoErrExpired)
		return
	}
	h.sweepOneUse()
	fresh, err := h.Store.ClaimOnce("sso:"+hex.EncodeToString(sso.Hash(state.ID)), time.Unix(state.Expires, 0))
	if err != nil {
		logger.Errorf("sso: mark state used: %v", err)
		h.ssoFail(w, r, ssoErrFailed)
		return
	}
	if !fresh {
		h.ssoFail(w, r, ssoErrExpired)
		return
	}
	h.setSSOCookie(w, "", -1)
	if state.For == sso.ForTest {
		h.finishSSOTest(w, r, state)
		return
	}
	if code := q.Get("error"); code != "" {
		if code == "access_denied" {
			h.ssoFail(w, r, ssoErrCancelled)
			return
		}
		h.ssoFail(w, r, ssoErrFailed)
		return
	}

	var linker *auth.Session
	if state.For == sso.ForLink {
		// Only the session that asked may finish, so a link can never attach someone else's provider account.
		linker = h.browserSession(r)
		if linker == nil || linker.ID != state.SessionID || linker.UserID != state.UserID {
			h.ssoFail(w, r, ssoErrExpired)
			return
		}
	}
	current := func() (*models.SSOProvider, bool) {
		p, err := h.enabledProvider(state.Provider)
		if err != nil || p.Fingerprint != state.Fingerprint {
			if err != nil && !errors.Is(err, db.ErrNotFound) {
				logger.Errorf("sso: load provider: %v", err)
			}
			h.ssoFail(w, r, ssoErrUnavailable)
			return nil, false
		}
		return p, true
	}
	p, ok := current()
	if !ok {
		return
	}
	// RFC 9207: a provider that names itself must be the one asked.
	if iss := q.Get("iss"); iss != "" && iss != p.Issuer || q.Get("code") == "" {
		h.ssoFail(w, r, ssoErrFailed)
		return
	}
	identity, err := h.exchange(r.Context(), p, q.Get("code"), state)
	if err != nil {
		logger.Warnf("sso: sign-in with provider %s: %v", p.ID, err)
		h.ssoFail(w, r, ssoErrFailed)
		return
	}
	// It may have been switched off or removed while the provider was answering.
	if p, ok = current(); !ok {
		return
	}
	if state.For == sso.ForLink {
		h.finishLink(w, r, p, identity, linker)
		return
	}
	// The address with max_age passed through the browser, so the answer is checked too. A few providers never say
	// when the person signed in (docs/sso.md).
	if state.Confirm && !identity.AuthTime.IsZero() && time.Since(identity.AuthTime) > confirmTTL+time.Minute {
		h.ssoFail(w, r, ssoErrExpired)
		return
	}
	u, key := h.ssoAccount(r, p, identity, state)
	if key != "" {
		h.ssoFail(w, r, key)
		return
	}
	if state.For == sso.ForApp {
		h.finishSSOForApp(w, r, u, p, state)
		return
	}
	done := "/"
	s := h.browserSession(r)
	same := s != nil && s.UserID == u.ID
	switch {
	case state.Confirm && !same:
		h.ssoFail(w, r, ssoErrOtherAccount)
		return
	case state.Confirm:
		done = "/?sso=confirmed"
		err = h.markConfirmed(s.ID, u.ID)
	case !same:
		// The web client looks for a session it does not know of only when told.
		done = "/?sso=done"
		_, _, err = h.newSession(w, r, u)
	}
	if err != nil {
		logger.Errorf("sso: sign in user %s: %v", u.ID, err)
		h.ssoFail(w, r, ssoErrFailed)
		return
	}
	origin, _ := h.ssoOrigin()
	http.Redirect(w, r, origin+done, http.StatusFound)
}

// browserSession is the live session of the request's cookie, or nil.
func (h *Handler) browserSession(r *http.Request) *auth.Session {
	c, err := r.Cookie(auth.SessionCookieName)
	if err != nil {
		return nil
	}
	s, err := h.Sessions.Validate(c.Value)
	if err != nil {
		return nil
	}
	return s
}

func (h *Handler) exchange(ctx context.Context, p *models.SSOProvider, code string, state sso.State) (sso.Identity, error) {
	ctx, cancel := context.WithTimeout(ctx, ssoTimeout)
	defer cancel()
	provider, err := h.discover(ctx, p)
	if err != nil {
		return sso.Identity{}, err
	}
	return provider.Exchange(ctx, code, state.Nonce, state.Verifier)
}

// ssoAccount finds the account of a provider account, by provider and `sub` alone, or makes one. The second value is
// the sso_error key when there is none to sign in to.
func (h *Handler) ssoAccount(r *http.Request, p *models.SSOProvider, identity sso.Identity, state sso.State) (*models.User, string) {
	broken := func(op string, err error) (*models.User, string) {
		logger.Errorf("sso: %s: %v", op, err)
		return nil, ssoErrFailed
	}
	existing := func(userID string) (*models.User, string) {
		u, err := h.Store.GetUser(userID)
		if errors.Is(err, db.ErrNotFound) {
			return nil, ssoErrRefused
		}
		if err != nil {
			return broken("load user", err)
		}
		if !canUseTwoStep(u) {
			return nil, ssoErrRefused
		}
		return u, ""
	}
	key := sso.LinkKey(p.ID, identity.Subject)
	userID, err := h.Store.SSOUser(key)
	if err == nil {
		return existing(userID)
	}
	if !errors.Is(err, db.ErrNotFound) {
		return broken("find account", err)
	}
	if !p.CreateAccounts || state.Confirm {
		return nil, ssoErrNoAccount
	}
	if h.PrivacyNoticeVersion != "" && state.Privacy != h.PrivacyNoticeVersion {
		return nil, ssoErrPrivacy
	}
	if h.Demo.Enabled {
		if status, msg := h.demoSignupDenied(r); status != 0 {
			return nil, msg
		}
	}
	giveBack := func() {}
	if !h.Demo.Enabled {
		var ok bool
		if giveBack, ok = h.takeSignup(r); !ok {
			return nil, "auth.errors.demo_signup_limit"
		}
	}
	u, err := h.Store.CreateSSOUser(sso.Username(identity), "localhost", func(u *models.User) {
		if h.PrivacyNoticeVersion != "" {
			accepted := time.Now().UTC()
			u.PrivacyNoticeVersion, u.PrivacyNoticeAcceptedAt = h.PrivacyNoticeVersion, &accepted
		}
	})
	if err != nil {
		giveBack()
		return broken("create account", err)
	}
	other, err := h.Store.LinkSSO(u.ID, p.ID, key, h.now().UTC())
	if err != nil {
		if perr := h.Store.PurgeUser(u.ID); perr != nil {
			logger.Errorf("sso: remove unused account %s: %v", u.ID, perr)
		}
		// Another first sign-in of the same person won.
		if errors.Is(err, db.ErrSSOTaken) && other != "" {
			return existing(other)
		}
		return broken("link new account", err)
	}
	if h.PrivacyNoticeVersion != "" {
		h.audit(u, "user.privacy_notice_accepted", "version "+h.PrivacyNoticeVersion)
	}
	return u, ""
}

func (h *Handler) finishLink(w http.ResponseWriter, r *http.Request, p *models.SSOProvider, identity sso.Identity, s *auth.Session) {
	u, err := h.Store.GetUser(s.UserID)
	if err != nil || !canUseTwoStep(u) {
		h.ssoFail(w, r, ssoErrRefused)
		return
	}
	_, err = h.Store.LinkSSO(u.ID, p.ID, sso.LinkKey(p.ID, identity.Subject), h.now().UTC())
	switch {
	case errors.Is(err, db.ErrSSOTaken):
		h.ssoFail(w, r, ssoErrAlreadyLinked)
		return
	case errors.Is(err, db.ErrNotFound):
		h.ssoFail(w, r, ssoErrUnavailable)
		return
	case err != nil:
		logger.Errorf("sso: link user %s: %v", u.ID, err)
		h.ssoFail(w, r, ssoErrFailed)
		return
	}
	h.protectionChanged(u.ID)
	h.securityNotice(u.ID, noticeSSOLinked)
	origin, _ := h.ssoOrigin()
	http.Redirect(w, r, origin+"/", http.StatusFound)
}

func (h *Handler) finishSSOForApp(w http.ResponseWriter, r *http.Request, u *models.User, p *models.SSOProvider, state sso.State) {
	code, err := h.makeAppCode(u, state.Challenge, p.ID, state.Confirm)
	if err != nil {
		logger.Errorf("sso: make app code: %v", err)
		h.ssoFail(w, r, ssoErrFailed)
		return
	}
	query := "?" + url.Values{"code": {code}, "state": {state.AppState}}.Encode()
	// Any app can register for cove:// addresses; this form names ours, so no other app is offered the code.
	target := "intent://sign-in" + query + "#Intent;scheme=cove;package=com.cove.chat;end"
	if state.Port != "android" {
		target = "http://127.0.0.1:" + state.Port + "/done" + query
	}
	http.Redirect(w, r, target, http.StatusFound)
}

// ---- Testing a provider ---------------------------------------------------- //

func (h *Handler) startSSOTest(w http.ResponseWriter, r *http.Request, testID, ticket string) {
	t, err := sso.Open(h.KEK, ticket, h.now())
	if err != nil || t.For != sso.ForTicket || t.Provider != testID {
		h.ssoFail(w, r, ssoErrExpired)
		return
	}
	first, err := h.Store.ClaimOnce("sso:"+hex.EncodeToString(sso.Hash(t.ID)), time.Unix(t.Expires, 0))
	if err != nil || !first {
		h.ssoFail(w, r, ssoErrExpired)
		return
	}
	test, err := h.Store.GetSSOTest(testID)
	if err != nil {
		h.ssoFail(w, r, ssoErrExpired)
		return
	}
	target, err := h.beginSSO(r.Context(), w, &test.Provider, sso.State{For: sso.ForTest, UserID: t.UserID})
	if err != nil {
		logger.Warnf("sso: test: %v", err)
		writeSSOTestPage(w, err)
		return
	}
	http.Redirect(w, r, target, http.StatusFound)
}

// finishSSOTest runs the whole sign-in and only reports it: no account, link or session.
func (h *Handler) finishSSOTest(w http.ResponseWriter, r *http.Request, state sso.State) {
	admin, err := h.Store.GetUser(state.UserID)
	test, terr := h.Store.GetSSOTest(state.Provider)
	if err != nil || terr != nil || !models.IsServerAdmin(admin.ServerRole) ||
		test.Provider.Fingerprint != state.Fingerprint || !h.now().Before(test.Expires) {
		h.ssoFail(w, r, ssoErrExpired)
		return
	}
	code := r.URL.Query().Get("code")
	if code == "" || r.URL.Query().Get("error") != "" {
		writeSSOTestPage(w, sso.ErrExchange)
		return
	}
	if _, err := h.exchange(r.Context(), &test.Provider, code, state); err != nil {
		logger.Warnf("sso: test: %v", err)
		writeSSOTestPage(w, err)
		return
	}
	if err := h.Store.MarkSSOTested(state.Fingerprint); err != nil {
		logger.Errorf("sso: record test: %v", err)
		writeSSOTestPage(w, errors.New("not saved"))
		return
	}
	h.audit(admin, "sso.test_ok", test.Provider.Issuer)
	writeSSOTestPage(w, nil)
}

// writeSSOTestPage says what worked. The text is all our own.
func writeSSOTestPage(w http.ResponseWriter, failure error) {
	steps := []string{"Found the provider", "The provider accepted the client ID, secret and code", "The sign-in answer is valid"}
	// passed is how many steps are known to have worked.
	passed, title := len(steps), "Sign-in works"
	if failure != nil {
		title = "Sign-in did not work"
		switch {
		case errors.Is(failure, sso.ErrExchange):
			passed = 1
		case errors.Is(failure, sso.ErrIDToken):
			passed = 2
		case errors.Is(failure, sso.ErrDiscovery):
			passed = 0
		}
	}
	var b strings.Builder
	b.WriteString(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width">` +
		`<title>Cove</title><body style="font-family:system-ui,sans-serif;margin:3rem auto;max-width:28rem;padding:0 1rem">`)
	b.WriteString("<h1>" + html.EscapeString(title) + "</h1><ul>")
	for i, step := range steps {
		result := "not checked"
		switch {
		case i < passed:
			result = "OK"
		case i == passed:
			result = "failed"
		}
		b.WriteString("<li>" + html.EscapeString(step) + ": " + result + "</li>")
	}
	b.WriteString("</ul><p>No account or session was made. You can close this tab.</p>")
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	_, _ = w.Write([]byte(b.String()))
}
