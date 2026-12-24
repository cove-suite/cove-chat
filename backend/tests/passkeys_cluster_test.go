package tests

import (
	"strings"
	"testing"
)

// Two nodes behind one address: a ceremony and a code started on one are used up for both, and a change to someone's
// protection reaches the other node's gate.
func TestPasskey_Cluster(t *testing.T) {
	t.Parallel()
	c := newTestCluster(t, "webrtc")
	a := &tfEnv{adminEnv: &adminEnv{srv: c.a.srv, store: c.store, handler: c.a.handler}}
	b := &tfEnv{adminEnv: &adminEnv{srv: c.b.srv, store: c.store, handler: c.b.handler}}
	for _, n := range []*testNode{c.a, c.b} {
		n.handler.FrontendOrigin = testOrigin
		n.handler.Now = a.now
	}

	a.mustRegister(t, "alice")
	token := a.login(t, "alice")
	key, _ := a.addPasskey(t, token)

	start := a.signInStart(t, "")
	assertion := key.assert(t, start.Options.PublicKey.Challenge)
	if status, raw, _ := b.signInFinish(t, start.State, assertion, ""); status != 200 {
		t.Fatalf("finish on the other node = %d %s", status, raw)
	}
	status, raw, _ := a.signInFinish(t, start.State, assertion, "")
	wantError(t, "replay on the first node", status, raw, 401, "auth.errors.passkey_failed")

	verifier := "an-app-verifier"
	code := a.appCode(t, key, verifier)
	if status, raw, _ := b.trade(t, code, verifier); status != 200 {
		t.Fatalf("code on the other node = %d %s", status, raw)
	}
	status, raw, _ = a.trade(t, code, verifier)
	wantError(t, "code again", status, raw, 401, "auth.errors.app_code_invalid")

	// Only a passkey: remove it, so the rule shuts the account out, then set up two-step on the other node.
	list := a.status(t, token).Passkeys
	if status, raw, _ := a.post(t, "/api/me/passkeys/"+list[0].ID+"/remove", token, pw(testPassword)); status != 204 {
		t.Fatalf("remove = %d %s", status, raw)
	}
	for _, n := range []*testNode{c.a, c.b} {
		n.settings.SetSignIn(true, "everyone", 0)
	}
	a.status(t, token)
	channels := func() (int, string) {
		status, _, raw, _ := a.call(t, "GET", "/api/channels", token, nil)
		return status, raw
	}
	if status, raw := channels(); status != 403 || !strings.Contains(raw, "protection_required") {
		t.Fatalf("gate = %d %s", status, raw)
	}
	b.enable(t, token)
	eventually(t, "the first node opens the gate", func() bool {
		status, _ := channels()
		return status == 200
	})
}
