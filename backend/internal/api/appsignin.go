package api

import (
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"net/http"
	"time"

	"cove/backend/internal/db"
	"cove/backend/internal/models"
	"cove/backend/internal/passkey"
)

// App sign-in: the desktop and Android apps send the person to the browser, which signs in there and hands a one-time
// code back to the app. The app trades the code, with the verifier only it knows, for its own session.

const appCodeTTL = 2 * time.Minute

// AppSignInTarget is the app's proof request: base64url(SHA-256(verifier)), without padding.
type AppSignInTarget struct {
	Challenge string `json:"challenge"`
}

// AppCodeResponse is the one-time code to hand to the app.
type AppCodeResponse struct {
	Code string `json:"code"`
}

// AppSignInRequest trades a code for a session.
type AppSignInRequest struct {
	Code     string `json:"code"`
	Verifier string `json:"verifier"`
}

func validAppChallenge(c string) bool {
	b, err := base64.RawURLEncoding.Strict().DecodeString(c)
	return err == nil && len(b) == sha256.Size
}

func hashAppCode(code string) string {
	sum := sha256.Sum256([]byte(code))
	return hex.EncodeToString(sum[:])
}

// giveAppCode answers a finished sign-in of u with a code instead of a session.
func (h *Handler) giveAppCode(w http.ResponseWriter, u *models.User, challenge string) {
	code, err := h.makeAppCode(u, challenge, "", false)
	if err != nil {
		writeInternal(w, "app sign-in: make code", err, "auth.errors.session_failed")
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, AppCodeResponse{Code: code})
}

// makeAppCode stores a one-time code for u. providerID is set when a sign-in provider vouched for the person,
// and confirm when they were asked to prove who they are.
func (h *Handler) makeAppCode(u *models.User, challenge, providerID string, confirm bool) (string, error) {
	raw := make([]byte, 32)
	if _, err := rand.Read(raw); err != nil {
		return "", err
	}
	code := base64.RawURLEncoding.EncodeToString(raw)
	h.sweepOneUse()
	return code, h.Store.PutAppCode(hashAppCode(code), db.AppCode{
		UserID: u.ID, Challenge: challenge, Password: passkey.PasswordMark(u.PwdHash), Provider: providerID, Confirm: confirm,
		Expires: h.now().Add(appCodeTTL).UTC(),
	})
}

// AppSignIn godoc
//
//	@Summary     Finish an app sign-in
//	@Description Trades the one-time code the browser handed to the app, with the app's verifier, for a session.
//	@Description A code lasts 2 minutes and works once; a wrong verifier uses it up too.
//	@Description **Access:** Public.
//	@Tags        auth
//	@Accept      json
//	@Produce     json
//	@Param       body body AppSignInRequest true "Code and verifier"
//	@Success     200 {object} LoginResponse
//	@Failure     400 {object} ErrorResponse
//	@Failure     401 {object} ErrorResponse "auth.errors.app_code_invalid"
//	@Failure     429 {object} ErrorResponse
//	@Failure     500 {object} ErrorResponse
//	@Router      /api/login/app [post]
func (h *Handler) AppSignIn(w http.ResponseWriter, r *http.Request) {
	var body AppSignInRequest
	if !decodeJSON(w, r, &body, "auth.errors.invalid_json") {
		return
	}
	invalid := func() { writeError(w, http.StatusUnauthorized, "auth.errors.app_code_invalid") }
	code, err := h.Store.TakeAppCode(hashAppCode(body.Code))
	if errors.Is(err, db.ErrNotFound) {
		invalid()
		return
	}
	if err != nil {
		writeInternal(w, "app sign-in: use code", err, "auth.errors.session_failed")
		return
	}
	sum := sha256.Sum256([]byte(body.Verifier))
	proof := base64.RawURLEncoding.EncodeToString(sum[:])
	if !h.now().Before(code.Expires) || subtle.ConstantTimeCompare([]byte(proof), []byte(code.Challenge)) != 1 {
		invalid()
		return
	}
	u, err := h.Store.GetUser(code.UserID)
	if errors.Is(err, db.ErrNotFound) {
		invalid()
		return
	}
	if err != nil {
		writeInternal(w, "app sign-in: load user", err, "auth.errors.session_failed")
		return
	}
	if state := (passkey.State{Password: code.Password}); !canUseTwoStep(u) || !state.SamePassword(u.PwdHash) {
		invalid()
		return
	}
	if code.Provider == "" {
		h.startSession(w, r, u)
		return
	}
	// A provider switched off or removed since then stops this sign-in too.
	if _, err := h.enabledProvider(code.Provider); errors.Is(err, db.ErrNotFound) {
		invalid()
		return
	} else if err != nil {
		writeInternal(w, "app sign-in: load provider", err, "auth.errors.session_failed")
		return
	}
	session, token, err := h.newSession(w, r, u)
	if err == nil && code.Confirm {
		err = h.markConfirmed(session.ID, u.ID)
	}
	if err != nil {
		writeInternal(w, "app sign-in: start session", err, "auth.errors.session_failed")
		return
	}
	writeLogin(w, u, token)
}
