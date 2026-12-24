package api

import (
	"bytes"
	"encoding/json"
	"errors"
	"net/http"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/go-webauthn/webauthn/protocol"
	"github.com/go-webauthn/webauthn/webauthn"
	"github.com/google/uuid"

	"cove/backend/internal/db"
	"cove/backend/internal/logger"
	"cove/backend/internal/models"
	"cove/backend/internal/passkey"
	"cove/backend/internal/twofactor"
)

const (
	noticePasskeyAdded   = "A passkey was added to your account.\n\nIf this wasn't you, change your password and remove it in Settings, Sign-in."
	noticePasskeyRemoved = "A passkey was removed from your account.\n\nIf this wasn't you, change your password now."

	maxPasskeyName = 40
	// oneUseSweepEvery is how often a server removes expired one-use records, when there is sign-in traffic.
	oneUseSweepEvery = time.Minute
)

var (
	errPasskeyRefused = errors.New("api: passkey refused")
	errPasskeyCloned  = errors.New("api: passkey signature counter went back")
	errPasskeyLimit   = errors.New("api: too many passkeys")
	errPasskeyMissing = errors.New("api: no such passkey")
)

// PasskeyResponse is one saved passkey, without its key material.
type PasskeyResponse struct {
	ID         string     `json:"id"`
	Name       string     `json:"name" example:"Windows PC"`
	CreatedAt  time.Time  `json:"created_at"`
	LastUsedAt *time.Time `json:"last_used_at,omitempty"`
}

// PasskeyStartResponse carries the WebAuthn options for the browser and the state that goes back with the answer.
type PasskeyStartResponse struct {
	// Options is the standard WebAuthn JSON, {"publicKey": {...}}, with base64url values.
	Options any    `json:"options" swaggertype:"object"`
	State   string `json:"state"`
}

// AddPasskeyRequest finishes adding a passkey.
type AddPasskeyRequest struct {
	State string `json:"state"`
	// Credential is the browser's PublicKeyCredential in its standard JSON form.
	Credential json.RawMessage `json:"credential" swaggertype:"object"`
	Name       string          `json:"name" example:"Windows PC"`
}

// PasskeySignInStartRequest is empty to sign in with a passkey, or carries the challenge of a password sign-in to use
// one as its second step.
type PasskeySignInStartRequest struct {
	Challenge string `json:"challenge,omitempty"`
}

// PasskeySignInRequest finishes a passkey sign-in.
type PasskeySignInRequest struct {
	State      string          `json:"state"`
	Credential json.RawMessage `json:"credential" swaggertype:"object"`
	// App asks for a one-time code for an app (see /api/login/app) instead of a session here.
	App *AppSignInTarget `json:"app,omitempty"`
}

// webauthnUser is an account as the WebAuthn library sees it. The user handle is the user id.
type webauthnUser struct {
	user        *models.User
	credentials []webauthn.Credential
}

func (u webauthnUser) WebAuthnID() []byte                         { return []byte(u.user.ID) }
func (u webauthnUser) WebAuthnName() string                       { return u.user.Username }
func (u webauthnUser) WebAuthnDisplayName() string                { return u.user.Username }
func (u webauthnUser) WebAuthnCredentials() []webauthn.Credential { return u.credentials }

func credentialsOf(sec *models.UserSecurity) ([]webauthn.Credential, error) {
	out := make([]webauthn.Credential, len(sec.Passkeys))
	for i, p := range sec.Passkeys {
		if err := json.Unmarshal(p.Credential, &out[i]); err != nil {
			return nil, err
		}
	}
	return out, nil
}

func passkeyList(sec *models.UserSecurity) []PasskeyResponse {
	out := make([]PasskeyResponse, 0, len(sec.Passkeys))
	for _, p := range sec.Passkeys {
		out = append(out, PasskeyResponse{ID: p.ID, Name: p.Name, CreatedAt: p.CreatedAt, LastUsedAt: p.LastUsedAt})
	}
	return out
}

// relyingParty comes from the config only.
func (h *Handler) relyingParty() (passkey.RP, bool) {
	return passkey.Relying(h.FrontendOrigin, h.IsDev)
}

// passkeyRP is the relying party while passkeys are switched on and the server has one.
func (h *Handler) passkeyRP() (passkey.RP, bool) {
	if !h.signIn().passkeys {
		return passkey.RP{}, false
	}
	return h.relyingParty()
}

// PasskeysAvailable reports whether people can use passkeys right now.
func (h *Handler) PasskeysAvailable() bool {
	_, ok := h.passkeyRP()
	return ok
}

// passkeyLibrary answers for itself when passkeys cannot be used.
func (h *Handler) passkeyLibrary(w http.ResponseWriter) (*webauthn.WebAuthn, bool) {
	rp, ok := h.passkeyRP()
	if !ok {
		writeError(w, http.StatusForbidden, "security.errors.passkeys_off")
		return nil, false
	}
	wa, err := rp.Library()
	if err != nil {
		writeInternal(w, "passkeys: set up", err, "security.errors.internal")
		return nil, false
	}
	return wa, true
}

// claimState marks a ceremony as used and reports whether it was still unused.
func (h *Handler) claimState(s passkey.State) (bool, error) {
	h.sweepOneUse()
	return h.Store.ClaimOnce(s.ID(), time.Unix(s.Expires, 0))
}

func (h *Handler) sweepOneUse() {
	now := h.now()
	last := h.oneUseSwept.Load()
	if now.Unix()-last < int64(oneUseSweepEvery/time.Second) || !h.oneUseSwept.CompareAndSwap(last, now.Unix()) {
		return
	}
	if err := h.Store.SweepOneUse(now); err != nil {
		logger.Warnf("api: remove expired sign-in records: %v", err)
	}
}

// StartPasskey godoc
//
//	@Summary     Start adding a passkey
//	@Description Returns the WebAuthn options and a state that lasts 5 minutes and works once.
//	@Description **Access:** Authenticated.
//	@Tags        security
//	@Accept      json
//	@Produce     json
//	@Security    BearerAuth
//	@Param       body body PasswordConfirmRequest true "Your password"
//	@Success     200 {object} PasskeyStartResponse
//	@Failure     401 {object} ErrorResponse
//	@Failure     403 {object} ErrorResponse "wrong password (admin.errors.password_invalid) or security.errors.passkeys_off"
//	@Failure     409 {object} ErrorResponse "security.errors.passkey_limit"
//	@Failure     429 {object} ErrorResponse
//	@Failure     500 {object} ErrorResponse
//	@Router      /api/me/passkeys/start [post]
func (h *Handler) StartPasskey(w http.ResponseWriter, r *http.Request) {
	wa, ok := h.passkeyLibrary(w)
	if !ok {
		return
	}
	u, ok := h.confirmedCaller(w, r)
	if !ok {
		return
	}
	sec, err := h.Store.UserSecurity(u.ID)
	if err != nil {
		writeInternal(w, "passkey start: load", err, "security.errors.internal")
		return
	}
	if len(sec.Passkeys) >= models.MaxPasskeys {
		writeError(w, http.StatusConflict, "security.errors.passkey_limit")
		return
	}
	creds, err := credentialsOf(sec)
	if err != nil {
		writeInternal(w, "passkey start: saved passkeys", err, "security.errors.internal")
		return
	}
	options, session, err := wa.BeginRegistration(webauthnUser{u, creds},
		webauthn.WithExclusions(webauthn.Credentials(creds).CredentialDescriptors()))
	if err != nil {
		writeInternal(w, "passkey start", err, "security.errors.internal")
		return
	}
	state, err := passkey.Seal(h.KEK, passkey.State{
		Purpose: passkey.PurposeRegister, UserID: u.ID, Challenge: session.Challenge, Password: passkey.PasswordMark(u.PwdHash),
	}, h.now())
	if err != nil {
		writeInternal(w, "passkey start: state", err, "security.errors.internal")
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, PasskeyStartResponse{Options: options, State: state})
}

// AddPasskey godoc
//
//	@Summary     Add a passkey
//	@Description Takes the state from /api/me/passkeys/start and the browser's answer. The name is 1 to 40 characters.
//	@Description **Access:** Authenticated.
//	@Tags        security
//	@Accept      json
//	@Produce     json
//	@Security    BearerAuth
//	@Param       body body AddPasskeyRequest true "State, credential and name"
//	@Success     201 {object} PasskeyResponse
//	@Failure     400 {object} ErrorResponse "security.errors.passkey_invalid"
//	@Failure     401 {object} ErrorResponse
//	@Failure     403 {object} ErrorResponse "security.errors.passkeys_off"
//	@Failure     409 {object} ErrorResponse "security.errors.passkey_limit"
//	@Failure     429 {object} ErrorResponse
//	@Failure     500 {object} ErrorResponse
//	@Router      /api/me/passkeys [post]
func (h *Handler) AddPasskey(w http.ResponseWriter, r *http.Request) {
	wa, ok := h.passkeyLibrary(w)
	if !ok {
		return
	}
	var body AddPasskeyRequest
	if !decodeJSON(w, r, &body, "auth.errors.invalid_json") {
		return
	}
	u, ok := h.twoStepCaller(w, r)
	if !ok {
		return
	}
	invalid := func() { writeError(w, http.StatusBadRequest, "security.errors.passkey_invalid") }
	// Checked first, so a bad name does not use up the ceremony.
	name := strings.TrimSpace(body.Name)
	if n := utf8.RuneCountInString(name); n < 1 || n > maxPasskeyName {
		invalid()
		return
	}
	now := h.now()
	state, err := passkey.Open(h.KEK, body.State, passkey.PurposeRegister, now)
	if err != nil || state.UserID != u.ID || !state.SamePassword(u.PwdHash) {
		invalid()
		return
	}
	parsed, err := protocol.ParseCredentialCreationResponseBytes(body.Credential)
	if err != nil {
		invalid()
		return
	}
	fresh, err := h.claimState(state)
	if err != nil {
		writeInternal(w, "add passkey: mark used", err, "security.errors.internal")
		return
	}
	if !fresh {
		invalid()
		return
	}
	credential, err := wa.CreateCredential(webauthnUser{user: u}, webauthn.SessionData{
		Challenge:        state.Challenge,
		UserID:           []byte(u.ID),
		UserVerification: protocol.VerificationRequired,
		CredParams:       webauthn.CredentialParametersDefault(),
	}, parsed)
	if err != nil {
		logger.Debugf("api: passkey of user %s not accepted: %v", u.ID, err)
		invalid()
		return
	}
	// Attestation is not used, so its blobs are not kept.
	credential.Attestation = webauthn.CredentialAttestation{}
	raw, err := json.Marshal(credential)
	if err != nil {
		writeInternal(w, "add passkey: encode", err, "security.errors.internal")
		return
	}
	saved := models.Passkey{ID: uuid.NewString(), Credential: raw, Name: name, CreatedAt: now.UTC()}
	err = h.Store.UpdateUserSecurity(u.ID, func(sec *models.UserSecurity) error {
		if len(sec.Passkeys) >= models.MaxPasskeys {
			return errPasskeyLimit
		}
		creds, err := credentialsOf(sec)
		if err != nil {
			return err
		}
		if slices.ContainsFunc(creds, func(c webauthn.Credential) bool { return bytes.Equal(c.ID, credential.ID) }) {
			return errPasskeyRefused
		}
		sec.Passkeys = append(sec.Passkeys, saved)
		sec.AskedAt = nil
		return nil
	})
	switch {
	case errors.Is(err, errPasskeyLimit):
		writeError(w, http.StatusConflict, "security.errors.passkey_limit")
		return
	case errors.Is(err, errPasskeyRefused):
		invalid()
		return
	case err != nil:
		writeInternal(w, "add passkey", err, "security.errors.internal")
		return
	}
	h.protectionChanged(u.ID)
	h.securityNotice(u.ID, noticePasskeyAdded)
	writeJSON(w, http.StatusCreated, PasskeyResponse{ID: saved.ID, Name: saved.Name, CreatedAt: saved.CreatedAt})
}

// RemovePasskey godoc
//
//	@Summary     Remove a passkey
//	@Description **Access:** Authenticated.
//	@Tags        security
//	@Accept      json
//	@Security    BearerAuth
//	@Param       id   path string true "Passkey ID"
//	@Param       body body PasswordConfirmRequest true "Your password"
//	@Success     204
//	@Failure     401 {object} ErrorResponse
//	@Failure     403 {object} ErrorResponse "wrong password (admin.errors.password_invalid) or security.errors.passkeys_off"
//	@Failure     404 {object} ErrorResponse "security.errors.passkey_not_found"
//	@Failure     429 {object} ErrorResponse
//	@Failure     500 {object} ErrorResponse
//	@Router      /api/me/passkeys/{id}/remove [post]
func (h *Handler) RemovePasskey(w http.ResponseWriter, r *http.Request) {
	if _, ok := h.passkeyLibrary(w); !ok {
		return
	}
	u, ok := h.confirmedCaller(w, r)
	if !ok {
		return
	}
	id := r.PathValue("id")
	err := h.Store.UpdateSignIn(u.ID, func(sec *models.UserSecurity, facts db.SignInFacts) error {
		i := slices.IndexFunc(sec.Passkeys, func(p models.Passkey) bool { return p.ID == id })
		if i < 0 {
			return errPasskeyMissing
		}
		sec.Passkeys = slices.Delete(sec.Passkeys, i, i+1)
		if !h.hasWayIn(u, sec, facts) {
			return errLastWay
		}
		return nil
	})
	if errors.Is(err, errLastWay) {
		writeError(w, http.StatusConflict, "security.errors.last_sign_in")
		return
	}
	if errors.Is(err, errPasskeyMissing) {
		writeError(w, http.StatusNotFound, "security.errors.passkey_not_found")
		return
	}
	if err != nil {
		writeInternal(w, "remove passkey", err, "security.errors.internal")
		return
	}
	h.protectionChanged(u.ID)
	h.securityNotice(u.ID, noticePasskeyRemoved)
	w.WriteHeader(http.StatusNoContent)
}

// StartPasskeySignIn godoc
//
//	@Summary     Start a passkey sign-in
//	@Description With an empty body any passkey of this server may answer. With the `challenge` of a password sign-in
//	@Description (403 auth.errors.second_step_required) only that account's passkeys may.
//	@Description **Access:** Public.
//	@Tags        auth
//	@Accept      json
//	@Produce     json
//	@Param       body body PasskeySignInStartRequest true "Empty, or the challenge"
//	@Success     200 {object} PasskeyStartResponse
//	@Failure     400 {object} ErrorResponse
//	@Failure     401 {object} ErrorResponse "auth.errors.challenge_expired or auth.errors.passkey_failed"
//	@Failure     403 {object} ErrorResponse "security.errors.passkeys_off"
//	@Failure     429 {object} ErrorResponse
//	@Failure     500 {object} ErrorResponse
//	@Router      /api/login/passkey/start [post]
func (h *Handler) StartPasskeySignIn(w http.ResponseWriter, r *http.Request) {
	wa, ok := h.passkeyLibrary(w)
	if !ok {
		return
	}
	var body PasskeySignInStartRequest
	if !decodeJSON(w, r, &body, "auth.errors.invalid_json") {
		return
	}
	now := h.now()
	state := passkey.State{Purpose: passkey.PurposeSignIn}
	var options []webauthn.LoginOption
	if body.Challenge != "" {
		expired := func() { writeError(w, http.StatusUnauthorized, "auth.errors.challenge_expired") }
		challenge, err := twofactor.OpenChallenge(h.KEK, body.Challenge, now)
		if err != nil {
			expired()
			return
		}
		u, err := h.Store.GetUser(challenge.UserID)
		if errors.Is(err, db.ErrNotFound) {
			expired()
			return
		}
		if err != nil {
			writeInternal(w, "passkey sign-in: load user", err, "auth.errors.session_failed")
			return
		}
		if !canUseTwoStep(u) || len(u.PwdHash) == 0 || !challenge.SamePassword(u.PwdHash) {
			expired()
			return
		}
		sec, err := h.Store.UserSecurity(u.ID)
		var creds []webauthn.Credential
		if err == nil {
			creds, err = credentialsOf(sec)
		}
		if err != nil {
			writeInternal(w, "passkey sign-in: load passkeys", err, "auth.errors.session_failed")
			return
		}
		if len(creds) == 0 {
			writeError(w, http.StatusUnauthorized, "auth.errors.passkey_failed")
			return
		}
		state.UserID, state.Password = u.ID, passkey.PasswordMark(u.PwdHash)
		options = append(options, webauthn.WithAllowedCredentials(webauthn.Credentials(creds).CredentialDescriptors()))
	}
	assertion, session, err := wa.BeginDiscoverableLogin(options...)
	if err != nil {
		writeInternal(w, "passkey sign-in: start", err, "auth.errors.session_failed")
		return
	}
	state.Challenge = session.Challenge
	sealed, err := passkey.Seal(h.KEK, state, now)
	if err != nil {
		writeInternal(w, "passkey sign-in: state", err, "auth.errors.session_failed")
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, PasskeyStartResponse{Options: assertion, State: sealed})
}

// FinishPasskeySignIn godoc
//
//	@Summary     Finish a passkey sign-in
//	@Description Needs no password and no code. Answers like /api/login, or with `app` returns a one-time code and no
//	@Description session or cookies. Every refusal is 401 auth.errors.passkey_failed.
//	@Description **Access:** Public.
//	@Tags        auth
//	@Accept      json
//	@Produce     json
//	@Param       body body PasskeySignInRequest true "State and credential"
//	@Success     200 {object} LoginResponse "or AppCodeResponse when app was sent"
//	@Failure     400 {object} ErrorResponse
//	@Failure     401 {object} ErrorResponse "auth.errors.passkey_failed"
//	@Failure     403 {object} ErrorResponse "security.errors.passkeys_off"
//	@Failure     429 {object} ErrorResponse
//	@Failure     500 {object} ErrorResponse
//	@Router      /api/login/passkey/finish [post]
func (h *Handler) FinishPasskeySignIn(w http.ResponseWriter, r *http.Request) {
	wa, ok := h.passkeyLibrary(w)
	if !ok {
		return
	}
	var body PasskeySignInRequest
	if !decodeJSON(w, r, &body, "auth.errors.invalid_json") {
		return
	}
	refused := func() { writeError(w, http.StatusUnauthorized, "auth.errors.passkey_failed") }
	broken := func(op string, err error) {
		writeInternal(w, "passkey sign-in: "+op, err, "auth.errors.session_failed")
	}
	if body.App != nil && !validAppChallenge(body.App.Challenge) {
		refused()
		return
	}
	now := h.now()
	state, err := passkey.Open(h.KEK, body.State, passkey.PurposeSignIn, now)
	if err != nil {
		refused()
		return
	}
	parsed, err := protocol.ParseCredentialRequestResponseBytes(body.Credential)
	if err != nil {
		refused()
		return
	}
	fresh, err := h.claimState(state)
	if err != nil {
		broken("mark used", err)
		return
	}
	if !fresh {
		refused()
		return
	}
	// The user handle names the account. As a second step it must be the account that gave the password.
	handle := string(parsed.Response.UserHandle)
	userID := state.UserID
	if userID == "" {
		userID = handle
	}
	if userID == "" || len(userID) > 64 || (handle != "" && handle != userID) {
		refused()
		return
	}
	u, err := h.Store.GetUser(userID)
	if errors.Is(err, db.ErrNotFound) {
		refused()
		return
	}
	if err != nil {
		broken("load user", err)
		return
	}
	if !canUseTwoStep(u) || u.ID != userID || (state.UserID != "" && !state.SamePassword(u.PwdHash)) {
		refused()
		return
	}
	err = h.usePasskey(wa, u, state.Challenge, parsed, now)
	switch {
	case errors.Is(err, errPasskeyCloned):
		logger.Warnf("api: passkey sign-in refused for user %s: the signature counter went back (the passkey may be copied)", u.ID)
		refused()
		return
	case errors.Is(err, errPasskeyRefused):
		refused()
		return
	case err != nil:
		broken("check", err)
		return
	}
	if body.App != nil {
		h.giveAppCode(w, u, body.App.Challenge)
		return
	}
	h.startSession(w, r, u)
}

// usePasskey checks the answer against the account's passkeys and saves the sign count and last use, in one
// transaction.
func (h *Handler) usePasskey(wa *webauthn.WebAuthn, u *models.User, challenge string, parsed *protocol.ParsedCredentialAssertionData, now time.Time) error {
	return h.Store.UpdateUserSecurity(u.ID, func(sec *models.UserSecurity) error {
		creds, err := credentialsOf(sec)
		if err != nil {
			return err
		}
		credential, err := wa.ValidateLogin(webauthnUser{u, creds}, webauthn.SessionData{
			Challenge:        challenge,
			UserID:           []byte(u.ID),
			UserVerification: protocol.VerificationRequired,
		}, parsed)
		if err != nil {
			logger.Debugf("api: passkey of user %s not accepted: %v", u.ID, err)
			return errPasskeyRefused
		}
		if credential.Authenticator.CloneWarning {
			return errPasskeyCloned
		}
		i := slices.IndexFunc(creds, func(c webauthn.Credential) bool { return bytes.Equal(c.ID, credential.ID) })
		if i < 0 {
			return errPasskeyRefused
		}
		raw, err := json.Marshal(credential)
		if err != nil {
			return err
		}
		at := now.UTC()
		sec.Passkeys[i].Credential, sec.Passkeys[i].LastUsedAt = raw, &at
		return nil
	})
}
