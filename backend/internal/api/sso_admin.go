package api

import (
	"errors"
	"net/http"
	"slices"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/google/uuid"

	"cove/backend/internal/crypto"
	"cove/backend/internal/db"
	"cove/backend/internal/models"
	"cove/backend/internal/sso"
)

const (
	maxSSOName     = 40
	maxSSOClientID = 255
	maxSSOSecret   = 1024
)

// SSOProviderResponse is a provider as admins see it. The client secret is never returned.
type SSOProviderResponse struct {
	ID             string    `json:"id"`
	Name           string    `json:"name" example:"Keycloak"`
	Issuer         string    `json:"issuer" example:"https://id.example.com/realms/cove"`
	ClientID       string    `json:"client_id" example:"cove"`
	HasSecret      bool      `json:"has_secret"`
	CreateAccounts bool      `json:"create_accounts"`
	Enabled        bool      `json:"enabled"`
	CreatedAt      time.Time `json:"created_at"`
	// Tested is true once a test sign-in worked with this issuer, client ID and secret.
	Tested bool `json:"tested"`
	// People is how many accounts are connected.
	People int `json:"people"`
}

// SSOAdminResponse lists the providers and the address to register with them.
type SSOAdminResponse struct {
	RedirectURI string `json:"redirect_uri" example:"https://chat.example.com/api/sso/done"`
	// Available is false while server.frontend_origin has no https address with a host name.
	Available bool `json:"available"`
	// PasswordOffError says why password sign-in cannot be switched off by you now; absent when it can.
	PasswordOffError string                `json:"password_off_error,omitempty"`
	Providers        []SSOProviderResponse `json:"providers"`
}

// SSOProviderRequest adds, changes or tests a provider. A field left out keeps its value.
type SSOProviderRequest struct {
	// ID is used by the test only: the saved provider to start from.
	ID             string  `json:"id,omitempty"`
	Name           *string `json:"name,omitempty"`
	Issuer         *string `json:"issuer,omitempty"`
	ClientID       *string `json:"client_id,omitempty"`
	ClientSecret   *string `json:"client_secret,omitempty"`
	CreateAccounts *bool   `json:"create_accounts,omitempty"`
	Enabled        *bool   `json:"enabled,omitempty"`
	// Password is your own.
	Password string `json:"password"`
}

// SSOTestResponse is the address that runs a test sign-in, once, within 10 minutes.
type SSOTestResponse struct {
	URL string `json:"url"`
}

// ssoRefusal is a refused provider request.
type ssoRefusal struct {
	status int
	key    string
}

func (e ssoRefusal) Error() string { return e.key }

func badSSO(key string) error { return ssoRefusal{http.StatusBadRequest, "admin.errors." + key} }

func clashSSO(key string) error { return ssoRefusal{http.StatusConflict, "admin.errors." + key} }

var errNoSSOProvider = ssoRefusal{http.StatusNotFound, "admin.errors.sso_not_found"}

func writeSSOError(w http.ResponseWriter, op string, err error) {
	var refused ssoRefusal
	if errors.As(err, &refused) {
		writeError(w, refused.status, refused.key)
		return
	}
	writeInternal(w, op, err, "admin.errors.internal")
}

func validSSOName(name string) bool {
	n := utf8.RuneCountInString(name)
	return n >= 1 && n <= maxSSOName && !strings.ContainsFunc(name, func(r rune) bool { return r != ' ' && !unicode.IsGraphic(r) })
}

func (h *Handler) openSecret(p *models.SSOProvider) (string, error) {
	plain, err := crypto.DecryptAES256GCM(h.secretKey(p.ID), p.Secret)
	return string(plain), err
}

func (h *Handler) sealSecret(p *models.SSOProvider, secret string) (err error) {
	p.Secret, err = crypto.EncryptAES256GCM(h.secretKey(p.ID), []byte(secret))
	p.Fingerprint = h.fingerprint(p.Issuer, p.ClientID, secret)
	return err
}

// mergeSSO applies req to p and returns the client secret in the clear. peopled says people are connected to p.
func (h *Handler) mergeSSO(p *models.SSOProvider, req SSOProviderRequest, peopled bool) (string, error) {
	secret := ""
	if len(p.Secret) > 0 {
		var err error
		if secret, err = h.openSecret(p); err != nil {
			return "", err
		}
	}
	if req.Name != nil {
		p.Name = strings.TrimSpace(*req.Name)
	}
	if req.ClientID != nil {
		p.ClientID = strings.TrimSpace(*req.ClientID)
	}
	if req.Issuer != nil && strings.TrimSpace(*req.Issuer) != p.Issuer {
		// Another issuer can name any `sub` it likes, so it must not inherit anyone's connection, and it must not be
		// handed the old secret.
		if peopled {
			return "", clashSSO("sso_issuer_in_use")
		}
		p.Issuer = strings.TrimSpace(*req.Issuer)
		secret = ""
	}
	if req.ClientSecret != nil && *req.ClientSecret != "" {
		secret = *req.ClientSecret
	}
	if req.CreateAccounts != nil {
		p.CreateAccounts = *req.CreateAccounts
	}
	if req.Enabled != nil {
		p.Enabled = *req.Enabled
	}
	if !validSSOName(p.Name) {
		return "", badSSO("sso_name")
	}
	if _, err := sso.CheckIssuer(p.Issuer, h.IsDev); err != nil {
		return "", badSSO("sso_issuer")
	}
	if p.ClientID == "" || len(p.ClientID) > maxSSOClientID {
		return "", badSSO("sso_client_id")
	}
	if secret == "" || len(secret) > maxSSOSecret {
		return "", badSSO("sso_secret_required")
	}
	return secret, nil
}

// confirmedSSOAdmin reads the body and checks the admin's own password.
func (h *Handler) confirmedSSOAdmin(w http.ResponseWriter, r *http.Request, body *SSOProviderRequest) (*models.User, bool) {
	actor := adminActor(r)
	if !decodeJSONLimit(w, r, body, 1<<14, "admin.errors.invalid_json") || !h.confirmPassword(w, actor, body.Password) {
		return nil, false
	}
	return actor, true
}

func (h *Handler) providerResponse(p models.SSOProvider, people int) (SSOProviderResponse, error) {
	tested, err := h.Store.SSOTested(p.Fingerprint)
	return SSOProviderResponse{
		ID: p.ID, Name: p.Name, Issuer: p.Issuer, ClientID: p.ClientID, HasSecret: len(p.Secret) > 0,
		CreateAccounts: p.CreateAccounts, Enabled: p.Enabled, CreatedAt: p.CreatedAt, Tested: tested, People: people,
	}, err
}

// providersChanged makes everything that depends on the providers look again, on every node.
func (h *Handler) providersChanged() { h.protectionChanged("") }

// AdminListSSO godoc
//
//	@Summary     List sign-in providers
//	@Description **Access:** Server Admin or Owner.
//	@Tags        admin
//	@Produce     json
//	@Security    BearerAuth
//	@Success     200 {object} SSOAdminResponse
//	@Failure     403 {object} ErrorResponse
//	@Router      /api/admin/sso [get]
func (h *Handler) AdminListSSO(w http.ResponseWriter, r *http.Request) {
	list, err := h.Store.SSOProviders()
	var linked map[string][]string
	var sec *models.UserSecurity
	if err == nil {
		linked, err = h.Store.SSOLinkedUsers()
	}
	if err == nil {
		sec, err = h.Store.UserSecurity(adminActor(r).ID)
	}
	if err != nil {
		writeInternal(w, "list providers", err, "admin.errors.internal")
		return
	}
	res := SSOAdminResponse{RedirectURI: h.ssoRedirectURI(), Providers: []SSOProviderResponse{}}
	_, res.Available = h.ssoOrigin()
	for _, p := range list {
		v, err := h.providerResponse(p, len(linked[p.ID]))
		if err != nil {
			writeInternal(w, "list providers", err, "admin.errors.internal")
			return
		}
		res.Providers = append(res.Providers, v)
	}
	switch err := h.passwordOffCheck(sec, list, h.Store.SSOTested); {
	case errors.Is(err, errOffNeedsProvider), errors.Is(err, errOffNeedsAdmin):
		res.PasswordOffError = err.Error()
	case err != nil:
		writeInternal(w, "list providers", err, "admin.errors.internal")
		return
	}
	writeJSON(w, http.StatusOK, res)
}

// AdminAddSSO godoc
//
//	@Summary     Add a sign-in provider
//	@Description OpenID Connect, at most 5. Needs your password. Audited.
//	@Description **Access:** Server Admin or Owner.
//	@Tags        admin
//	@Accept      json
//	@Produce     json
//	@Security    BearerAuth
//	@Param       body body SSOProviderRequest true "Provider and your password"
//	@Success     201 {object} SSOProviderResponse
//	@Failure     400 {object} ErrorResponse "admin.errors.sso_name, sso_issuer, sso_client_id or sso_secret_required"
//	@Failure     403 {object} ErrorResponse
//	@Failure     409 {object} ErrorResponse "admin.errors.sso_limit or sso_unavailable"
//	@Router      /api/admin/sso [post]
func (h *Handler) AdminAddSSO(w http.ResponseWriter, r *http.Request) {
	var body SSOProviderRequest
	actor, ok := h.confirmedSSOAdmin(w, r, &body)
	if !ok {
		return
	}
	if _, ok := h.ssoOrigin(); !ok {
		writeError(w, http.StatusConflict, "admin.errors.sso_unavailable")
		return
	}
	p := models.SSOProvider{ID: uuid.NewString(), Enabled: true, CreatedAt: h.now().UTC()}
	secret, err := h.mergeSSO(&p, body, false)
	if err == nil {
		err = h.sealSecret(&p, secret)
	}
	if err == nil {
		err = h.Store.UpdateSSOProviders(func(list []models.SSOProvider) ([]models.SSOProvider, error) {
			if len(list) >= models.MaxSSOProviders {
				return nil, clashSSO("sso_limit")
			}
			return append(list, p), nil
		})
	}
	var res SSOProviderResponse
	if err == nil {
		h.providersChanged()
		h.audit(actor, "sso.create", p.Name+" "+p.Issuer)
		res, err = h.providerResponse(p, 0)
	}
	if err != nil {
		writeSSOError(w, "add provider", err)
		return
	}
	writeJSON(w, http.StatusCreated, res)
}

// AdminUpdateSSO godoc
//
//	@Summary     Change a sign-in provider
//	@Description Only the fields sent are changed; without client_secret the old one stays. The issuer cannot change
//	@Description while people are connected, and a new issuer needs the secret again. Needs your password. Audited.
//	@Description **Access:** Server Admin or Owner.
//	@Tags        admin
//	@Accept      json
//	@Produce     json
//	@Security    BearerAuth
//	@Param       id   path string true "Provider ID"
//	@Param       body body SSOProviderRequest true "Changes and your password"
//	@Success     200 {object} SSOProviderResponse
//	@Failure     400 {object} ErrorResponse
//	@Failure     403 {object} ErrorResponse
//	@Failure     404 {object} ErrorResponse "admin.errors.sso_not_found"
//	@Failure     409 {object} ErrorResponse "admin.errors.sso_issuer_in_use"
//	@Router      /api/admin/sso/{id} [patch]
func (h *Handler) AdminUpdateSSO(w http.ResponseWriter, r *http.Request) {
	var body SSOProviderRequest
	actor, ok := h.confirmedSSOAdmin(w, r, &body)
	if !ok {
		return
	}
	id := r.PathValue("id")
	linked, err := h.Store.SSOLinkedUsers()
	var saved models.SSOProvider
	if err == nil {
		err = h.Store.UpdateSSOProviders(func(list []models.SSOProvider) ([]models.SSOProvider, error) {
			i := slices.IndexFunc(list, func(p models.SSOProvider) bool { return p.ID == id })
			if i < 0 {
				return nil, errNoSSOProvider
			}
			secret, err := h.mergeSSO(&list[i], body, len(linked[id]) > 0)
			if err != nil {
				return nil, err
			}
			if err := h.sealSecret(&list[i], secret); err != nil {
				return nil, err
			}
			saved = list[i]
			return list, nil
		})
	}
	var res SSOProviderResponse
	if err == nil {
		h.providersChanged()
		h.audit(actor, "sso.update", saved.Name+" "+saved.Issuer)
		res, err = h.providerResponse(saved, len(linked[id]))
	}
	if err != nil {
		writeSSOError(w, "change provider", err)
		return
	}
	writeJSON(w, http.StatusOK, res)
}

// AdminRemoveSSO godoc
//
//	@Summary     Remove a sign-in provider
//	@Description Accounts stay; their connections to it go. Needs your password. Audited.
//	@Description **Access:** Server Admin or Owner.
//	@Tags        admin
//	@Accept      json
//	@Security    BearerAuth
//	@Param       id   path string true "Provider ID"
//	@Param       body body PasswordConfirmRequest true "Your password"
//	@Success     204
//	@Failure     403 {object} ErrorResponse
//	@Failure     404 {object} ErrorResponse "admin.errors.sso_not_found"
//	@Router      /api/admin/sso/{id}/remove [post]
func (h *Handler) AdminRemoveSSO(w http.ResponseWriter, r *http.Request) {
	var body SSOProviderRequest
	actor, ok := h.confirmedSSOAdmin(w, r, &body)
	if !ok {
		return
	}
	id := r.PathValue("id")
	var removed models.SSOProvider
	err := h.Store.UpdateSSOProviders(func(list []models.SSOProvider) ([]models.SSOProvider, error) {
		i := slices.IndexFunc(list, func(p models.SSOProvider) bool { return p.ID == id })
		if i < 0 {
			return nil, errNoSSOProvider
		}
		removed = list[i]
		return slices.Delete(list, i, i+1), nil
	})
	if err != nil {
		writeSSOError(w, "remove provider", err)
		return
	}
	// Once the provider is gone no new connection to it can be made, so this gets them all.
	err = h.Store.UnlinkProvider(id)
	h.providersChanged()
	h.audit(actor, "sso.remove", removed.Name+" "+removed.Issuer)
	if err != nil {
		writeInternal(w, "remove provider: connections", err, "admin.errors.internal")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// AdminTestSSO godoc
//
//	@Summary     Test a sign-in provider
//	@Description Takes the provider fields, or `id` with any changes. Open `url` in a new tab: one real sign-in that
//	@Description ends on a page saying what worked. No account, link or session is made. Needs your password.
//	@Description **Access:** Server Admin or Owner.
//	@Tags        admin
//	@Accept      json
//	@Produce     json
//	@Security    BearerAuth
//	@Param       body body SSOProviderRequest true "Provider and your password"
//	@Success     200 {object} SSOTestResponse
//	@Failure     400 {object} ErrorResponse
//	@Failure     403 {object} ErrorResponse
//	@Failure     404 {object} ErrorResponse "admin.errors.sso_not_found"
//	@Failure     409 {object} ErrorResponse "admin.errors.sso_unavailable"
//	@Router      /api/admin/sso/test [post]
func (h *Handler) AdminTestSSO(w http.ResponseWriter, r *http.Request) {
	var body SSOProviderRequest
	actor, ok := h.confirmedSSOAdmin(w, r, &body)
	if !ok {
		return
	}
	origin, ok := h.ssoOrigin()
	if !ok {
		writeError(w, http.StatusConflict, "admin.errors.sso_unavailable")
		return
	}
	address, issuer, err := h.newSSOTest(actor, origin, body)
	if err != nil {
		writeSSOError(w, "test provider", err)
		return
	}
	h.audit(actor, "sso.test", issuer)
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, SSOTestResponse{URL: address})
}

// newSSOTest stores the configuration to try and returns the address that starts it, and its issuer.
func (h *Handler) newSSOTest(actor *models.User, origin string, body SSOProviderRequest) (string, string, error) {
	p := models.SSOProvider{Name: "test"}
	if body.ID != "" {
		list, err := h.Store.SSOProviders()
		if err != nil {
			return "", "", err
		}
		i := slices.IndexFunc(list, func(p models.SSOProvider) bool { return p.ID == body.ID })
		if i < 0 {
			return "", "", errNoSSOProvider
		}
		p = list[i]
	}
	// The stored secret is sealed for the stored id, so it is opened before the test gets an id of its own.
	secret, err := h.mergeSSO(&p, body, false)
	if err != nil {
		return "", "", err
	}
	p.ID, p.Enabled = uuid.NewString(), true
	if err := h.sealSecret(&p, secret); err != nil {
		return "", "", err
	}
	h.sweepOneUse()
	if err := h.Store.PutSSOTest(p.ID, db.SSOTest{Provider: p, Expires: h.now().Add(sso.StateTTL).UTC()}); err != nil {
		return "", "", err
	}
	ticketID, err := sso.Random()
	if err != nil {
		return "", "", err
	}
	ticket, err := sso.Seal(h.KEK, sso.State{ID: ticketID, For: sso.ForTicket, Provider: p.ID, UserID: actor.ID}, h.now())
	if err != nil {
		return "", "", err
	}
	return origin + "/api/sso/" + p.ID + "/start?to=test&ticket=" + ticket, p.Issuer, nil
}
