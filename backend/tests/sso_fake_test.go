package tests

import (
	"context"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"crypto/x509"
	"encoding/base64"
	"encoding/json"
	"net"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"net/url"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/go-jose/go-jose/v4"

	"cove/backend/internal/sso"
)

const (
	idpIssuer = "https://idp.example.com"
	idpClient = "cove"
	idpSecret = "s3cret-value-that-must-never-show"
)

// fakeIdP is a small OpenID provider. It is reached only through the Net hooks, which keep the address check.
type fakeIdP struct {
	srv        *httptest.Server
	key, other *rsa.PrivateKey

	mu    sync.Mutex
	codes map[string]idpGrant
	// ips is what the name resolves to, one entry per lookup; the last one repeats.
	ips     [][]netip.Addr
	lookups int
	dials   atomic.Int64

	// What goes wrong.
	claims    map[string]any
	signOther bool
	unsigned  bool
	token     func(w http.ResponseWriter, r *http.Request) bool
	discovery map[string]string
	// during runs while the token request is being answered.
	during func()
}

type idpGrant struct {
	sub, preferred, email, nonce, challenge, redirect string
}

type idpUser struct{ sub, preferred, email string }

func newFakeIdP(t *testing.T) *fakeIdP {
	t.Helper()
	p := &fakeIdP{codes: map[string]idpGrant{}, ips: [][]netip.Addr{{netip.MustParseAddr("93.184.216.34")}}}
	var err error
	if p.key, err = rsa.GenerateKey(rand.Reader, 2048); err != nil {
		t.Fatal(err)
	}
	if p.other, err = rsa.GenerateKey(rand.Reader, 2048); err != nil {
		t.Fatal(err)
	}
	p.srv = httptest.NewTLSServer(p)
	t.Cleanup(p.srv.Close)
	return p
}

func (p *fakeIdP) net() *sso.Net {
	pool := x509.NewCertPool()
	pool.AddCert(p.srv.Certificate())
	return &sso.Net{
		RootCAs: pool,
		Lookup: func(context.Context, string) ([]netip.Addr, error) {
			p.mu.Lock()
			defer p.mu.Unlock()
			i := min(p.lookups, len(p.ips)-1)
			p.lookups++
			return p.ips[i], nil
		},
		Dial: func(ctx context.Context, network, _ string) (net.Conn, error) {
			p.dials.Add(1)
			return (&net.Dialer{}).DialContext(ctx, network, p.srv.Listener.Addr().String())
		},
	}
}

func (p *fakeIdP) resolve(addresses ...string) {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.ips, p.lookups = nil, 0
	for _, a := range addresses {
		p.ips = append(p.ips, []netip.Addr{netip.MustParseAddr(a)})
	}
}

// authorize is the person signing in: it takes the address Cove sent the browser to and returns the callback.
func (p *fakeIdP) authorize(t *testing.T, address string, u idpUser) string {
	t.Helper()
	parsed, err := url.Parse(address)
	if err != nil || !strings.HasPrefix(address, idpIssuer+"/authorize?") {
		t.Fatalf("not the provider's address: %q", address)
	}
	q := parsed.Query()
	if q.Get("response_type") != "code" || q.Get("code_challenge_method") != "S256" || q.Get("state") == "" ||
		q.Get("nonce") == "" || q.Get("code_challenge") == "" || q.Get("scope") != "openid profile email" ||
		q.Get("client_id") != idpClient || q.Get("redirect_uri") != testOrigin+"/api/sso/done" {
		t.Fatalf("authorize request = %v", q)
	}
	code := rand.Text()
	p.mu.Lock()
	p.codes[code] = idpGrant{u.sub, u.preferred, u.email, q.Get("nonce"), q.Get("code_challenge"), q.Get("redirect_uri")}
	p.mu.Unlock()
	return q.Get("redirect_uri") + "?" + url.Values{"code": {code}, "state": {q.Get("state")}}.Encode()
}

func (p *fakeIdP) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	switch r.URL.Path {
	case "/.well-known/openid-configuration":
		doc := map[string]any{
			"issuer": idpIssuer, "authorization_endpoint": idpIssuer + "/authorize",
			"token_endpoint": idpIssuer + "/token", "jwks_uri": idpIssuer + "/keys",
			"id_token_signing_alg_values_supported": []string{"RS256"},
		}
		p.mu.Lock()
		for k, v := range p.discovery {
			doc[k] = v
		}
		p.mu.Unlock()
		_ = json.NewEncoder(w).Encode(doc)
	case "/keys":
		_ = json.NewEncoder(w).Encode(jose.JSONWebKeySet{Keys: []jose.JSONWebKey{
			{Key: &p.key.PublicKey, KeyID: "k1", Algorithm: "RS256", Use: "sig"},
		}})
	case "/token":
		p.serveToken(w, r)
	default:
		w.WriteHeader(http.StatusNotFound)
	}
}

func (p *fakeIdP) serveToken(w http.ResponseWriter, r *http.Request) {
	p.mu.Lock()
	token, during := p.token, p.during
	p.mu.Unlock()
	if token != nil && token(w, r) {
		return
	}
	id, secret, _ := r.BasicAuth()
	code := r.FormValue("code")
	p.mu.Lock()
	g, ok := p.codes[code]
	delete(p.codes, code)
	claims := p.claims
	p.mu.Unlock()
	sum := sha256.Sum256([]byte(r.FormValue("code_verifier")))
	if !ok || id != idpClient || secret != idpSecret || r.FormValue("redirect_uri") != g.redirect ||
		base64.RawURLEncoding.EncodeToString(sum[:]) != g.challenge {
		w.WriteHeader(http.StatusBadRequest)
		_, _ = w.Write([]byte(`{"error":"invalid_grant"}`))
		return
	}
	// The ID token's own times follow the real clock: the library checks them.
	now := time.Now()
	body := map[string]any{
		"iss": idpIssuer, "aud": idpClient, "sub": g.sub, "nonce": g.nonce,
		"iat": now.Unix(), "exp": now.Add(time.Hour).Unix(),
	}
	if g.preferred != "" {
		body["preferred_username"] = g.preferred
	}
	if g.email != "" {
		body["email"] = g.email
	}
	for k, v := range claims {
		body[k] = v
	}
	payload, _ := json.Marshal(body)
	var idToken string
	if p.unsigned {
		idToken = base64.RawURLEncoding.EncodeToString([]byte(`{"alg":"none"}`)) + "." +
			base64.RawURLEncoding.EncodeToString(payload) + "."
	} else {
		key := p.key
		if p.signOther {
			key = p.other
		}
		signer, err := jose.NewSigner(jose.SigningKey{Algorithm: jose.RS256, Key: jose.JSONWebKey{Key: key, KeyID: "k1"}}, nil)
		if err != nil {
			panic(err)
		}
		signed, err := signer.Sign(payload)
		if err != nil {
			panic(err)
		}
		idToken, _ = signed.CompactSerialize()
	}
	if during != nil {
		during()
	}
	_ = json.NewEncoder(w).Encode(map[string]any{"access_token": "at", "token_type": "Bearer", "id_token": idToken})
}
