package api

import (
	"context"
	"crypto/sha256"
	"encoding/base64"
	"errors"
	"html"
	"net/http"
	"slices"
	"strings"
	"time"

	"cove/backend/internal/db"
	"cove/backend/internal/email"
	"cove/backend/internal/models"
)

// A person's own email alerts (docs/email.md). The address is only ever answered to its owner.

var emailWaitChoices = []int{15, 60, 240, 1440}

// EmailResponse is the caller's email alerts. Address is empty when none was added.
type EmailResponse struct {
	Address     string `json:"address"`
	Confirmed   bool   `json:"confirmed"`
	Enabled     bool   `json:"enabled"`
	WaitMinutes int    `json:"wait_minutes"`
	OnlyDirect  bool   `json:"only_direct"`
	// Problem is "refused" after the mail server refused the address.
	Problem string `json:"problem,omitempty"`
}

// EmailSetRequest adds or replaces the address. Password is the account's own; an account without one confirms itself
// first, as for other account changes.
type EmailSetRequest struct {
	Address  string `json:"address"`
	Password string `json:"password"`
	// Language of the mails; left out, the Accept-Language header counts.
	Language string `json:"language,omitempty"`
}

// EmailConfirmRequest carries the 6-digit code.
type EmailConfirmRequest struct {
	Code string `json:"code"`
}

// EmailPrefsRequest changes the choices; a field left out keeps its value.
type EmailPrefsRequest struct {
	Enabled     *bool   `json:"enabled,omitempty"`
	WaitMinutes *int    `json:"wait_minutes,omitempty"`
	OnlyDirect  *bool   `json:"only_direct,omitempty"`
	Language    *string `json:"language,omitempty"`
}

// mailer is the email service with the settings in force.
func (h *Handler) mailer() *email.Service {
	s := &email.Service{Store: h.Store, KEK: h.KEK, Settings: h.email, ServerName: h.ServerDomain, Net: h.MailNet, Now: h.Now}
	if hub, ok := h.Hub.(interface{ IsUserOnline(string) bool }); ok {
		s.Online = hub.IsUserOnline
	}
	return s
}

// EmailAlertsAvailable reports whether the server sends email.
func (h *Handler) EmailAlertsAvailable() bool { return h.email().Enabled }

// RunEmailAlerts sends the alerts until ctx ends. Run it on one server only.
func (h *Handler) RunEmailAlerts(ctx context.Context, interval time.Duration) {
	h.mailer().Run(ctx, interval)
}

// SendEmailAlerts makes one pass and returns how many mails went out.
func (h *Handler) SendEmailAlerts(ctx context.Context) int { return h.mailer().SendDue(ctx) }

// WaitMail waits for the code mails being sent.
func (h *Handler) WaitMail() { h.mailWG.Wait() }

// emailCaller is the signed-in person; bots have no alerts. With on set, the server must be sending email.
func (h *Handler) emailCaller(w http.ResponseWriter, r *http.Request, on bool) (*models.User, bool) {
	w.Header().Set("Cache-Control", "no-store")
	u, ok := h.twoStepCaller(w, r)
	if ok && on && !h.email().Enabled {
		writeError(w, http.StatusNotFound, "email.errors.off")
		return nil, false
	}
	return u, ok
}

func (h *Handler) writeMyEmail(w http.ResponseWriter, status int, userID string) {
	out := EmailResponse{WaitMinutes: 60, OnlyDirect: true}
	rec, err := h.Store.EmailRecord(userID)
	if err == nil {
		out = EmailResponse{Confirmed: rec.Confirmed, Enabled: rec.Enabled, WaitMinutes: rec.WaitMinutes, OnlyDirect: rec.OnlyDirect, Problem: rec.Problem}
		out.Address, err = h.mailer().Address(rec)
	}
	if err != nil && !errors.Is(err, db.ErrNotFound) {
		writeInternal(w, "email: read the address", err, "email.errors.internal")
		return
	}
	writeJSON(w, status, out)
}

// GetMyEmail godoc
//
//	@Summary     Get your email alerts
//	@Description **Access:** Authenticated.
//	@Tags        email
//	@Produce     json
//	@Security    BearerAuth
//	@Success     200 {object} EmailResponse
//	@Router      /api/me/email [get]
func (h *Handler) GetMyEmail(w http.ResponseWriter, r *http.Request) {
	if u, ok := h.emailCaller(w, r, false); ok {
		h.writeMyEmail(w, http.StatusOK, u.ID)
	}
}

// SetMyEmail godoc
//
//	@Summary     Add or replace your email address
//	@Description Stores the address unconfirmed and sends a 6-digit code to it.
//	@Description **Access:** Authenticated, with your password or a fresh confirmation.
//	@Tags        email
//	@Accept      json
//	@Produce     json
//	@Security    BearerAuth
//	@Param       body body EmailSetRequest true "Address"
//	@Success     202 {object} EmailResponse
//	@Failure     400 {object} ErrorResponse
//	@Failure     403 {object} ErrorResponse
//	@Failure     404 {object} ErrorResponse
//	@Failure     429 {object} ErrorResponse
//	@Router      /api/me/email [post]
func (h *Handler) SetMyEmail(w http.ResponseWriter, r *http.Request) {
	var body EmailSetRequest
	if !decodeJSONLimit(w, r, &body, 1<<13, "email.errors.invalid_json") {
		return
	}
	u, ok := h.emailCaller(w, r, true)
	if !ok || !h.confirmPassword(w, u, body.Password) {
		return
	}
	address := strings.TrimSpace(body.Address)
	if !email.ValidAddress(address) {
		writeError(w, http.StatusBadRequest, "email.errors.address")
		return
	}
	lang := body.Language
	if lang == "" {
		lang = r.Header.Get("Accept-Language")
	}
	send, err := h.mailer().SetAddress(u.ID, address, email.Language(lang))
	switch {
	case errors.Is(err, email.ErrLimit):
		writeError(w, http.StatusTooManyRequests, "email.errors.limit")
		return
	case err != nil:
		writeInternal(w, "email: set the address", err, "email.errors.internal")
		return
	}
	if send != nil {
		h.mailWG.Add(1)
		go func() {
			defer h.mailWG.Done()
			send(context.Background()) // bounded by the send timeout
		}()
	}
	h.writeMyEmail(w, http.StatusAccepted, u.ID)
}

// ConfirmMyEmail godoc
//
//	@Summary     Confirm your email address
//	@Description **Access:** Authenticated. A code takes five tries and works for ten minutes.
//	@Tags        email
//	@Accept      json
//	@Produce     json
//	@Security    BearerAuth
//	@Param       body body EmailConfirmRequest true "Code"
//	@Success     200 {object} EmailResponse
//	@Failure     400 {object} ErrorResponse
//	@Router      /api/me/email/confirm [post]
func (h *Handler) ConfirmMyEmail(w http.ResponseWriter, r *http.Request) {
	var body EmailConfirmRequest
	if !decodeJSONLimit(w, r, &body, 1<<10, "email.errors.invalid_json") {
		return
	}
	u, ok := h.emailCaller(w, r, true)
	if !ok {
		return
	}
	switch err := h.mailer().Confirm(u.ID, strings.TrimSpace(body.Code)); {
	case errors.Is(err, email.ErrCode):
		writeError(w, http.StatusBadRequest, "email.errors.code")
	case errors.Is(err, email.ErrCodeExpired):
		writeError(w, http.StatusBadRequest, "email.errors.code_expired")
	case err != nil:
		writeInternal(w, "email: confirm", err, "email.errors.internal")
	default:
		h.writeMyEmail(w, http.StatusOK, u.ID)
	}
}

// UpdateMyEmail godoc
//
//	@Summary     Change your email alert choices
//	@Description **Access:** Authenticated.
//	@Tags        email
//	@Accept      json
//	@Produce     json
//	@Security    BearerAuth
//	@Param       body body EmailPrefsRequest true "Choices"
//	@Success     200 {object} EmailResponse
//	@Failure     400 {object} ErrorResponse
//	@Failure     404 {object} ErrorResponse
//	@Failure     409 {object} ErrorResponse
//	@Router      /api/me/email [patch]
func (h *Handler) UpdateMyEmail(w http.ResponseWriter, r *http.Request) {
	var body EmailPrefsRequest
	if !decodeJSONLimit(w, r, &body, 1<<10, "email.errors.invalid_json") {
		return
	}
	u, ok := h.emailCaller(w, r, true)
	if !ok {
		return
	}
	if body.WaitMinutes != nil && !slices.Contains(emailWaitChoices, *body.WaitMinutes) {
		writeError(w, http.StatusBadRequest, "email.errors.wait")
		return
	}
	unconfirmed := errors.New("unconfirmed")
	_, err := h.Store.UpdateEmailRecord(u.ID, func(rec *models.EmailRecord) error {
		if body.Enabled != nil {
			if *body.Enabled && !rec.Confirmed {
				return unconfirmed
			}
			// Switching on again is also how to try a refused address once more.
			if rec.Enabled = *body.Enabled; rec.Enabled {
				rec.Problem = ""
			}
		}
		if body.WaitMinutes != nil {
			rec.WaitMinutes = *body.WaitMinutes
		}
		if body.OnlyDirect != nil {
			rec.OnlyDirect = *body.OnlyDirect
		}
		if body.Language != nil {
			rec.Language = email.Language(*body.Language)
		}
		return nil
	})
	switch {
	case errors.Is(err, db.ErrNotFound):
		writeError(w, http.StatusNotFound, "email.errors.none")
	case errors.Is(err, unconfirmed):
		writeError(w, http.StatusConflict, "email.errors.unconfirmed")
	case err != nil:
		writeInternal(w, "email: change the choices", err, "email.errors.internal")
	default:
		h.writeMyEmail(w, http.StatusOK, u.ID)
	}
}

// DeleteMyEmail godoc
//
//	@Summary     Remove your email address
//	@Description **Access:** Authenticated.
//	@Tags        email
//	@Security    BearerAuth
//	@Success     204
//	@Router      /api/me/email [delete]
func (h *Handler) DeleteMyEmail(w http.ResponseWriter, r *http.Request) {
	u, ok := h.emailCaller(w, r, false)
	if !ok {
		return
	}
	if err := h.Store.DeleteEmailRecord(u.ID); err != nil {
		writeInternal(w, "email: remove the address", err, "email.errors.internal")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// stopStyle is the look of the mail card (email/message.go). The page's policy allows exactly this style.
const stopStyle = "body{margin:0;padding:24px 12px;background:#efe8dc;color:#16263b;font-family:-apple-system,'Segoe UI',Roboto,Tahoma,Arial,sans-serif;font-size:15px;line-height:23px}" +
	"main{max-width:440px;margin:0 auto;padding:28px;background:#f9f6f0;border:1px solid #ddd3c2;border-radius:12px;overflow-wrap:break-word}" +
	"h1{margin:0 0 12px;font-size:22px;line-height:30px;font-weight:600}" +
	"p{margin:0;color:#4d5b6b}" +
	"form{margin:16px 0 0}" +
	"button{font:inherit;font-weight:600;padding:9px 16px;border:0;border-radius:8px;background:#2f5d8c;color:#ffffff;cursor:pointer}" +
	"button:focus-visible{outline:2px solid #2f5d8c;outline-offset:2px}"

var stopPolicy = func() string {
	sum := sha256.Sum256([]byte(stopStyle))
	return "default-src 'none'; style-src 'sha256-" + base64.StdEncoding.EncodeToString(sum[:]) + "'; form-action 'self'; frame-ancestors 'none'"
}()

// stopPage writes the small page of the stop link. It loads nothing and redirects nowhere.
func stopPage(w http.ResponseWriter, status int, lang string, pick func(email.StopWords) (text, button string)) {
	words := email.StopPageWords(lang)
	text, button := pick(words)
	dir := "ltr"
	if words.RTL {
		dir = "rtl"
	}
	h := w.Header()
	h.Set("Content-Type", "text/html; charset=utf-8")
	h.Set("Cache-Control", "no-store")
	h.Set("Referrer-Policy", "no-referrer")
	h.Set("X-Content-Type-Options", "nosniff")
	h.Set("Content-Security-Policy", stopPolicy)
	w.WriteHeader(status)
	page := `<!DOCTYPE html><html lang="` + email.Language(lang) + `" dir="` + dir + `"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>` +
		html.EscapeString(words.Title) + "</title><style>" + stopStyle + "</style></head><body><main><h1>" +
		html.EscapeString(words.Title) + "</h1><p>" + html.EscapeString(text) + "</p>"
	if button != "" {
		// No action: the form posts to this very address, token included.
		page += `<form method="post"><button type="submit">` + html.EscapeString(button) + "</button></form>"
	}
	_, _ = w.Write([]byte(page + "</main></body></html>"))
}

func stopInvalid(w http.ResponseWriter, r *http.Request) {
	stopPage(w, http.StatusNotFound, email.Language(r.Header.Get("Accept-Language")), func(s email.StopWords) (string, string) { return s.Invalid, "" })
}

// EmailStopPage godoc
//
//	@Summary     The page of an email's stop link
//	@Description Shows one button and changes nothing, so mail scanners that open links do no harm.
//	@Description **Access:** Public, with the signed token of the email.
//	@Tags        email
//	@Produce     html
//	@Param       t query string true "Signed token"
//	@Success     200 {string} string
//	@Router      /api/email/stop [get]
func (h *Handler) EmailStopPage(w http.ResponseWriter, r *http.Request) {
	rec, ok := h.mailer().Stopper(r.URL.Query().Get("t"))
	if !ok {
		stopInvalid(w, r)
		return
	}
	stopPage(w, http.StatusOK, rec.Language, func(s email.StopWords) (string, string) { return s.Ask, s.Button })
}

// EmailStop godoc
//
//	@Summary     Stop the email alerts from a stop link
//	@Description The button of the stop page, and RFC 8058 one-click unsubscribe.
//	@Description **Access:** Public, with the signed token of the email.
//	@Tags        email
//	@Produce     html
//	@Param       t query string true "Signed token"
//	@Success     200 {string} string
//	@Router      /api/email/stop [post]
func (h *Handler) EmailStop(w http.ResponseWriter, r *http.Request) {
	rec, ok := h.mailer().Stopper(r.URL.Query().Get("t"))
	if !ok {
		stopInvalid(w, r)
		return
	}
	_, err := h.Store.UpdateEmailRecord(rec.UserID, func(cur *models.EmailRecord) error {
		cur.Enabled = false
		return nil
	})
	if err != nil {
		writeInternal(w, "email: stop", err, "email.errors.internal")
		return
	}
	stopPage(w, http.StatusOK, rec.Language, func(s email.StopWords) (string, string) { return s.Done, "" })
}
