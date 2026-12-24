package api

import (
	"crypto/hmac"
	"errors"
	"net/http"
	"time"

	"cove/backend/internal/apistd"
	"cove/backend/internal/auth"
	"cove/backend/internal/db"
	"cove/backend/internal/logger"
	"cove/backend/internal/models"
	"cove/backend/internal/twofactor"
)

const (
	secondStepMaxFailures = 10
	// twoFactorSetupTTL is how long a started setup waits for its first code.
	twoFactorSetupTTL = 15 * time.Minute
)

// The notices the Cove account sends about two-step sign-in.
const (
	noticeTwoStepOn    = "Two-step sign-in is now on for your account."
	noticeTwoStepOff   = "Two-step sign-in is now off for your account.\n\nIf this wasn't you, change your password and turn it on again."
	noticeTwoStepReset = "A server admin removed two-step sign-in and passkeys from your account.\n\nSet them up again in Settings, Sign-in."
	noticeRecoveryUsed = "A recovery code was used to sign in to your account.\n\nIf this wasn't you, change your password now."
)

var (
	errInvalidCode  = errors.New("api: wrong two-step code")
	errTwoStepOff   = errors.New("api: two-step sign-in is off")
	errTwoStepOn    = errors.New("api: two-step sign-in is already on")
	errSetupExpired = errors.New("api: two-step setup expired")
)

// SecondStepRequiredResponse is the login answer for a right password on an account with two-step sign-in.
type SecondStepRequiredResponse struct {
	apistd.Envelope
	// Challenge goes back with the code to /api/login/second-step. It lasts 5 minutes.
	Challenge string `json:"challenge"`
	// Methods says what finishes the sign-in: "code" (/api/login/second-step), "passkey" (/api/login/passkey/*).
	Methods []string `json:"methods" example:"code,passkey"`
}

// SecondStepRequest finishes a sign-in: code is 6 digits or a recovery code.
type SecondStepRequest struct {
	Challenge string `json:"challenge"`
	Code      string `json:"code" example:"123456"`
}

// TwoFactorStatus describes two-step sign-in on the caller's account.
type TwoFactorStatus struct {
	Enabled      bool       `json:"enabled"`
	EnabledAt    *time.Time `json:"enabled_at,omitempty"`
	RecoveryLeft int        `json:"recovery_left"`
}

// SecurityResponse is the caller's sign-in protection. It never carries a secret or a code.
type SecurityResponse struct {
	TwoFactor         TwoFactorStatus   `json:"two_factor"`
	PasswordChangedAt *time.Time        `json:"password_changed_at,omitempty"`
	Passkeys          []PasskeyResponse `json:"passkeys"`
	Protection        ProtectionStatus  `json:"protection"`
	// HasPassword is false for an account made by a sign-in provider that never set one.
	HasPassword bool `json:"has_password"`
	// Confirmed is true while this session can make changes without a password, for an account that has none.
	Confirmed bool `json:"confirmed"`
	// SSO is the enabled sign-in providers and any other one this account is connected to.
	SSO []SSOAccountResponse `json:"sso"`
}

// PasswordConfirmRequest is the caller's own password. An account without one leaves it empty after a passkey
// (/api/me/passkeys/confirm) or a provider sign-in of the last 5 minutes on this session.
type PasswordConfirmRequest struct {
	Password string `json:"password"`
}

// TwoFactorSetupResponse is what an authenticator app needs.
type TwoFactorSetupResponse struct {
	Secret string `json:"secret"`
	URI    string `json:"uri" example:"otpauth://totp/Cove:alice?secret=JBSWY3DP&issuer=Cove"`
}

// TwoFactorCodeRequest is a 6 digit code from the authenticator app.
type TwoFactorCodeRequest struct {
	Code string `json:"code" example:"123456"`
}

// RecoveryCodesResponse carries the recovery codes. They are shown once.
type RecoveryCodesResponse struct {
	RecoveryCodes []string `json:"recovery_codes"`
}

func (h *Handler) now() time.Time {
	if h.Now != nil {
		return h.Now()
	}
	return time.Now()
}

// canUseTwoStep is true for a person's own account on this server.
func canUseTwoStep(u *models.User) bool {
	return !u.IsBot() && !u.IsSystem && !u.IsRemote() && u.Status != "deleted"
}

// secondStepNeeded runs after a right password. When the account needs a second step it answers with a challenge and
// returns true; a failed read answers 500, so the second step is never skipped by accident.
func (h *Handler) secondStepNeeded(w http.ResponseWriter, u *models.User) bool {
	sec, err := h.Store.UserSecurity(u.ID)
	if err != nil {
		writeInternal(w, "login: read sign-in protection", err, "auth.errors.session_failed")
		return true
	}
	passkey := len(sec.Passkeys) > 0 && h.PasskeysAvailable()
	var methods []string
	switch {
	case sec.TwoStep() && passkey:
		methods = []string{"code", "passkey"}
	case sec.TwoStep():
		methods = []string{"code"}
	case passkey && covered(h.signIn().require, u):
		// The rules ask this person to protect the account and a passkey is what they have.
		methods = []string{"passkey"}
	default:
		return false
	}
	challenge, err := twofactor.NewChallenge(h.KEK, u.ID, u.PwdHash, h.now())
	if err != nil {
		writeInternal(w, "login: make challenge", err, "auth.errors.session_failed")
		return true
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusForbidden, SecondStepRequiredResponse{
		Envelope:  apistd.Envelope{Error: "auth.errors.second_step_required", Code: apistd.CodeForStatus(http.StatusForbidden)},
		Challenge: challenge,
		Methods:   methods,
	})
	return true
}

// SecondStep godoc
//
//	@Summary     Finish a two-step sign-in
//	@Description Takes the challenge from /api/login and a code from the authenticator app, or an unused recovery code.
//	@Description Answers like /api/login. Each code works once. 10 wrong codes in 15 minutes lock the step.
//	@Description **Access:** Public.
//	@Tags        auth
//	@Accept      json
//	@Produce     json
//	@Param       body body SecondStepRequest true "Challenge and code"
//	@Success     200 {object} LoginResponse
//	@Failure     400 {object} ErrorResponse
//	@Failure     401 {object} ErrorResponse "auth.errors.invalid_code or auth.errors.challenge_expired"
//	@Failure     413 {object} ErrorResponse
//	@Failure     429 {object} ErrorResponse "too many requests or wrong codes (auth.errors.too_many_attempts)"
//	@Failure     500 {object} ErrorResponse
//	@Router      /api/login/second-step [post]
func (h *Handler) SecondStep(w http.ResponseWriter, r *http.Request) {
	var body SecondStepRequest
	if !decodeJSON(w, r, &body, "auth.errors.invalid_json") {
		return
	}
	now := h.now()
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
		writeInternal(w, "second step: load user", err, "auth.errors.session_failed")
		return
	}
	if !canUseTwoStep(u) || len(u.PwdHash) == 0 || !challenge.SamePassword(u.PwdHash) {
		expired()
		return
	}
	if !h.secondStep.attempt(u.ID, time.Now()) {
		writeError(w, http.StatusTooManyRequests, "auth.errors.too_many_attempts")
		return
	}
	usedRecovery, err := h.useCode(u.ID, body.Code, now)
	switch {
	case errors.Is(err, errInvalidCode):
		writeError(w, http.StatusUnauthorized, "auth.errors.invalid_code")
		return
	case errors.Is(err, errTwoStepOff):
		expired()
		return
	case err != nil:
		writeInternal(w, "second step: check code", err, "auth.errors.session_failed")
		return
	}
	h.secondStep.reset(u.ID)
	if h.refusedAsPasswordOff(w, u) {
		return
	}
	if usedRecovery {
		h.securityNotice(u.ID, noticeRecoveryUsed)
	}
	h.startSession(w, r, u)
}

// useCode consumes a time-based or recovery code in one transaction and reports whether it was a recovery code.
func (h *Handler) useCode(userID, code string, now time.Time) (recovery bool, err error) {
	code = twofactor.Normalize(code)
	err = h.Store.UpdateUserSecurity(userID, func(sec *models.UserSecurity) error {
		recovery = false
		if !sec.TwoStep() {
			return errTwoStepOff
		}
		if len(code) == twofactor.Digits {
			secret, err := twofactor.OpenSecret(h.KEK, userID, sec.Secret)
			if err != nil {
				return err
			}
			step, ok := twofactor.Match(secret, code, now, sec.LastStep)
			if !ok {
				return errInvalidCode
			}
			sec.LastStep = step
			return nil
		}
		hash := twofactor.HashRecoveryCode(h.KEK, userID, code)
		found := -1
		for i, stored := range sec.Recovery {
			if hmac.Equal(stored, hash) {
				found = i
			}
		}
		if found < 0 {
			return errInvalidCode
		}
		sec.Recovery = append(sec.Recovery[:found], sec.Recovery[found+1:]...)
		recovery = true
		return nil
	})
	return recovery, err
}

// securityNotice tells a person about a change to their sign-in. It never fails the request: problems are only logged.
func (h *Handler) securityNotice(userID, text string) {
	if err := h.notifyUser(userID, text); err != nil {
		logger.Warnf("api: security notice for user %s: %v", userID, err)
	}
}

func (h *Handler) recordPasswordChange(userID string) {
	at := h.now().UTC()
	err := h.Store.UpdateUserSecurity(userID, func(sec *models.UserSecurity) error {
		sec.PasswordChangedAt = &at
		return nil
	})
	if err != nil {
		logger.Warnf("api: record password change for user %s: %v", userID, err)
	}
}

// twoStepCaller loads the signed-in account and writes the refusal itself when it may not use two-step sign-in.
func (h *Handler) twoStepCaller(w http.ResponseWriter, r *http.Request) (*models.User, bool) {
	u, err := h.Store.GetUser(auth.SessionFromContext(r.Context()).UserID)
	if err != nil {
		userNotFoundOr(w, "two-step: load user", err)
		return nil, false
	}
	if !canUseTwoStep(u) {
		writeError(w, http.StatusForbidden, "security.errors.not_allowed")
		return nil, false
	}
	h.loadConfirmation(r, u)
	return u, true
}

// confirmedCaller is twoStepCaller for a change that needs the password again.
func (h *Handler) confirmedCaller(w http.ResponseWriter, r *http.Request) (*models.User, bool) {
	var body PasswordConfirmRequest
	if !decodeJSON(w, r, &body, "auth.errors.invalid_json") {
		return nil, false
	}
	u, ok := h.twoStepCaller(w, r)
	if !ok || !h.confirmPassword(w, u, body.Password) {
		return nil, false
	}
	return u, true
}

// GetMySecurity godoc
//
//	@Summary     Get your sign-in protection
//	@Description **Access:** Authenticated.
//	@Tags        security
//	@Produce     json
//	@Security    BearerAuth
//	@Success     200 {object} SecurityResponse
//	@Failure     401 {object} ErrorResponse
//	@Failure     403 {object} ErrorResponse
//	@Failure     500 {object} ErrorResponse
//	@Router      /api/me/security [get]
func (h *Handler) GetMySecurity(w http.ResponseWriter, r *http.Request) {
	u, ok := h.twoStepCaller(w, r)
	if !ok {
		return
	}
	sec, err := h.Store.UserSecurity(u.ID)
	if err != nil {
		writeInternal(w, "get sign-in protection", err, "security.errors.internal")
		return
	}
	protection, err := h.askProtection(u, sec)
	if err != nil {
		writeInternal(w, "get sign-in protection: rules", err, "security.errors.internal")
		return
	}
	providers, err := h.ssoAccountList(sec)
	if err != nil {
		writeInternal(w, "get sign-in protection: providers", err, "security.errors.internal")
		return
	}
	res := SecurityResponse{
		PasswordChangedAt: sec.PasswordChangedAt, Passkeys: passkeyList(sec), Protection: protection,
		HasPassword: len(u.PwdHash) > 0, SSO: providers, Confirmed: len(u.PwdHash) == 0 && h.confirmed(r, u),
	}
	if sec.TwoStep() {
		res.TwoFactor = TwoFactorStatus{Enabled: true, EnabledAt: sec.EnabledAt, RecoveryLeft: len(sec.Recovery)}
	}
	writeJSON(w, http.StatusOK, res)
}

// SetupTwoFactor godoc
//
//	@Summary     Start turning on two-step sign-in
//	@Description Returns a new authenticator secret. It waits 15 minutes for /api/me/two-factor/enable.
//	@Description **Access:** Authenticated.
//	@Tags        security
//	@Accept      json
//	@Produce     json
//	@Security    BearerAuth
//	@Param       body body PasswordConfirmRequest true "Your password"
//	@Success     200 {object} TwoFactorSetupResponse
//	@Failure     401 {object} ErrorResponse
//	@Failure     403 {object} ErrorResponse "wrong password (admin.errors.password_invalid)"
//	@Failure     409 {object} ErrorResponse "security.errors.already_on"
//	@Failure     429 {object} ErrorResponse
//	@Failure     500 {object} ErrorResponse
//	@Router      /api/me/two-factor/setup [post]
func (h *Handler) SetupTwoFactor(w http.ResponseWriter, r *http.Request) {
	u, ok := h.confirmedCaller(w, r)
	if !ok {
		return
	}
	secret, err := twofactor.NewSecret()
	if err == nil {
		var sealed []byte
		if sealed, err = twofactor.SealSecret(h.KEK, u.ID, secret); err == nil {
			until := h.now().Add(twoFactorSetupTTL).UTC()
			err = h.Store.UpdateUserSecurity(u.ID, func(sec *models.UserSecurity) error {
				if sec.TwoStep() {
					return errTwoStepOn
				}
				sec.PendingSecret, sec.PendingUntil = sealed, &until
				return nil
			})
		}
	}
	if errors.Is(err, errTwoStepOn) {
		writeError(w, http.StatusConflict, "security.errors.already_on")
		return
	}
	if err != nil {
		writeInternal(w, "two-step setup", err, "security.errors.internal")
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, TwoFactorSetupResponse{
		Secret: twofactor.EncodeSecret(secret),
		URI:    twofactor.URI(u.Username, secret),
	})
}

// EnableTwoFactor godoc
//
//	@Summary     Turn on two-step sign-in
//	@Description Confirms the setup with a code from the authenticator app and returns the recovery codes, once.
//	@Description **Access:** Authenticated.
//	@Tags        security
//	@Accept      json
//	@Produce     json
//	@Security    BearerAuth
//	@Param       body body TwoFactorCodeRequest true "Code"
//	@Success     200 {object} RecoveryCodesResponse
//	@Failure     400 {object} ErrorResponse "auth.errors.invalid_code"
//	@Failure     401 {object} ErrorResponse
//	@Failure     409 {object} ErrorResponse "security.errors.setup_expired"
//	@Failure     429 {object} ErrorResponse
//	@Failure     500 {object} ErrorResponse
//	@Router      /api/me/two-factor/enable [post]
func (h *Handler) EnableTwoFactor(w http.ResponseWriter, r *http.Request) {
	var body TwoFactorCodeRequest
	if !decodeJSON(w, r, &body, "auth.errors.invalid_json") {
		return
	}
	u, ok := h.twoStepCaller(w, r)
	if !ok {
		return
	}
	codes, hashes, err := twofactor.NewRecoveryCodes(h.KEK, u.ID)
	if err != nil {
		writeInternal(w, "two-step enable: recovery codes", err, "security.errors.internal")
		return
	}
	now := h.now()
	err = h.Store.UpdateUserSecurity(u.ID, func(sec *models.UserSecurity) error {
		if sec.TwoStep() || len(sec.PendingSecret) == 0 || sec.PendingUntil == nil || !now.Before(*sec.PendingUntil) {
			return errSetupExpired
		}
		secret, err := twofactor.OpenSecret(h.KEK, u.ID, sec.PendingSecret)
		if err != nil {
			return err
		}
		step, ok := twofactor.Match(secret, twofactor.Normalize(body.Code), now, 0)
		if !ok {
			return errInvalidCode
		}
		at := now.UTC()
		sec.Secret, sec.EnabledAt, sec.LastStep, sec.Recovery = sec.PendingSecret, &at, step, hashes
		sec.PendingSecret, sec.PendingUntil, sec.AskedAt = nil, nil, nil
		return nil
	})
	switch {
	case errors.Is(err, errSetupExpired):
		writeError(w, http.StatusConflict, "security.errors.setup_expired")
		return
	case errors.Is(err, errInvalidCode):
		writeError(w, http.StatusBadRequest, "auth.errors.invalid_code")
		return
	case err != nil:
		writeInternal(w, "two-step enable", err, "security.errors.internal")
		return
	}
	h.protectionChanged(u.ID)
	h.securityNotice(u.ID, noticeTwoStepOn)
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, RecoveryCodesResponse{RecoveryCodes: codes})
}

// turnOffTwoStep removes two-step sign-in and reports whether it was on.
func (h *Handler) turnOffTwoStep(userID string) (wasOn bool, err error) {
	err = h.Store.UpdateUserSecurity(userID, func(sec *models.UserSecurity) error {
		wasOn = sec.TwoStep()
		sec.TurnOffTwoStep()
		return nil
	})
	h.protectionChanged(userID)
	return wasOn, err
}

// DisableTwoFactor godoc
//
//	@Summary     Turn off two-step sign-in
//	@Description **Access:** Authenticated.
//	@Tags        security
//	@Accept      json
//	@Security    BearerAuth
//	@Param       body body PasswordConfirmRequest true "Your password"
//	@Success     204
//	@Failure     401 {object} ErrorResponse
//	@Failure     403 {object} ErrorResponse "wrong password (admin.errors.password_invalid)"
//	@Failure     429 {object} ErrorResponse
//	@Failure     500 {object} ErrorResponse
//	@Router      /api/me/two-factor/disable [post]
func (h *Handler) DisableTwoFactor(w http.ResponseWriter, r *http.Request) {
	u, ok := h.confirmedCaller(w, r)
	if !ok {
		return
	}
	wasOn, err := h.turnOffTwoStep(u.ID)
	if err != nil {
		writeInternal(w, "two-step disable", err, "security.errors.internal")
		return
	}
	if wasOn {
		h.securityNotice(u.ID, noticeTwoStepOff)
	}
	w.WriteHeader(http.StatusNoContent)
}

// RegenerateRecoveryCodes godoc
//
//	@Summary     Make new recovery codes
//	@Description The old codes stop working. **Access:** Authenticated.
//	@Tags        security
//	@Accept      json
//	@Produce     json
//	@Security    BearerAuth
//	@Param       body body PasswordConfirmRequest true "Your password"
//	@Success     200 {object} RecoveryCodesResponse
//	@Failure     401 {object} ErrorResponse
//	@Failure     403 {object} ErrorResponse "wrong password (admin.errors.password_invalid)"
//	@Failure     409 {object} ErrorResponse "security.errors.not_on"
//	@Failure     429 {object} ErrorResponse
//	@Failure     500 {object} ErrorResponse
//	@Router      /api/me/two-factor/recovery-codes [post]
func (h *Handler) RegenerateRecoveryCodes(w http.ResponseWriter, r *http.Request) {
	u, ok := h.confirmedCaller(w, r)
	if !ok {
		return
	}
	codes, hashes, err := twofactor.NewRecoveryCodes(h.KEK, u.ID)
	if err == nil {
		err = h.Store.UpdateUserSecurity(u.ID, func(sec *models.UserSecurity) error {
			if !sec.TwoStep() {
				return errTwoStepOff
			}
			sec.Recovery = hashes
			return nil
		})
	}
	if errors.Is(err, errTwoStepOff) {
		writeError(w, http.StatusConflict, "security.errors.not_on")
		return
	}
	if err != nil {
		writeInternal(w, "two-step recovery codes", err, "security.errors.internal")
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, RecoveryCodesResponse{RecoveryCodes: codes})
}

// AdminResetProtection godoc
//
//	@Summary     Reset someone's sign-in protection
//	@Description Removes two-step sign-in and passkeys from an account, for someone who lost their authenticator,
//	@Description recovery codes or passkeys.
//	@Description An admin cannot reset the owner or another admin; the owner can reset anyone. Audited.
//	@Description **Access:** Server Admin.
//	@Tags        admin
//	@Accept      json
//	@Security    BearerAuth
//	@Param       id   path string true "User ID"
//	@Param       body body PasswordConfirmRequest true "Your own password"
//	@Success     204
//	@Failure     401 {object} ErrorResponse
//	@Failure     403 {object} ErrorResponse
//	@Failure     404 {object} ErrorResponse
//	@Failure     429 {object} ErrorResponse
//	@Failure     500 {object} ErrorResponse
//	@Router      /api/admin/users/{id}/reset-protection [post]
func (h *Handler) AdminResetProtection(w http.ResponseWriter, r *http.Request) {
	actor := adminActor(r)
	var body PasswordConfirmRequest
	if !decodeJSON(w, r, &body, "auth.errors.invalid_json") {
		return
	}
	target, err := h.Store.GetUser(r.PathValue("id"))
	if err != nil && !errors.Is(err, db.ErrNotFound) {
		writeInternal(w, "reset protection: load user", err, "admin.errors.internal")
		return
	}
	if err != nil || !canUseTwoStep(target) {
		writeError(w, http.StatusNotFound, "admin.errors.not_found")
		return
	}
	if actor.ID != target.ID && actor.ServerRole != models.ServerRoleOwner && models.IsServerAdmin(target.ServerRole) {
		writeError(w, http.StatusForbidden, "admin.errors.forbidden")
		return
	}
	if !h.confirmPassword(w, actor, body.Password) {
		return
	}
	wasOn, err := h.resetProtection(target)
	if err != nil {
		writeInternal(w, "reset protection", err, "admin.errors.internal")
		return
	}
	h.secondStep.reset(target.ID)
	h.audit(actor, "user.reset_protection", target.Username)
	if wasOn {
		h.securityNotice(target.ID, noticeTwoStepReset)
	}
	w.WriteHeader(http.StatusNoContent)
}
