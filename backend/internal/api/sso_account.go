package api

import (
	"encoding/json"
	"errors"
	"net/http"
	"slices"
	"time"

	"github.com/go-webauthn/webauthn/protocol"
	"github.com/go-webauthn/webauthn/webauthn"

	"cove/backend/internal/auth"
	"cove/backend/internal/db"
	"cove/backend/internal/logger"
	"cove/backend/internal/models"
	"cove/backend/internal/passkey"
	"cove/backend/internal/sso"
)

var errSSONotLinked = errors.New("api: provider is not connected")

// SSOAccountResponse is a provider as it concerns one account.
type SSOAccountResponse struct {
	ID        string `json:"id"`
	Name      string `json:"name" example:"Keycloak"`
	Connected bool   `json:"connected"`
}

// SSOLinkResponse is where to send the browser to connect a provider. It works once, in this browser.
type SSOLinkResponse struct {
	URL string `json:"url"`
}

// PasskeyConfirmRequest proves who you are with a passkey.
type PasskeyConfirmRequest struct {
	State      string          `json:"state"`
	Credential json.RawMessage `json:"credential" swaggertype:"object"`
}

// ssoAccountList is the enabled providers and any other the account is connected to.
func (h *Handler) ssoAccountList(sec *models.UserSecurity) ([]SSOAccountResponse, error) {
	all, err := h.Store.SSOProviders()
	if err != nil {
		return nil, err
	}
	_, available := h.ssoOrigin()
	out := []SSOAccountResponse{}
	for _, p := range all {
		_, linked := sec.Link(p.ID)
		if linked || p.Enabled && available {
			out = append(out, SSOAccountResponse{ID: p.ID, Name: p.Name, Connected: linked})
		}
	}
	return out, nil
}

// LinkSSO godoc
//
//	@Summary     Connect a sign-in provider to your account
//	@Description Needs your password, or a passkey or provider sign-in of the last 5 minutes on this session
//	@Description (the only choice for an account without a password). Send the browser to `url`; only the browser and
//	@Description session that asked can finish. It returns to / or to /login?sso_error=<key>. Web client only.
//	@Description **Access:** Authenticated.
//	@Tags        security
//	@Accept      json
//	@Produce     json
//	@Security    BearerAuth
//	@Param       id   path string true "Provider ID"
//	@Param       body body PasswordConfirmRequest true "Your password, or empty"
//	@Success     200 {object} SSOLinkResponse
//	@Failure     403 {object} ErrorResponse "admin.errors.password_invalid or security.errors.confirm_required"
//	@Failure     404 {object} ErrorResponse "security.errors.sso_unavailable"
//	@Failure     409 {object} ErrorResponse "security.errors.sso_already_linked"
//	@Failure     429 {object} ErrorResponse
//	@Failure     502 {object} ErrorResponse "security.errors.sso_failed"
//	@Router      /api/me/sso/{id}/link [post]
func (h *Handler) LinkSSO(w http.ResponseWriter, r *http.Request) {
	var body PasswordConfirmRequest
	if !decodeJSON(w, r, &body, "auth.errors.invalid_json") {
		return
	}
	u, ok := h.twoStepCaller(w, r)
	if !ok {
		return
	}
	if !(body.Password == "" && h.confirmed(r, u)) && !h.confirmPassword(w, u, body.Password) {
		return
	}
	p, err := h.enabledProvider(r.PathValue("id"))
	if errors.Is(err, db.ErrNotFound) {
		writeError(w, http.StatusNotFound, "security.errors.sso_unavailable")
		return
	}
	var sec *models.UserSecurity
	if err == nil {
		sec, err = h.Store.UserSecurity(u.ID)
	}
	if err != nil {
		writeInternal(w, "connect provider: load", err, "security.errors.internal")
		return
	}
	if _, linked := sec.Link(p.ID); linked {
		writeError(w, http.StatusConflict, "security.errors.sso_already_linked")
		return
	}
	target, err := h.beginSSO(r.Context(), w, p, sso.State{
		For: sso.ForLink, UserID: u.ID, SessionID: auth.SessionFromContext(r.Context()).ID,
	})
	if err != nil {
		logger.Warnf("sso: connect with provider %s: %v", p.ID, err)
		writeError(w, http.StatusBadGateway, "security.errors.sso_failed")
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, SSOLinkResponse{URL: target})
}

// UnlinkSSO godoc
//
//	@Summary     Disconnect a sign-in provider
//	@Description Refused when it is the only way you can sign in. **Access:** Authenticated.
//	@Tags        security
//	@Accept      json
//	@Security    BearerAuth
//	@Param       id   path string true "Provider ID"
//	@Param       body body PasswordConfirmRequest true "Your password"
//	@Success     204
//	@Failure     403 {object} ErrorResponse "admin.errors.password_invalid or security.errors.confirm_required"
//	@Failure     404 {object} ErrorResponse "security.errors.sso_not_linked"
//	@Failure     409 {object} ErrorResponse "security.errors.last_sign_in"
//	@Failure     429 {object} ErrorResponse
//	@Router      /api/me/sso/{id}/unlink [post]
func (h *Handler) UnlinkSSO(w http.ResponseWriter, r *http.Request) {
	u, ok := h.confirmedCaller(w, r)
	if !ok {
		return
	}
	id := r.PathValue("id")
	err := h.Store.UpdateSignIn(u.ID, func(sec *models.UserSecurity, facts db.SignInFacts) error {
		n := len(sec.SSO)
		sec.SSO = slices.DeleteFunc(slices.Clone(sec.SSO), func(l models.SSOLink) bool { return l.ProviderID == id })
		if len(sec.SSO) == n {
			return errSSONotLinked
		}
		if !h.hasWayIn(u, sec, facts) {
			return errLastWay
		}
		return nil
	})
	switch {
	case errors.Is(err, errSSONotLinked):
		writeError(w, http.StatusNotFound, "security.errors.sso_not_linked")
		return
	case errors.Is(err, errLastWay):
		writeError(w, http.StatusConflict, "security.errors.last_sign_in")
		return
	case err != nil:
		writeInternal(w, "disconnect provider", err, "security.errors.internal")
		return
	}
	h.protectionChanged(u.ID)
	h.securityNotice(u.ID, noticeSSOUnlinked)
	w.WriteHeader(http.StatusNoContent)
}

// StartPasskeyConfirm godoc
//
//	@Summary     Start proving who you are with a passkey
//	@Description For changes that ask an account without a password to confirm. **Access:** Authenticated.
//	@Tags        security
//	@Produce     json
//	@Security    BearerAuth
//	@Success     200 {object} PasskeyStartResponse
//	@Failure     400 {object} ErrorResponse "security.errors.passkey_invalid: you have no passkey"
//	@Failure     403 {object} ErrorResponse "security.errors.passkeys_off"
//	@Failure     429 {object} ErrorResponse
//	@Router      /api/me/passkeys/confirm/start [post]
func (h *Handler) StartPasskeyConfirm(w http.ResponseWriter, r *http.Request) {
	wa, ok := h.passkeyLibrary(w)
	if !ok {
		return
	}
	u, ok := h.twoStepCaller(w, r)
	if !ok {
		return
	}
	sec, err := h.Store.UserSecurity(u.ID)
	var creds []webauthn.Credential
	if err == nil {
		creds, err = credentialsOf(sec)
	}
	if err != nil {
		writeInternal(w, "passkey confirm: load", err, "security.errors.internal")
		return
	}
	if len(creds) == 0 {
		writeError(w, http.StatusBadRequest, "security.errors.passkey_invalid")
		return
	}
	options, session, err := wa.BeginDiscoverableLogin(webauthn.WithAllowedCredentials(webauthn.Credentials(creds).CredentialDescriptors()))
	if err != nil {
		writeInternal(w, "passkey confirm: start", err, "security.errors.internal")
		return
	}
	state, err := passkey.Seal(h.KEK, passkey.State{
		Purpose: passkey.PurposeConfirm, UserID: u.ID, Challenge: session.Challenge, Password: passkey.PasswordMark(u.PwdHash),
	}, h.now())
	if err != nil {
		writeInternal(w, "passkey confirm: state", err, "security.errors.internal")
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, PasskeyStartResponse{Options: options, State: state})
}

// ConfirmPasskey godoc
//
//	@Summary     Prove who you are with a passkey
//	@Description The session then counts as confirmed for 5 minutes. **Access:** Authenticated.
//	@Tags        security
//	@Accept      json
//	@Security    BearerAuth
//	@Param       body body PasskeyConfirmRequest true "State and credential"
//	@Success     204
//	@Failure     400 {object} ErrorResponse "security.errors.passkey_invalid"
//	@Failure     403 {object} ErrorResponse "security.errors.passkeys_off"
//	@Failure     429 {object} ErrorResponse
//	@Router      /api/me/passkeys/confirm [post]
func (h *Handler) ConfirmPasskey(w http.ResponseWriter, r *http.Request) {
	wa, ok := h.passkeyLibrary(w)
	if !ok {
		return
	}
	var body PasskeyConfirmRequest
	if !decodeJSON(w, r, &body, "auth.errors.invalid_json") {
		return
	}
	u, ok := h.twoStepCaller(w, r)
	if !ok {
		return
	}
	invalid := func() { writeError(w, http.StatusBadRequest, "security.errors.passkey_invalid") }
	now := h.now()
	state, err := passkey.Open(h.KEK, body.State, passkey.PurposeConfirm, now)
	if err != nil || state.UserID != u.ID || !state.SamePassword(u.PwdHash) {
		invalid()
		return
	}
	parsed, err := protocol.ParseCredentialRequestResponseBytes(body.Credential)
	if err != nil {
		invalid()
		return
	}
	fresh, err := h.claimState(state)
	if err != nil {
		writeInternal(w, "passkey confirm: mark used", err, "security.errors.internal")
		return
	}
	handle := string(parsed.Response.UserHandle)
	if !fresh || handle != "" && handle != u.ID {
		invalid()
		return
	}
	switch err := h.usePasskey(wa, u, state.Challenge, parsed, now.Truncate(time.Second)); {
	case errors.Is(err, errPasskeyCloned), errors.Is(err, errPasskeyRefused):
		invalid()
		return
	case err != nil:
		writeInternal(w, "passkey confirm", err, "security.errors.internal")
		return
	}
	if err := h.markConfirmed(auth.SessionFromContext(r.Context()).ID, u.ID); err != nil {
		writeInternal(w, "passkey confirm: save", err, "security.errors.internal")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
