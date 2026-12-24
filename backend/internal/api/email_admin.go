package api

import (
	"errors"
	"net/http"
	"strings"
	"time"

	"cove/backend/internal/config"
	"cove/backend/internal/email"
	"cove/backend/internal/logger"
	"cove/backend/internal/models"
)

const maxSMTPPassword = 1024

// EmailServerResponse is the mail server as admins see it. The password is never returned.
type EmailServerResponse struct {
	Enabled     bool   `json:"enabled"`
	Host        string `json:"host"`
	Port        int    `json:"port" example:"587"`
	Security    string `json:"security" enums:"starttls,tls,none"`
	Username    string `json:"username"`
	From        string `json:"from" example:"Cove <cove@example.com>"`
	ServerURL   string `json:"server_url" example:"https://chat.example.com"`
	HasPassword bool   `json:"has_password"`
	// TestedAt is when a test mail went out with exactly these settings; absent when none did.
	TestedAt *time.Time `json:"tested_at,omitempty"`
}

// EmailServerRequest changes or tests the mail server. A field left out keeps its value.
type EmailServerRequest struct {
	Enabled      *bool   `json:"enabled,omitempty"`
	Host         *string `json:"host,omitempty"`
	Port         *int    `json:"port,omitempty"`
	Security     *string `json:"security,omitempty"`
	Username     *string `json:"username,omitempty"`
	From         *string `json:"from,omitempty"`
	ServerURL    *string `json:"server_url,omitempty"`
	SMTPPassword *string `json:"smtp_password,omitempty"`
	// Password is your own.
	Password string `json:"password"`
	// To is where the test mail goes (test only).
	To string `json:"to,omitempty"`
}

// EmailTestResponse says when the test mail went out.
type EmailTestResponse struct {
	SentAt time.Time `json:"sent_at"`
}

// applyEmail takes over the saved mail server settings.
func (h *Handler) applyEmail(c config.EmailConfig) {
	if h.Settings.SetEmail(c) && h.Hub != nil {
		h.Hub.BroadcastCapabilities()
	}
}

func (h *Handler) emailServerResponse(w http.ResponseWriter) {
	c := h.email()
	st, err := h.Store.EmailServerState()
	var password string
	if err == nil {
		password, err = h.mailer().Password(c, st)
	}
	if err != nil {
		writeInternal(w, "email: read the settings", err, "admin.errors.internal")
		return
	}
	out := EmailServerResponse{Enabled: c.Enabled, Host: c.Host, Port: c.Port, Security: c.Security, Username: c.Username,
		From: c.From, ServerURL: c.ServerURL, HasPassword: password != ""}
	if st.Tested != "" && st.Tested == h.mailer().Fingerprint(c, password) {
		out.TestedAt = &st.TestedAt
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, out)
}

// emailChange reads a change, checks the admin's own password and returns the settings and mail password it amounts to.
func (h *Handler) emailChange(w http.ResponseWriter, r *http.Request) (actor *models.User, body EmailServerRequest, c config.EmailConfig, password string, st models.EmailServerState, ok bool) {
	actor = adminActor(r)
	if !decodeJSONLimit(w, r, &body, 1<<14, "admin.errors.invalid_json") || !h.confirmPassword(w, actor, body.Password) {
		return
	}
	c = h.email()
	set := func(dst *string, v *string) {
		if v != nil {
			*dst = strings.TrimSpace(*v)
		}
	}
	set(&c.Host, body.Host)
	set(&c.Security, body.Security)
	set(&c.Username, body.Username)
	set(&c.From, body.From)
	set(&c.ServerURL, body.ServerURL)
	if body.Port != nil {
		c.Port = *body.Port
	}
	if body.Enabled != nil {
		c.Enabled = *body.Enabled
	}
	if c.Security == "" {
		c.Security = config.EmailStartTLS
	}
	st, err := h.Store.EmailServerState()
	if err == nil {
		password, err = h.mailer().Password(c, st)
	}
	if err != nil {
		writeInternal(w, "email: read the settings", err, "admin.errors.internal")
		return
	}
	if body.SMTPPassword != nil {
		password = *body.SMTPPassword
	}
	if len(password) > maxSMTPPassword {
		writeError(w, http.StatusBadRequest, "email.errors.password_long")
		return
	}
	ok = true
	return
}

// AdminGetEmail godoc
//
//	@Summary     Get the mail server settings
//	@Description **Access:** Server Admin or Owner.
//	@Tags        admin
//	@Produce     json
//	@Security    BearerAuth
//	@Success     200 {object} EmailServerResponse
//	@Failure     403 {object} ErrorResponse
//	@Router      /api/admin/email [get]
func (h *Handler) AdminGetEmail(w http.ResponseWriter, _ *http.Request) { h.emailServerResponse(w) }

// AdminPutEmail godoc
//
//	@Summary     Save the mail server settings
//	@Description Switching email on needs a successful test of exactly the saved settings first.
//	@Description **Access:** Server Admin or Owner, with their password.
//	@Tags        admin
//	@Accept      json
//	@Produce     json
//	@Security    BearerAuth
//	@Param       body body EmailServerRequest true "Settings"
//	@Success     200 {object} EmailServerResponse
//	@Failure     400 {object} ErrorResponse
//	@Failure     403 {object} ErrorResponse
//	@Failure     409 {object} ErrorResponse
//	@Router      /api/admin/email [put]
func (h *Handler) AdminPutEmail(w http.ResponseWriter, r *http.Request) {
	actor, body, c, password, st, ok := h.emailChange(w, r)
	if !ok {
		return
	}
	// Half-filled settings can be saved while email is off; what is there must still be well formed.
	probe := c
	if !c.Enabled {
		probe = fillEmpty(c)
	}
	if problem := email.Check(probe); problem != "" {
		writeError(w, http.StatusBadRequest, "email.errors."+problem)
		return
	}
	mailer := h.mailer()
	if c.Enabled && st.Tested != mailer.Fingerprint(c, password) {
		writeError(w, http.StatusConflict, "email.errors.test_first")
		return
	}
	switch {
	case body.SMTPPassword != nil && password != "":
		sealed, err := mailer.SealPassword(password)
		if err != nil {
			writeInternal(w, "email: seal the password", err, "admin.errors.internal")
			return
		}
		st.Password, st.PasswordFor = sealed, email.PasswordFor(c)
	case body.SMTPPassword != nil, st.PasswordFor != email.PasswordFor(c):
		// Another server, port or user never gets the old password.
		st.Password, st.PasswordFor = nil, ""
	}
	if err := h.Store.PutEmailServerState(st); err != nil {
		writeInternal(w, "email: save the password", err, "admin.errors.internal")
		return
	}
	if err := h.saveEmail(c); err != nil {
		logger.Warnf("email: save the settings: %v", err)
		writeError(w, http.StatusInternalServerError, "admin.errors.config_write_failed")
		return
	}
	h.applyLiveSettings()
	h.audit(actor, "email.update", c.Host)
	h.emailServerResponse(w)
}

// fillEmpty puts harmless values where nothing was filled in yet.
func fillEmpty(c config.EmailConfig) config.EmailConfig {
	for field, v := range map[*string]string{&c.Host: "localhost", &c.From: "cove@localhost", &c.ServerURL: "http://localhost"} {
		if *field == "" {
			*field = v
		}
	}
	if c.Port == 0 {
		c.Port = 587
	}
	return c
}

// saveEmail writes the settings where the other live settings live.
func (h *Handler) saveEmail(c config.EmailConfig) error {
	values := map[string]any{"email.enabled": c.Enabled, "email.host": c.Host, "email.security": c.Security,
		"email.username": c.Username, "email.from": c.From, "email.server_url": c.ServerURL}
	if c.Port != 0 {
		values["email.port"] = float64(c.Port)
	}
	changes, err := config.ValidateChanges(values)
	if err != nil {
		return err
	}
	if h.cluster != nil {
		return h.saveClusterSettings(changes)
	}
	if h.ConfigPath == "" {
		return errors.New("no config file")
	}
	patch := make([]config.Change, len(changes))
	for i, ch := range changes {
		patch[i] = ch.Change
	}
	return config.PatchFile(h.ConfigPath, patch)
}

// AdminTestEmail godoc
//
//	@Summary     Send a test email
//	@Description Sends to `to` with the settings of the request, saved or not.
//	@Description **Access:** Server Admin or Owner, with their password.
//	@Tags        admin
//	@Accept      json
//	@Produce     json
//	@Security    BearerAuth
//	@Param       body body EmailServerRequest true "Settings and `to`"
//	@Success     200 {object} EmailTestResponse
//	@Failure     400 {object} ErrorResponse
//	@Failure     403 {object} ErrorResponse
//	@Failure     429 {object} ErrorResponse
//	@Failure     502 {object} ErrorResponse
//	@Router      /api/admin/email/test [post]
func (h *Handler) AdminTestEmail(w http.ResponseWriter, r *http.Request) {
	actor, body, c, password, _, ok := h.emailChange(w, r)
	if !ok {
		return
	}
	if problem := email.Check(c); problem != "" {
		writeError(w, http.StatusBadRequest, "email.errors."+problem)
		return
	}
	to := strings.TrimSpace(body.To)
	if !email.ValidAddress(to) {
		writeError(w, http.StatusBadRequest, "email.errors.address")
		return
	}
	mailer := h.mailer()
	err := mailer.Test(r.Context(), c, password, to, email.Language(r.Header.Get("Accept-Language")))
	h.audit(actor, "email.test", c.Host)
	key := ""
	switch {
	case err == nil, errors.Is(err, email.ErrMaybeSent):
	case errors.Is(err, email.ErrLimit):
		writeError(w, http.StatusTooManyRequests, "email.errors.limit")
		return
	case errors.Is(err, email.ErrTLS):
		key = "tls"
	case errors.Is(err, email.ErrAuth):
		key = "auth"
	case errors.Is(err, email.ErrRefused):
		key = "refused"
	case errors.Is(err, email.ErrConnect):
		key = "connect"
	default:
		writeInternal(w, "email: test", err, "admin.errors.internal")
		return
	}
	if key != "" {
		writeError(w, http.StatusBadGateway, "email.errors."+key)
		return
	}
	sent := time.Now().UTC()
	// Sending takes a while: only the note of the test is written, not the state read before it.
	tested := mailer.Fingerprint(c, password)
	if err := h.Store.UpdateEmailServerState(func(st *models.EmailServerState) { st.Tested, st.TestedAt = tested, sent }); err != nil {
		writeInternal(w, "email: record the test", err, "admin.errors.internal")
		return
	}
	writeJSON(w, http.StatusOK, EmailTestResponse{SentAt: sent})
}
