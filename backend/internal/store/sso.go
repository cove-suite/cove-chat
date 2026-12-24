package store

import (
	"errors"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"

	"cove/backend/internal/db"
	"cove/backend/internal/models"
)

// SSOProviders lists the sign-in providers.
func (s *Store) SSOProviders() ([]models.SSOProvider, error) { return s.db.SSOProviders() }

// UpdateSSOProviders changes the providers in one transaction.
func (s *Store) UpdateSSOProviders(fn func([]models.SSOProvider) ([]models.SSOProvider, error)) error {
	return s.db.UpdateSSOProviders(fn)
}

// SSOUser returns the account a provider account is linked to, or db.ErrNotFound.
func (s *Store) SSOUser(key string) (string, error) { return s.db.SSOUser(key) }

// LinkSSO links a provider account to userID (see db.LinkSSO).
func (s *Store) LinkSSO(userID, providerID, key string, at time.Time) (string, error) {
	return s.db.LinkSSO(userID, providerID, key, at)
}

// UpdateSignIn changes an account's ways to sign in in one transaction with the facts that protect the last one.
func (s *Store) UpdateSignIn(userID string, fn func(*models.UserSecurity, db.SignInFacts) error) error {
	return s.db.UpdateSignIn(userID, fn)
}

// SwitchPasswordsOff records that password sign-in is off (see db.SwitchPasswordsOff).
func (s *Store) SwitchPasswordsOff(adminID string, check func(*models.UserSecurity, []models.SSOProvider, func(string) (bool, error)) error) error {
	return s.db.SwitchPasswordsOff(adminID, check)
}

// SwitchPasswordsOn forgets that password sign-in was off.
func (s *Store) SwitchPasswordsOn() error { return s.db.SwitchPasswordsOn() }

// MarkSSOTested records that a provider configuration completed a test sign-in.
func (s *Store) MarkSSOTested(fingerprint string) error { return s.db.MarkSSOTested(fingerprint) }

// SSOTested reports whether a provider configuration completed a test sign-in.
func (s *Store) SSOTested(fingerprint string) (bool, error) { return s.db.SSOTested(fingerprint) }

// PutSSOTest stores a configuration under test.
func (s *Store) PutSSOTest(id string, t db.SSOTest) error { return s.db.PutSSOTest(id, t) }

// GetSSOTest returns a configuration under test.
func (s *Store) GetSSOTest(id string) (*db.SSOTest, error) { return s.db.GetSSOTest(id) }

// ConfirmSession records that a session just proved who it is.
func (s *Store) ConfirmSession(sessionID string, c db.Confirmation) error {
	return s.db.ConfirmSession(sessionID, c)
}

// SessionConfirmation returns a session's proof, or db.ErrNotFound.
func (s *Store) SessionConfirmation(sessionID string) (*db.Confirmation, error) {
	return s.db.SessionConfirmation(sessionID)
}

// SSOLinkedUsers lists the accounts linked to each provider.
func (s *Store) SSOLinkedUsers() (map[string][]string, error) { return s.db.SSOLinkedUsers() }

// UnlinkProvider removes every account's link to a provider that was removed.
func (s *Store) UnlinkProvider(providerID string) error {
	linked, err := s.db.SSOLinkedUsers()
	if err != nil {
		return err
	}
	for _, id := range linked[providerID] {
		err := s.db.UpdateSignIn(id, func(sec *models.UserSecurity, _ db.SignInFacts) error {
			sec.SSO = slices.DeleteFunc(sec.SSO, func(l models.SSOLink) bool { return l.ProviderID == providerID })
			return nil
		})
		if err != nil {
			return err
		}
	}
	return nil
}

// ssoNameTries bounds the search for a free username.
const ssoNameTries = 100

// CreateSSOUser makes an account without a password, named base or base with a number. It never becomes the owner.
func (s *Store) CreateSSOUser(base, domain string, prepare func(*models.User)) (*models.User, error) {
	users, err := s.db.ListUsers()
	if err != nil {
		return nil, err
	}
	taken := map[string]bool{}
	for _, u := range users {
		if u.Status != "deleted" && !u.IsRemote() {
			taken[strings.ToLower(u.Username)] = true
		}
	}
	for i := 1; i <= ssoNameTries; i++ {
		name := numbered(base, i)
		if i == ssoNameTries {
			name = numbered(base, 1000+int(uuid.New().ID()%1_000_000))
		}
		if taken[strings.ToLower(name)] || IsReservedUsername(name) || !ValidUsername(name) {
			continue
		}
		// Two first sign-ins at the same moment, on any node, must not take the same name.
		first, err := s.db.ClaimOnce("name:"+strings.ToLower(name), time.Now().Add(time.Minute))
		if err != nil {
			return nil, err
		}
		if !first {
			continue
		}
		u := &models.User{ID: uuid.NewString(), Username: name, Domain: domain, Status: "offline", CreatedAt: time.Now().UTC()}
		if prepare != nil {
			prepare(u)
		}
		if err := s.db.SetUser(u); err != nil {
			return nil, err
		}
		return u, nil
	}
	return nil, errors.New("store: no free username")
}

// numbered is name for 1, and name with the number after it otherwise, within the length limit.
func numbered(name string, n int) string {
	if n <= 1 {
		return name
	}
	suffix := strconv.Itoa(n)
	r := []rune(name)
	if len(r)+len(suffix) > MaxUsernameRunes {
		r = r[:MaxUsernameRunes-len(suffix)]
	}
	return strings.TrimRight(string(r), " ") + suffix
}
