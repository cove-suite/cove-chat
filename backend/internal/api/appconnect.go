package api

import (
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/json"
	"errors"
	"net/http"
	"net/url"

	"cove/backend/internal/apistd"
	"cove/backend/internal/bots"
	"cove/backend/internal/db"
	"cove/backend/internal/models"
	"cove/backend/internal/store"
)

// One-step connection of an external app (docs/bots-api.md): the app sends an admin to the approval page, which hands
// a one-time code back to the app's address; the app's server trades it, with the verifier only it knows, for a bot.
// The bot is made or changed at the trade, never at the approval.

// AppConnectRequest is every parameter of the approval page. Unknown fields are refused.
type AppConnectRequest struct {
	Name        string `json:"name" example:"Task board"`
	Username    string `json:"username" example:"taskbot"`
	Description string `json:"description,omitempty"`
	RedirectURI string `json:"redirect_uri" example:"https://app.example.com/cove/callback"`
	WebhookURL  string `json:"webhook_url,omitempty"`
	// Scopes are space separated; empty means messages.send.
	Scopes              string `json:"scopes,omitempty" example:"messages.send members.read"`
	State               string `json:"state"`
	CodeChallenge       string `json:"code_challenge"`
	CodeChallengeMethod string `json:"code_challenge_method" example:"S256"`
}

// AppConnectBot names a bot.
type AppConnectBot struct {
	ID       string `json:"id"`
	Username string `json:"username"`
}

// AppConnectCheckResponse is what the approval page shows.
type AppConnectCheckResponse struct {
	Name          string   `json:"name"`
	Username      string   `json:"username"`
	UsernameTaken bool     `json:"username_taken"`
	Description   string   `json:"description"`
	Host          string   `json:"host"`
	WebhookHost   string   `json:"webhook_host"`
	Scopes        []string `json:"scopes"`
	// Reconnect is true when this app already has a bot, given in Bot; its username does not change.
	Reconnect bool           `json:"reconnect"`
	Bot       *AppConnectBot `json:"bot,omitempty"`
	// PreviousScopes is what was approved last time; only when reconnecting.
	PreviousScopes []string `json:"previous_scopes,omitempty"`
}

// AppConnectApproveResponse is where the browser goes next.
type AppConnectApproveResponse struct {
	RedirectTo string `json:"redirect_to"`
}

// AppConnectTokenRequest trades a code for a bot.
type AppConnectTokenRequest struct {
	Code         string `json:"code"`
	CodeVerifier string `json:"code_verifier"`
	RedirectURI  string `json:"redirect_uri"`
}

// AppConnectServer is this server as the app may show it. URL is empty when the server does not know its address.
type AppConnectServer struct {
	Name string `json:"name"`
	URL  string `json:"url"`
}

// AppConnectTokenResponse carries the bot's secrets, shown once.
type AppConnectTokenResponse struct {
	Bot   AppConnectBot `json:"bot"`
	Token string        `json:"token"`
	// WebhookSecret is empty without a webhook.
	WebhookSecret string           `json:"webhook_secret"`
	Scopes        []string         `json:"scopes"`
	Server        AppConnectServer `json:"server"`
	Reused        bool             `json:"reused"`
}

func botApp(b *models.Bot) *BotApp {
	if b.ConnectRedirect == "" {
		return nil
	}
	return &BotApp{Name: b.ConnectName, Host: bots.ConnectHost(b.ConnectRedirect), Scopes: b.ConnectScopes}
}

func connectFieldError(w http.ResponseWriter, field string) {
	apistd.WriteError(w, http.StatusBadRequest, apistd.CodeValidationFailed, "apiErrors.connect_request_invalid", map[string]string{"field": field})
}

// readAppConnect decodes and validates the page's parameters; it writes the refusal itself.
func (h *Handler) readAppConnect(w http.ResponseWriter, r *http.Request) (bots.Connect, bool) {
	var raw map[string]json.RawMessage
	if !decodeJSON(w, r, &raw, "apiErrors.invalid_json") {
		return bots.Connect{}, false
	}
	var p bots.ConnectParams
	fields := map[string]*string{
		"name": &p.Name, "username": &p.Username, "description": &p.Description, "redirect_uri": &p.RedirectURI,
		"webhook_url": &p.WebhookURL, "scopes": &p.Scopes, "state": &p.State, "code_challenge": &p.CodeChallenge,
		"code_challenge_method": &p.CodeChallengeMethod,
	}
	for name, value := range raw {
		dst, known := fields[name]
		if !known || json.Unmarshal(value, dst) != nil {
			connectFieldError(w, name)
			return bots.Connect{}, false
		}
	}
	c, bad := bots.ValidateConnect(p, h.IsDev)
	if bad != "" {
		connectFieldError(w, bad)
		return c, false
	}
	return c, true
}

// connectAllowed applies the bot policy to the person who approves; it writes the refusal itself.
func (h *Handler) connectAllowed(w http.ResponseWriter, u *models.User) bool {
	if !h.botsEnabled(w) {
		return false
	}
	if !h.mayCreateBots(u) {
		writeErrorCode(w, http.StatusForbidden, apistd.CodeForbidden, "apiErrors.bot_creation_not_allowed")
		return false
	}
	return true
}

func connectBotDisabled(w http.ResponseWriter) {
	writeErrorCode(w, http.StatusForbidden, apistd.CodeForbidden, "apiErrors.connect_bot_disabled")
}

// connectTarget is what the page shows and, when the app already has a bot, that bot.
func (h *Handler) connectTarget(w http.ResponseWriter, r *http.Request) (bots.Connect, AppConnectCheckResponse, bool) {
	var out AppConnectCheckResponse
	if !h.connectAllowed(w, adminActor(r)) {
		return bots.Connect{}, out, false
	}
	c, ok := h.readAppConnect(w, r)
	if !ok {
		return c, out, false
	}
	out = AppConnectCheckResponse{
		Name: c.Name, Username: c.Username, Description: c.Description, Host: c.Host, WebhookHost: c.WebhookHost, Scopes: c.ScopeList,
	}
	b, err := h.Store.FindConnectBot(c.RedirectURI)
	switch {
	case errors.Is(err, store.ErrBotNotFound):
		if out.UsernameTaken, err = h.Store.BotNameTaken(c.Username); err != nil {
			writeInternal(w, "app connect: check username", err, "apiErrors.connect_failed")
			return c, out, false
		}
	case err != nil:
		writeInternal(w, "app connect: find bot", err, "apiErrors.connect_failed")
		return c, out, false
	case b.Disabled:
		connectBotDisabled(w)
		return c, out, false
	default:
		u, err := h.Store.GetUser(b.ID)
		if err != nil {
			writeInternal(w, "app connect: load bot "+b.ID, err, "apiErrors.connect_failed")
			return c, out, false
		}
		out.Reconnect, out.Bot = true, &AppConnectBot{ID: b.ID, Username: u.Username}
		out.PreviousScopes = b.ConnectScopes
	}
	return c, out, true
}

// CheckAppConnect godoc
//
//	@Summary     Check an app's connection request
//	@Description Validates the parameters of the approval page and says what it should show. Changes nothing. A bad
//	@Description parameter is 400 `validation_failed` with `details.field`.
//	@Description **Access:** Server Admin (admin or owner).
//	@Tags        bots
//	@Accept      json
//	@Produce     json
//	@Security    BearerAuth
//	@Param       body body AppConnectRequest true "Page parameters"
//	@Success     200 {object} AppConnectCheckResponse
//	@Failure     400 {object} ErrorResponse
//	@Failure     401 {object} ErrorResponse
//	@Failure     403 {object} ErrorResponse
//	@Failure     429 {object} ErrorResponse
//	@Failure     500 {object} ErrorResponse
//	@Router      /api/admin/app-connect/check [post]
func (h *Handler) CheckAppConnect(w http.ResponseWriter, r *http.Request) {
	if _, out, ok := h.connectTarget(w, r); ok {
		writeJSON(w, http.StatusOK, out)
	}
}

// ApproveAppConnect godoc
//
//	@Summary     Approve an app's connection
//	@Description Validates again and answers the address to send the browser to, with a one-time code that lasts
//	@Description 2 minutes. No bot is made yet. A taken username is 409 `conflict`, unless the app already has a bot.
//	@Description **Access:** Server Admin (admin or owner).
//	@Tags        bots
//	@Accept      json
//	@Produce     json
//	@Security    BearerAuth
//	@Param       body body AppConnectRequest true "Page parameters"
//	@Success     200 {object} AppConnectApproveResponse
//	@Failure     400 {object} ErrorResponse
//	@Failure     401 {object} ErrorResponse
//	@Failure     403 {object} ErrorResponse
//	@Failure     409 {object} ErrorResponse
//	@Failure     429 {object} ErrorResponse
//	@Failure     500 {object} ErrorResponse
//	@Router      /api/admin/app-connect/approve [post]
func (h *Handler) ApproveAppConnect(w http.ResponseWriter, r *http.Request) {
	c, target, ok := h.connectTarget(w, r)
	if !ok {
		return
	}
	if target.UsernameTaken {
		writeErrorCode(w, http.StatusConflict, apistd.CodeConflict, "apiErrors.username_taken")
		return
	}
	raw := make([]byte, 32)
	if _, err := rand.Read(raw); err != nil {
		writeInternal(w, "app connect: make code", err, "apiErrors.connect_failed")
		return
	}
	code := base64.RawURLEncoding.EncodeToString(raw)
	to, err := url.Parse(c.RedirectURI)
	if err != nil {
		writeInternal(w, "app connect: redirect address", err, "apiErrors.connect_failed")
		return
	}
	to.RawQuery = url.Values{"code": {code}, "state": {c.State}}.Encode()
	h.sweepOneUse()
	err = h.Store.PutConnectCode(hashAppCode(code), db.ConnectCode{
		UserID: adminActor(r).ID, Challenge: c.CodeChallenge, Redirect: c.RedirectURI, Name: c.Name, Username: c.Username,
		Description: c.Description, WebhookURL: c.WebhookURL, Scopes: c.ScopeList, Expires: h.now().Add(appCodeTTL).UTC(),
	})
	if err != nil {
		writeInternal(w, "app connect: store code", err, "apiErrors.connect_failed")
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, AppConnectApproveResponse{RedirectTo: to.String()})
}

// ExchangeAppConnect godoc
//
//	@Summary     Collect the bot of an approved app connection
//	@Description Called by the app's server, with the code from the redirect and the verifier only it knows. A code
//	@Description lasts 2 minutes and works once; a wrong verifier or redirect address uses it up too. The first
//	@Description connection of a redirect address creates a bot; connecting it again gives the same bot a new token and
//	@Description webhook secret.
//	@Description **Access:** Public.
//	@Tags        bots
//	@Accept      json
//	@Produce     json
//	@Param       body body AppConnectTokenRequest true "Code, verifier and redirect address"
//	@Success     200 {object} AppConnectTokenResponse
//	@Failure     400 {object} ErrorResponse "connect_code_invalid, validation_failed or webhook_url_invalid"
//	@Failure     403 {object} ErrorResponse "forbidden or bots_disabled"
//	@Failure     409 {object} ErrorResponse "conflict or bot_limit_reached"
//	@Failure     429 {object} ErrorResponse
//	@Failure     500 {object} ErrorResponse
//	@Router      /api/apps/connect/token [post]
func (h *Handler) ExchangeAppConnect(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	var body AppConnectTokenRequest
	if !decodeJSON(w, r, &body, "apiErrors.invalid_json") {
		return
	}
	if body.Code == "" || body.CodeVerifier == "" || body.RedirectURI == "" {
		writeErrorCode(w, http.StatusBadRequest, apistd.CodeValidationFailed, "apiErrors.connect_request_invalid")
		return
	}
	invalid := func() {
		writeErrorCode(w, http.StatusBadRequest, apistd.CodeConnectCodeInvalid, "apiErrors.connect_code_invalid")
	}
	code, err := h.Store.TakeConnectCode(hashAppCode(body.Code))
	if errors.Is(err, db.ErrNotFound) {
		invalid()
		return
	}
	if err != nil {
		writeInternal(w, "app connect: use code", err, "apiErrors.connect_failed")
		return
	}
	sum := sha256.Sum256([]byte(body.CodeVerifier))
	proof := base64.RawURLEncoding.EncodeToString(sum[:])
	match := subtle.ConstantTimeCompare([]byte(proof), []byte(code.Challenge)) &
		subtle.ConstantTimeCompare([]byte(body.RedirectURI), []byte(code.Redirect))
	if match != 1 || !bots.ValidConnectVerifier(body.CodeVerifier) || !h.now().Before(code.Expires) {
		invalid()
		return
	}
	approver, err := h.Store.GetUser(code.UserID)
	if err != nil && !errors.Is(err, db.ErrNotFound) {
		writeInternal(w, "app connect: load approver", err, "apiErrors.connect_failed")
		return
	}
	if err != nil || !canUseTwoStep(approver) || !models.CanInstallBots(approver.ServerRole) {
		writeErrorCode(w, http.StatusForbidden, apistd.CodeForbidden, "apiErrors.connect_not_allowed")
		return
	}
	if !h.connectAllowed(w, approver) {
		return
	}
	// The rules may have changed since the approval (a development server restarted as a real one).
	if code.WebhookURL != "" && bots.ValidateWebhookURL(code.WebhookURL, h.IsDev) != nil {
		writeErrorCode(w, http.StatusBadRequest, apistd.CodeWebhookURLInvalid, "apiErrors.webhook_url_invalid")
		return
	}
	h.connectBot(w, approver, code)
}

// connectBot gives the app its bot: the one it already has, or a new one.
func (h *Handler) connectBot(w http.ResponseWriter, approver *models.User, code *db.ConnectCode) {
	fail := func(err error) { writeInternal(w, "app connect: make bot", err, "apiErrors.connect_failed") }
	secret := ""
	if code.WebhookURL != "" {
		var err error
		if secret, err = store.NewWebhookSecret(); err != nil {
			fail(err)
			return
		}
	}
	fill := func(b *models.Bot) {
		b.ConnectName, b.ConnectScopes = code.Name, code.Scopes
		b.WebhookURL, b.WebhookSecret = code.WebhookURL, secret
		b.Description = code.Description
	}
	resp := AppConnectTokenResponse{WebhookSecret: secret, Scopes: code.Scopes, Server: AppConnectServer{Name: h.ServerDomain}}
	if rp, ok := h.relyingParty(); ok {
		resp.Server.URL = rp.Origins[0]
	}
	host := bots.ConnectHost(code.Redirect)

	old, err := h.Store.FindConnectBot(code.Redirect)
	if errors.Is(err, store.ErrBotNotFound) {
		u, b, token, cerr := h.Store.CreateConnectBot(approver.ID, code.Username, code.Description, approver.Domain, code.Redirect, h.botSettings().MaxPerUser, fill)
		if cerr == nil {
			h.audit(approver, "app.connect", u.Username+"@"+host)
			resp.Bot, resp.Token = AppConnectBot{ID: b.ID, Username: u.Username}, token
			writeJSON(w, http.StatusOK, resp)
			return
		}
		// Another exchange of the same app may have made the bot meanwhile; then this one reconnects it.
		if old, err = h.Store.FindConnectBot(code.Redirect); errors.Is(err, store.ErrBotNotFound) {
			switch {
			case errors.Is(cerr, store.ErrBotLimit):
				writeErrorCode(w, http.StatusConflict, apistd.CodeBotLimitReached, "apiErrors.bot_limit_reached")
			case errors.Is(cerr, store.ErrUsernameTaken):
				writeErrorCode(w, http.StatusConflict, apistd.CodeConflict, "apiErrors.username_taken")
			default:
				fail(cerr)
			}
			return
		}
	}
	if err != nil {
		fail(err)
		return
	}
	u, err := h.Store.GetUser(old.ID)
	if err != nil {
		fail(err)
		return
	}
	_, token, err := h.Store.ReconnectBot(old.ID, fill)
	if errors.Is(err, store.ErrBotDisabled) {
		connectBotDisabled(w)
		return
	}
	if err != nil {
		fail(err)
		return
	}
	if h.Bots != nil {
		h.Bots.DisconnectBot(old.ID)
	}
	h.audit(approver, "app.reconnect", u.Username+"@"+host)
	resp.Bot, resp.Token, resp.Reused = AppConnectBot{ID: old.ID, Username: u.Username}, token, true
	writeJSON(w, http.StatusOK, resp)
}
