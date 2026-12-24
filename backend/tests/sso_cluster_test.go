package tests

import (
	"net/http"
	"testing"

	"cove/backend/internal/api"
)

// A sign-in may start on one node and come back to another, and works once across them.
func TestCluster_SSOStateIsSharedAndUsedOnce(t *testing.T) {
	c := newTestCluster(t, "webrtc")
	idp := newFakeIdP(t)
	for _, n := range []*testNode{c.a, c.b} {
		n.handler.FrontendOrigin, n.handler.SSONet = testOrigin, idp.net()
		n.handler.IsDev = false
	}
	boss, err := c.store.CreateUser("boss", testPassword, "localhost")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := c.store.ClaimOwner(boss); err != nil {
		t.Fatal(err)
	}
	owner := &adminEnv{srv: c.a.srv}
	token := owner.login(t, "boss")
	res := owner.do(t, "POST", "/api/admin/sso", token, providerBody(nil))
	if res.StatusCode != http.StatusCreated {
		t.Fatalf("add = %d", res.StatusCode)
	}
	var p api.SSOProviderResponse
	readJSON(t, res, &p)

	b := &browser{base: c.a.srv.URL, cookies: map[string]string{}}
	callback := idp.authorize(t, b.start(t, startURL(p.ID, "to=web")), ana)
	cookie := b.cookies["cove_sso"]
	b.base = c.b.srv.URL
	if end := b.finish(t, callback); end != testOrigin+"/?sso=done" {
		t.Fatalf("finish on the other node = %q", end)
	}
	b.base, b.cookies["cove_sso"] = c.a.srv.URL, cookie
	wantSSOError(t, b.finish(t, callback), "sso_expired")
}
