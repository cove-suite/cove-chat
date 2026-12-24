package api

import (
	"errors"
	"net/http"
	"slices"
	"time"

	"cove/backend/internal/auth"
	"cove/backend/internal/db"
	"cove/backend/internal/models"
)

// confirmTTL is how long a passkey or a provider sign-in stands in for a password on one session.
const confirmTTL = 5 * time.Minute

var (
	errLastWay          = errors.New("api: this is the only way to sign in")
	errOffNeedsProvider = errors.New("admin.errors.sso_off_needs_provider")
	errOffNeedsAdmin    = errors.New("admin.errors.sso_off_needs_admin")
)

// ssoOrigin is the web address the provider sends people back to. It comes from the config only.
func (h *Handler) ssoOrigin() (string, bool) {
	rp, ok := h.relyingParty()
	if !ok {
		return "", false
	}
	return rp.Origins[0], true
}

func (h *Handler) ssoRedirectURI() string {
	origin, ok := h.ssoOrigin()
	if !ok {
		return ""
	}
	return origin + "/api/sso/done"
}

// ssoSettings are the live settings; a Handler built without them gets the defaults.
func (h *Handler) ssoSettings() (passwordSignIn, allowPrivate bool) {
	if h.Settings == nil {
		return true, false
	}
	return h.Settings.SSO()
}

// enabledProviders are the providers people can sign in with now: none without a usable web address.
func (h *Handler) enabledProviders() ([]models.SSOProvider, error) {
	if _, ok := h.ssoOrigin(); !ok {
		return nil, nil
	}
	all, err := h.Store.SSOProviders()
	if err != nil {
		return nil, err
	}
	return slices.DeleteFunc(all, func(p models.SSOProvider) bool { return !p.Enabled }), nil
}

// enabledProvider finds a provider that is switched on now, or returns db.ErrNotFound.
func (h *Handler) enabledProvider(id string) (*models.SSOProvider, error) {
	list, err := h.enabledProviders()
	if err != nil {
		return nil, err
	}
	for i := range list {
		if list[i].ID == id {
			return &list[i], nil
		}
	}
	return nil, db.ErrNotFound
}

// passwordsOff reports whether password sign-in is off in effect: switched off, with a tested provider still on.
// Without one, passwords work again by themselves.
func (h *Handler) passwordsOff() (bool, error) {
	if on, _ := h.ssoSettings(); on {
		return false, nil
	}
	list, err := h.enabledProviders()
	if err != nil {
		return false, err
	}
	for _, p := range list {
		tested, err := h.Store.SSOTested(p.Fingerprint)
		if err != nil || tested {
			return tested, err
		}
	}
	return false, nil
}

// passwordWorks reports whether u can sign in with a password. The owner always can.
func passwordWorks(u *models.User, off bool) bool {
	return len(u.PwdHash) > 0 && (!off || u.ServerRole == models.ServerRoleOwner)
}

// hasWayIn reports whether sec, as it would be after a change, still lets u sign in.
func (h *Handler) hasWayIn(u *models.User, sec *models.UserSecurity, facts db.SignInFacts) bool {
	var usable []string
	if _, ok := h.ssoOrigin(); ok {
		for _, p := range facts.Providers {
			if p.Enabled {
				usable = append(usable, p.ID)
			}
		}
	}
	on, _ := h.ssoSettings()
	off := (!on || facts.PasswordOff) && len(usable) > 0
	if passwordWorks(u, off) || len(sec.Passkeys) > 0 && h.PasskeysAvailable() {
		return true
	}
	return slices.ContainsFunc(sec.SSO, func(l models.SSOLink) bool { return slices.Contains(usable, l.ProviderID) })
}

// passwordOffCheck says whether password sign-in may be switched off by the admin whose record is sec: a tested
// provider must be on, and the admin must have a way in that is not a password.
func (h *Handler) passwordOffCheck(sec *models.UserSecurity, providers []models.SSOProvider, tested func(string) (bool, error)) error {
	usable := map[string]bool{}
	some := false
	if _, ok := h.ssoOrigin(); ok {
		for _, p := range providers {
			if !p.Enabled {
				continue
			}
			ok, err := tested(p.Fingerprint)
			if err != nil {
				return err
			}
			usable[p.ID] = ok
			some = some || ok
		}
	}
	if !some {
		return errOffNeedsProvider
	}
	if len(sec.Passkeys) > 0 && h.PasskeysAvailable() {
		return nil
	}
	for _, l := range sec.SSO {
		if usable[l.ProviderID] {
			return nil
		}
	}
	return errOffNeedsAdmin
}

// markConfirmed lets a session make changes that ask an account without a password to prove who it is.
func (h *Handler) markConfirmed(sessionID, userID string) error {
	h.sweepOneUse()
	return h.Store.ConfirmSession(sessionID, db.Confirmation{UserID: userID, Expires: h.now().Add(confirmTTL).UTC()})
}

// confirmed reports whether the request's session proved who u is in the last few minutes. A failed read is no.
func (h *Handler) confirmed(r *http.Request, u *models.User) bool {
	session := auth.SessionFromContext(r.Context())
	if session == nil {
		return false
	}
	c, err := h.Store.SessionConfirmation(session.ID)
	return err == nil && c.UserID == u.ID && h.now().Before(c.Expires)
}

// loadConfirmation fills u.Confirmed for an account without a password, which has nothing else to confirm with.
func (h *Handler) loadConfirmation(r *http.Request, u *models.User) {
	u.Confirmed = len(u.PwdHash) == 0 && h.confirmed(r, u)
}
