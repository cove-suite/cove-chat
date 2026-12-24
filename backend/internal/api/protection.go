package api

import (
	"errors"
	"net/http"
	"slices"
	"sync"
	"time"

	"cove/backend/internal/auth"
	"cove/backend/internal/config"
	"cove/backend/internal/db"
	"cove/backend/internal/logger"
	"cove/backend/internal/models"
)

// The sign-in rules: who must protect their account, and what happens to those who do not.

// gateCacheTTL is how long the gate trusts what it read about a person. A change made on this server, or announced by
// another node of a cluster, drops the entry at once.
const gateCacheTTL = 30 * time.Second

// gateExempt are the signed-in routes someone who is shut out can still use: what it takes to see why, set up the
// protection and sign out. Public routes never pass the gate.
var gateExempt = map[string]bool{
	"GET /api/me":                            true,
	"GET /api/me/security":                   true,
	"POST /api/me/two-factor/setup":          true,
	"POST /api/me/two-factor/enable":         true,
	"POST /api/me/two-factor/disable":        true,
	"POST /api/me/two-factor/recovery-codes": true,
	"POST /api/me/passkeys/start":            true,
	"POST /api/me/passkeys":                  true,
	"POST /api/me/passkeys/{id}/remove":      true,
	"POST /api/me/passkeys/confirm/start":    true,
	"POST /api/me/passkeys/confirm":          true,
	"POST /api/me/sso/{id}/link":             true,
	"POST /api/logout":                       true,
}

// ProtectionStatus says whether the rules still want this person to protect the account.
type ProtectionStatus struct {
	// Required is true when the rules cover the person and the account is not protected yet.
	Required bool `json:"required"`
	// DueAt is when requests start to be refused (security.errors.protection_required).
	DueAt *time.Time `json:"due_at,omitempty"`
}

type signInPolicy struct {
	passkeys bool // the admin's switch
	require  string
	days     int
}

func (p signInPolicy) due(asked time.Time) time.Time {
	return asked.Add(time.Duration(p.days) * 24 * time.Hour)
}

// signIn is the sign-in rules in force; a Handler built without live settings gets the defaults.
func (h *Handler) signIn() signInPolicy {
	if h.Settings == nil {
		return signInPolicy{passkeys: true, require: config.ProtectNobody, days: config.DefaultProtectionDays}
	}
	passkeys, require, days := h.Settings.SignIn()
	return signInPolicy{passkeys: passkeys, require: require, days: days}
}

// covered reports whether the rule asks this account to be protected. Bots, remote and system accounts never are.
func covered(require string, u *models.User) bool {
	switch require {
	case config.ProtectEveryone:
		return canUseTwoStep(u)
	case config.ProtectTeam:
		return canUseTwoStep(u) && models.IsServerStaff(u.ServerRole)
	}
	return false
}

// ssoRule is what the rules need to know about the providers: read once, outside any transaction.
type ssoRule struct {
	enabled     []string
	passwordOff bool
}

func (h *Handler) ssoRule() (ssoRule, error) {
	list, err := h.enabledProviders()
	if err != nil {
		return ssoRule{}, err
	}
	off, err := h.passwordsOff()
	rule := ssoRule{passwordOff: off}
	for _, p := range list {
		rule.enabled = append(rule.enabled, p.ID)
	}
	return rule, err
}

// protected is two-step sign-in, a passkey while passkeys work, or a sign-in provider for an account that cannot be
// signed in to with a password alone.
func (h *Handler) protected(u *models.User, sec *models.UserSecurity, rule ssoRule) bool {
	if sec.TwoStep() || len(sec.Passkeys) > 0 && h.PasskeysAvailable() {
		return true
	}
	return !passwordWorks(u, rule.passwordOff) &&
		slices.ContainsFunc(sec.SSO, func(l models.SSOLink) bool { return slices.Contains(rule.enabled, l.ProviderID) })
}

// askProtection is the moment the server asks a person to protect the account: it starts their time when the rules
// want protection they do not have, and forgets it otherwise. sec is the record the caller just read.
func (h *Handler) askProtection(u *models.User, sec *models.UserSecurity) (ProtectionStatus, error) {
	policy := h.signIn()
	rule, err := h.ssoRule()
	if err != nil {
		return ProtectionStatus{}, err
	}
	required := covered(policy.require, u) && !h.protected(u, sec, rule)
	asked := sec.AskedAt
	if required == (asked == nil) {
		now := h.now().UTC()
		err := h.Store.UpdateUserSecurity(u.ID, func(sec *models.UserSecurity) error {
			switch {
			case !covered(policy.require, u) || h.protected(u, sec, rule):
				sec.AskedAt = nil
			case sec.AskedAt == nil:
				sec.AskedAt = &now
			}
			asked, required = sec.AskedAt, sec.AskedAt != nil
			return nil
		})
		if err != nil {
			return ProtectionStatus{}, err
		}
		h.protectionChanged(u.ID)
	}
	if !required {
		return ProtectionStatus{}, nil
	}
	due := policy.due(*asked)
	return ProtectionStatus{Required: true, DueAt: &due}, nil
}

// ProtectionBlocked reports whether the sign-in rules shut this account out now. With the rule on nobody it reads
// nothing from the database. An error means the answer is unknown, and the caller must refuse.
func (h *Handler) ProtectionBlocked(userID string) (bool, error) {
	policy := h.signIn()
	if policy.require == config.ProtectNobody {
		return false, nil
	}
	now := h.now()
	entry, generation, ok := h.gateCache.get(userID, policy, now)
	if !ok {
		asked, err := h.askedAt(userID, policy.require)
		if err != nil {
			return false, err
		}
		entry = gateEntry{asked: asked, require: policy.require, passkeys: policy.passkeys, read: now}
		h.gateCache.put(userID, entry, generation)
	}
	return !entry.asked.IsZero() && !now.Before(policy.due(entry.asked)), nil
}

// askedAt is when the person's time started, or zero when the rules do not ask anything of them. It starts the time
// for someone who was never asked.
func (h *Handler) askedAt(userID, require string) (time.Time, error) {
	u, err := h.Store.GetUser(userID)
	if errors.Is(err, db.ErrNotFound) {
		return time.Time{}, nil
	}
	if err != nil || !covered(require, u) {
		return time.Time{}, err
	}
	sec, err := h.Store.UserSecurity(userID)
	if err != nil {
		return time.Time{}, err
	}
	rule, err := h.ssoRule()
	if err != nil || h.protected(u, sec, rule) {
		return time.Time{}, err
	}
	if sec.AskedAt == nil {
		// An app that never reads /api/me/security must not keep the time from starting.
		now := h.now().UTC()
		err := h.Store.UpdateUserSecurity(userID, func(sec *models.UserSecurity) error {
			if sec.AskedAt == nil && !h.protected(u, sec, rule) {
				sec.AskedAt = &now
			}
			if sec.AskedAt != nil {
				now = *sec.AskedAt
			}
			return nil
		})
		return now, err
	}
	return *sec.AskedAt, nil
}

// protectionGate refuses a signed-in request of someone whose time to protect the account has run out. It runs after
// Sessions.Require on every such route.
func (h *Handler) protectionGate(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !gateExempt[r.Pattern] {
			blocked, err := h.ProtectionBlocked(auth.SessionFromContext(r.Context()).UserID)
			if err != nil {
				writeInternal(w, "check sign-in rules", err, "security.errors.internal")
				return
			}
			if blocked {
				writeError(w, http.StatusForbidden, "security.errors.protection_required")
				return
			}
		}
		next.ServeHTTP(w, r)
	})
}

// protectionChanged makes the gate read the account again, here and on the other nodes.
func (h *Handler) protectionChanged(userID string) {
	h.gateCache.drop(userID)
	if h.cluster != nil {
		h.cluster.Publish(protectionTopic, []byte(userID))
	}
}

// roleChanged forgets the running time of someone the rules no longer cover.
func (h *Handler) roleChanged(userID string) {
	u, err := h.Store.GetUser(userID)
	if err == nil && !covered(h.signIn().require, u) {
		err = h.forgetAsked(userID)
	}
	if err != nil {
		logger.Warnf("api: apply the sign-in rules to user %s: %v", userID, err)
	}
	h.protectionChanged(userID)
}

func (h *Handler) forgetAsked(userID string) error {
	return h.Store.UpdateUserSecurity(userID, func(sec *models.UserSecurity) error {
		sec.AskedAt = nil
		return nil
	})
}

// clearStaleAsked runs after the rules changed: whoever they no longer want anything from starts afresh if a later
// change covers them again.
func (h *Handler) clearStaleAsked() {
	ids, err := h.Store.UsersAskedToProtect()
	if err != nil {
		logger.Warnf("api: apply the new sign-in rules: %v", err)
		return
	}
	require := h.signIn().require
	rule, err := h.ssoRule()
	if err != nil {
		logger.Warnf("api: apply the new sign-in rules: %v", err)
		return
	}
	for _, id := range ids {
		u, err := h.Store.GetUser(id)
		var sec *models.UserSecurity
		if err == nil {
			sec, err = h.Store.UserSecurity(id)
		}
		if err == nil && (!covered(require, u) || h.protected(u, sec, rule)) {
			err = h.forgetAsked(id)
			h.gateCache.drop(id)
		}
		if err != nil {
			logger.Warnf("api: apply the new sign-in rules to user %s: %v", id, err)
		}
	}
}

type gateEntry struct {
	asked    time.Time
	require  string
	passkeys bool
	read     time.Time
}

// gateCache holds what the gate last read per account.
type gateCache struct {
	mu      sync.Mutex
	entries map[string]gateEntry
	// generation counts drops, so a read that started before one is not stored after it.
	generation uint64
}

func (c *gateCache) get(userID string, p signInPolicy, now time.Time) (gateEntry, uint64, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	e, ok := c.entries[userID]
	ok = ok && e.require == p.require && e.passkeys == p.passkeys && now.Sub(e.read) < gateCacheTTL
	return e, c.generation, ok
}

func (c *gateCache) put(userID string, e gateEntry, generation uint64) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if generation != c.generation {
		return
	}
	if c.entries == nil {
		c.entries = make(map[string]gateEntry)
	}
	c.entries[userID] = e
}

// drop forgets one account, or all of them for an empty id.
func (c *gateCache) drop(userID string) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.generation++
	if userID == "" {
		clear(c.entries)
		return
	}
	delete(c.entries, userID)
}

// resetProtection removes two-step sign-in and passkeys from target, for an admin. It reports whether there was
// anything to remove.
func (h *Handler) resetProtection(target *models.User) (had bool, err error) {
	require := h.signIn().require
	now := h.now().UTC()
	err = h.Store.UpdateUserSecurity(target.ID, func(sec *models.UserSecurity) error {
		had = sec.TwoStep() || len(sec.Passkeys) > 0
		sec.ResetProtection()
		if covered(require, target) {
			sec.AskedAt = &now
		}
		return nil
	})
	h.protectionChanged(target.ID)
	return had, err
}
