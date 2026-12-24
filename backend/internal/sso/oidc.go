package sso

import (
	"context"
	"crypto/subtle"
	"errors"
	"net/http"
	"net/url"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/coreos/go-oidc/v3/oidc"
	"golang.org/x/oauth2"
)

// MaxSubject is the longest `sub` the standard allows.
const MaxSubject = 255

// The steps of a sign-in that can fail, for the log and the test page. Provider text is never part of them.
var (
	ErrDiscovery = errors.New("sso: could not read the provider's configuration")
	ErrExchange  = errors.New("sso: the provider did not accept the code")
	ErrIDToken   = errors.New("sso: the ID token was refused")
)

// Config is one provider as this server uses it.
type Config struct {
	Issuer       string
	ClientID     string
	ClientSecret string
	RedirectURL  string
	Dev          bool
	AllowPrivate bool
}

// Provider is a provider whose configuration has been read.
type Provider struct {
	oauth  oauth2.Config
	oidc   *oidc.Provider
	client *http.Client
	cfg    Config
}

// Identity is what the verified ID token says about the person.
type Identity struct {
	Subject           string
	PreferredUsername string
	Email             string
	// AuthTime is when the person last signed in at the provider; zero when it does not say.
	AuthTime time.Time
}

// Discover reads the provider's configuration from its issuer address.
func Discover(ctx context.Context, n *Net, cfg Config) (*Provider, error) {
	local, err := CheckIssuer(cfg.Issuer, cfg.Dev)
	if err != nil {
		return nil, errors.Join(ErrDiscovery, err)
	}
	policy := Policy{AllowPrivate: cfg.AllowPrivate, DevLocalhost: local}
	client := n.Client(policy)
	found, err := oidc.NewProvider(oidc.ClientContext(ctx, client), cfg.Issuer)
	if err != nil {
		// Without the body of the provider's answer, which the library puts in its error.
		if errors.Is(err, ErrBlockedAddress) {
			return nil, errors.Join(ErrDiscovery, ErrBlockedAddress)
		}
		return nil, ErrDiscovery
	}
	var meta struct {
		Auth    string   `json:"authorization_endpoint"`
		Token   string   `json:"token_endpoint"`
		Keys    string   `json:"jwks_uri"`
		Methods []string `json:"token_endpoint_auth_methods_supported"`
	}
	if err := found.Claims(&meta); err != nil {
		return nil, ErrDiscovery
	}
	for _, endpoint := range []string{meta.Auth, meta.Token, meta.Keys} {
		u, err := url.Parse(endpoint)
		if err != nil || u.Host == "" || u.User != nil || !policy.secure(u.Scheme, u.Hostname()) {
			return nil, errors.Join(ErrDiscovery, errors.New("sso: an endpoint address is not allowed"))
		}
	}
	endpoint := found.Endpoint()
	// Chosen up front: trying both ways would spend the one-use code on the first.
	endpoint.AuthStyle = oauth2.AuthStyleInHeader
	if len(meta.Methods) > 0 && !slices.Contains(meta.Methods, "client_secret_basic") && slices.Contains(meta.Methods, "client_secret_post") {
		endpoint.AuthStyle = oauth2.AuthStyleInParams
	}
	return &Provider{
		oauth: oauth2.Config{
			ClientID: cfg.ClientID, ClientSecret: cfg.ClientSecret, RedirectURL: cfg.RedirectURL, Endpoint: endpoint,
			Scopes: []string{oidc.ScopeOpenID, "profile", "email"},
		},
		oidc: found, client: client, cfg: cfg,
	}, nil
}

// AuthURL is where the browser goes to sign in: code flow with PKCE, state and nonce. With maxAge the provider must
// ask again when the person signed in there longer ago.
func (p *Provider) AuthURL(state, nonce, verifier string, maxAge time.Duration) string {
	opts := []oauth2.AuthCodeOption{oidc.Nonce(nonce), oauth2.S256ChallengeOption(verifier)}
	if maxAge > 0 {
		opts = append(opts, oauth2.SetAuthURLParam("max_age", strconv.Itoa(int(maxAge/time.Second))))
	}
	return p.oauth.AuthCodeURL(state, opts...)
}

// Exchange trades the code for an ID token and checks it: issuer, audience, expiry and signature by the library,
// the nonce here.
func (p *Provider) Exchange(ctx context.Context, code, nonce, verifier string) (Identity, error) {
	ctx = oidc.ClientContext(ctx, p.client)
	token, err := p.oauth.Exchange(ctx, code, oauth2.VerifierOption(verifier))
	if err != nil {
		// The error carries the provider's answer, which could repeat the secret: only the status is kept.
		var refused *oauth2.RetrieveError
		if errors.As(err, &refused) && refused.Response != nil {
			return Identity{}, errors.Join(ErrExchange, errors.New("sso: token endpoint answered "+refused.Response.Status))
		}
		return Identity{}, ErrExchange
	}
	raw, _ := token.Extra("id_token").(string)
	if raw == "" {
		return Identity{}, errors.Join(ErrIDToken, errors.New("sso: there is no ID token"))
	}
	id, err := p.oidc.VerifierContext(ctx, &oidc.Config{ClientID: p.cfg.ClientID}).Verify(ctx, raw)
	if err != nil {
		return Identity{}, ErrIDToken
	}
	if nonce == "" || subtle.ConstantTimeCompare([]byte(id.Nonce), []byte(nonce)) != 1 {
		return Identity{}, errors.Join(ErrIDToken, errors.New("sso: wrong nonce"))
	}
	if strings.TrimSpace(id.Subject) == "" || len(id.Subject) > MaxSubject {
		return Identity{}, errors.Join(ErrIDToken, errors.New("sso: unusable subject"))
	}
	var claims struct {
		PreferredUsername any `json:"preferred_username"`
		Email             any `json:"email"`
		AuthTime          any `json:"auth_time"`
	}
	if err := id.Claims(&claims); err != nil {
		return Identity{}, ErrIDToken
	}
	preferred, _ := claims.PreferredUsername.(string)
	email, _ := claims.Email.(string)
	identity := Identity{Subject: id.Subject, PreferredUsername: preferred, Email: email}
	if at, ok := claims.AuthTime.(float64); ok && at > 0 {
		identity.AuthTime = time.Unix(int64(at), 0)
	}
	return identity, nil
}
