package tests

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"slices"
	"strings"
	"testing"
	"time"

	"cove/backend/internal/api"
	"cove/backend/internal/auth"
	"cove/backend/internal/bots"
	"cove/backend/internal/config"
	"cove/backend/internal/crypto"
	"cove/backend/internal/db"
	"cove/backend/internal/db/dbtest"
	"cove/backend/internal/models"
	"cove/backend/internal/push"
	"cove/backend/internal/storage"
	"cove/backend/internal/store"
	"cove/backend/internal/ws"

	"github.com/coder/websocket"
)

// safetyRig is a full server (router, hub, push dispatcher with a recording sender) with live safety settings.
type safetyRig struct {
	srv      *httptest.Server
	store    *store.Store
	database *db.DB
	hub      *ws.Hub
	settings *api.Settings
	sender   *pushRecordingSender
	disp     *push.Dispatcher
	kek      []byte
}

func newSafetyRig(t *testing.T) *safetyRig {
	t.Helper()
	dir := t.TempDir()
	kek := crypto.DeriveKEK("safety-test-kek")
	database := dbtest.Open(t, dir, kek)
	dataStore := store.New(database)
	sessions := auth.NewSessionStore(24 * time.Hour)
	hub := ws.NewHub(dataStore, sessions, kek, true, "http://localhost:5173")
	sender := &pushRecordingSender{}
	disp := push.New(push.Options{
		Storage: dataStore, Sender: sender, Online: hub.IsUserOnline, Alive: sessions.Alive,
		Window: time.Minute,
	})
	hub.SetPushSink(disp)
	settings := api.NewSettings(api.SettingsInit{})
	handler := &api.Handler{
		Store: dataStore, Sessions: sessions, Hub: hub, KEK: kek,
		Storage: &storage.FileSystemStorage{BaseDir: dir + "/uploads"}, TokenTTL: 24 * time.Hour, MaxFileSizeMB: 10, IsDev: true,
		Settings: settings,
		Push:     &api.PushService{VAPIDPublicKey: "test-vapid-public-key"},
	}
	mux := http.NewServeMux()
	mux.Handle("/ws", hub)
	mux.Handle("/", api.NewRouter(handler, 10000, 10000))
	srv := httptest.NewServer(mux)
	t.Cleanup(func() {
		dropWSConns(t)
		srv.Close()
		disp.Close()
		hub.Close()
		_ = database.Close()
		_ = os.RemoveAll(dir)
	})
	r := &safetyRig{srv: srv, store: dataStore, database: database, hub: hub, settings: settings, sender: sender, disp: disp, kek: kek}
	// The first account is the server owner and cannot delete itself; tests use the accounts after it.
	registerAndLogin(t, srv, "sf_founder", "Password123!")
	return r
}

type sfUser struct {
	tok string
	id  string
}

func (r *safetyRig) user(t *testing.T, name string) sfUser {
	t.Helper()
	tok := registerAndLogin(t, r.srv, name, "Password123!")
	return sfUser{tok: tok, id: getUser(t, r.srv, tok).ID}
}

func (r *safetyRig) do(t *testing.T, method, path, tok string, body any) (int, []byte) {
	t.Helper()
	var req *http.Request
	if body == nil {
		req = newJSONReq(t, method, r.srv.URL+path, tok, nil)
	} else {
		req = newJSONReq(t, method, r.srv.URL+path, tok, jsonBody(t, body))
	}
	resp := mustDo(t, req)
	defer resp.Body.Close()
	var buf strings.Builder
	b := make([]byte, 4096)
	for {
		n, err := resp.Body.Read(b)
		buf.Write(b[:n])
		if err != nil {
			break
		}
	}
	return resp.StatusCode, []byte(buf.String())
}

func (r *safetyRig) want(t *testing.T, method, path, tok string, body any, status int) []byte {
	t.Helper()
	got, raw := r.do(t, method, path, tok, body)
	if got != status {
		t.Fatalf("%s %s = %d, want %d: %s", method, path, got, status, raw)
	}
	return raw
}

func (r *safetyRig) wantCode(t *testing.T, method, path, tok string, body any, status int, code string) {
	t.Helper()
	raw := r.want(t, method, path, tok, body, status)
	var e struct {
		Code string `json:"code"`
	}
	_ = json.Unmarshal(raw, &e)
	if e.Code != code {
		t.Fatalf("%s %s: code = %q, want %q (%s)", method, path, e.Code, code, raw)
	}
}

type sfItems struct {
	Items []struct {
		UserID string `json:"user_id"`
		Status string `json:"status"`
	} `json:"items"`
}

func (r *safetyRig) contacts(t *testing.T, tok string) sfItems {
	t.Helper()
	var out sfItems
	if err := json.Unmarshal(r.want(t, "GET", "/api/safety/contacts", tok, nil, 200), &out); err != nil {
		t.Fatal(err)
	}
	return out
}

func (r *safetyRig) requests(t *testing.T, tok string) sfItems {
	t.Helper()
	var out sfItems
	if err := json.Unmarshal(r.want(t, "GET", "/api/safety/requests", tok, nil, 200), &out); err != nil {
		t.Fatal(err)
	}
	return out
}

// emergency makes contact an accepted emergency contact of owner.
func (r *safetyRig) emergency(t *testing.T, owner, contact sfUser) {
	t.Helper()
	if code, raw := r.do(t, "PUT", "/api/safety/contacts/"+contact.id, owner.tok, nil); code != 200 && code != 201 {
		t.Fatalf("ask = %d: %s", code, raw)
	}
	r.want(t, "POST", "/api/safety/requests/"+owner.id+"/accept", contact.tok, nil, 200)
}

type sfSOS struct {
	State    *models.SOSState `json:"sos_state"`
	Messages []struct {
		ChannelID string `json:"channel_id"`
		MessageID string `json:"message_id"`
	} `json:"messages"`
	Accepted *bool `json:"accepted"`
}

func (r *safetyRig) startSOS(t *testing.T, u sfUser, note string, status int) sfSOS {
	t.Helper()
	var body any
	if note != "" {
		body = map[string]string{"note": note}
	}
	var out sfSOS
	if err := json.Unmarshal(r.want(t, "POST", "/api/safety/sos", u.tok, body, status), &out); err != nil {
		t.Fatal(err)
	}
	return out
}

func (r *safetyRig) sosCall(t *testing.T, u sfUser, id, action string, body any, status int) sfSOS {
	t.Helper()
	var out sfSOS
	if err := json.Unmarshal(r.want(t, "POST", "/api/safety/sos/"+id+"/"+action, u.tok, body, status), &out); err != nil {
		t.Fatal(err)
	}
	return out
}

// history returns the messages of a channel as the API lists them.
func (r *safetyRig) history(t *testing.T, tok, chID string) []models.Message {
	t.Helper()
	var page struct {
		Items []models.Message `json:"items"`
	}
	if err := json.Unmarshal(r.want(t, "GET", "/api/channels/"+chID+"/messages?limit=100", tok, nil, 200), &page); err != nil {
		t.Fatal(err)
	}
	return page.Items
}

// alerts returns the SOS alerts (not contact requests) among the messages of a channel.
func (r *safetyRig) alerts(t *testing.T, tok, chID string) []models.Message {
	t.Helper()
	var out []models.Message
	for _, m := range r.history(t, tok, chID) {
		if m.Type == models.MessageTypeSOS && m.SOSState != nil && m.SOSState.Kind == "" {
			out = append(out, m)
		}
	}
	return out
}

func (r *safetyRig) dm(t *testing.T, a, b sfUser) string {
	t.Helper()
	ch, err := r.store.FindDM(a.id, b.id)
	if err != nil {
		t.Fatalf("no DM between %s and %s: %v", a.id, b.id, err)
	}
	return ch.ID
}

func (r *safetyRig) body(t *testing.T, m models.Message) store.SOSBody {
	t.Helper()
	plain, ok := bots.Open(r.store, r.kek, &m)
	if !ok {
		t.Fatal("cannot open the sos body")
	}
	var b store.SOSBody
	if err := json.Unmarshal([]byte(plain), &b); err != nil {
		t.Fatalf("body %q: %v", plain, err)
	}
	return b
}

func sfCtx(t *testing.T) context.Context {
	ctx, cancel := context.WithTimeout(context.Background(), 40*time.Second)
	t.Cleanup(cancel)
	return ctx
}

// noFrame fails the test when a frame of the type arrives on the socket (checked after a ping round trip).
func noFrame(t *testing.T, ctx context.Context, c *websocket.Conn, typ string) {
	t.Helper()
	if hasType(wsSync(t, ctx, c), typ) {
		t.Fatalf("unexpected %q event", typ)
	}
}

func TestSafety_EmergencyContactLifecycle(t *testing.T) {
	t.Parallel()
	r := newSafetyRig(t)
	ctx := sfCtx(t)
	alice, bob := r.user(t, "sf_alice"), r.user(t, "sf_bob")
	ca, cb := wsDial(t, ctx, r.srv, alice.tok), wsDial(t, ctx, r.srv, bob.tok)
	wsSync(t, ctx, ca)
	wsSync(t, ctx, cb)

	// Alice asks Bob: waiting on both lists, an event to both, and a request line in their DM.
	r.want(t, "PUT", "/api/safety/contacts/"+bob.id, alice.tok, nil, 201)
	for name, c := range map[string]*websocket.Conn{"alice": ca, "bob": cb} {
		ev := wsWait(t, ctx, c, "safety_contact")
		if ev["owner_id"] != alice.id || ev["contact_id"] != bob.id || ev["status"] != "waiting" {
			t.Fatalf("%s event = %v", name, ev)
		}
	}
	if got := r.contacts(t, alice.tok); len(got.Items) != 1 || got.Items[0].UserID != bob.id || got.Items[0].Status != "waiting" {
		t.Fatalf("alice contacts = %+v", got)
	}
	if got := r.requests(t, bob.tok); len(got.Items) != 1 || got.Items[0].UserID != alice.id || got.Items[0].Status != "waiting" {
		t.Fatalf("bob requests = %+v", got)
	}
	dm := r.dm(t, alice, bob)
	var line *models.Message
	for _, m := range r.history(t, bob.tok, dm) {
		if m.Type == models.MessageTypeSOS {
			m := m
			line = &m
		}
	}
	if line == nil || line.SenderID != alice.id || line.SOSState == nil || line.SOSState.Kind != "contact_request" || line.SOSState.Status != "waiting" || line.SOSState.UserID != alice.id {
		t.Fatalf("request line = %+v", line)
	}
	if b := r.body(t, *line); b.V != 1 || b.Kind != "contact_request" {
		t.Fatalf("request body = %+v", b)
	}
	// Asking again changes nothing.
	r.want(t, "PUT", "/api/safety/contacts/"+bob.id, alice.tok, nil, 200)
	if got := r.history(t, bob.tok, dm); len(got) != 1 {
		t.Fatalf("a second request added %d messages", len(got))
	}

	// Bob accepts: both lists, an event, the line turns accepted. Accepting twice is fine and silent.
	r.want(t, "POST", "/api/safety/requests/"+alice.id+"/accept", bob.tok, nil, 200)
	if ev := wsWait(t, ctx, ca, "safety_contact"); ev["status"] != "accepted" {
		t.Fatalf("accept event = %v", ev)
	}
	upd := wsWait(t, ctx, cb, "sos_update")
	if st, _ := upd["sos_state"].(map[string]any); upd["message_id"] != line.ID || st["kind"] != "contact_request" || st["status"] != "accepted" {
		t.Fatalf("request line update = %v", upd)
	}
	r.want(t, "POST", "/api/safety/requests/"+alice.id+"/accept", bob.tok, nil, 200)
	if got := r.contacts(t, alice.tok); got.Items[0].Status != "accepted" {
		t.Fatalf("after accept: %+v", got)
	}
	if got := r.requests(t, bob.tok); got.Items[0].Status != "accepted" {
		t.Fatalf("after accept: %+v", got)
	}

	// Alice removes Bob: gone from both lists and the line closes.
	r.want(t, "DELETE", "/api/safety/contacts/"+bob.id, alice.tok, nil, 204)
	r.want(t, "DELETE", "/api/safety/contacts/"+bob.id, alice.tok, nil, 204) // idempotent
	if len(r.contacts(t, alice.tok).Items) != 0 || len(r.requests(t, bob.tok).Items) != 0 {
		t.Fatal("the link survived a removal")
	}
	for _, m := range r.history(t, bob.tok, dm) {
		if m.ID == line.ID && m.SOSState.Status != "closed" {
			t.Fatalf("removed request line = %+v", m.SOSState)
		}
	}
	if r.store.IsEmergencyContact(alice.id, bob.id) {
		t.Fatal("still an emergency contact after removal")
	}

	// Asking again makes a new request: Bob declines it, and it is gone.
	r.want(t, "PUT", "/api/safety/contacts/"+bob.id, alice.tok, nil, 201)
	r.want(t, "POST", "/api/safety/requests/"+alice.id+"/decline", bob.tok, nil, 204)
	r.want(t, "POST", "/api/safety/requests/"+alice.id+"/decline", bob.tok, nil, 204)
	if len(r.contacts(t, alice.tok).Items) != 0 {
		t.Fatal("a declined request stayed")
	}
	r.want(t, "POST", "/api/safety/requests/"+alice.id+"/accept", bob.tok, nil, 404)

	// Bob can also stop being a contact later.
	r.emergency(t, alice, bob)
	r.want(t, "DELETE", "/api/safety/requests/"+alice.id, bob.tok, nil, 204)
	r.want(t, "DELETE", "/api/safety/requests/"+alice.id, bob.tok, nil, 204)
	if len(r.contacts(t, alice.tok).Items) != 0 {
		t.Fatal("a stopped contact stayed")
	}
}

func TestSafety_ContactRulesLimitBlockAndDeletion(t *testing.T) {
	t.Parallel()
	r := newSafetyRig(t)
	alice := r.user(t, "sr_alice")
	var people []sfUser
	for _, n := range []string{"sr_p1", "sr_p2", "sr_p3", "sr_p4", "sr_p5", "sr_p6"} {
		people = append(people, r.user(t, n))
	}

	// Not yourself, not the system account, not someone who does not exist.
	r.wantCode(t, "PUT", "/api/safety/contacts/"+alice.id, alice.tok, nil, 400, "validation_failed")
	r.wantCode(t, "PUT", "/api/safety/contacts/"+models.SystemUserID, alice.tok, nil, 400, "validation_failed")
	r.wantCode(t, "PUT", "/api/safety/contacts/nobody-here", alice.tok, nil, 400, "validation_failed")
	r.want(t, "PUT", "/api/safety/contacts/"+people[0].id, "", nil, 401)

	// Five at most.
	for _, p := range people[:5] {
		r.want(t, "PUT", "/api/safety/contacts/"+p.id, alice.tok, nil, 201)
	}
	r.wantCode(t, "PUT", "/api/safety/contacts/"+people[5].id, alice.tok, nil, 409, "sos_contact_limit")
	r.want(t, "PUT", "/api/safety/contacts/"+people[0].id, alice.tok, nil, 200) // already asked: not the 6th
	// Removing one frees a place.
	r.want(t, "DELETE", "/api/safety/contacts/"+people[4].id, alice.tok, nil, 204)
	r.want(t, "PUT", "/api/safety/contacts/"+people[5].id, alice.tok, nil, 201)

	// Someone who blocked you cannot be asked, and blocking removes the links in both directions.
	r.emergency(t, alice, people[1])
	r.emergency(t, people[1], alice)
	r.want(t, "PUT", "/api/users/"+alice.id+"/relationship", people[1].tok, map[string]any{"action": "block"}, 200)
	if got := r.contacts(t, alice.tok); len(got.Items) != 4 {
		t.Fatalf("alice contacts after the block = %+v", got)
	}
	if len(r.contacts(t, people[1].tok).Items) != 0 || len(r.requests(t, people[1].tok).Items) != 0 || len(r.requests(t, alice.tok).Items) != 0 {
		t.Fatal("links survived a block")
	}
	r.wantCode(t, "PUT", "/api/safety/contacts/"+people[1].id, alice.tok, nil, 403, "forbidden")
	// The blocker cannot ask the blocked person either.
	r.wantCode(t, "PUT", "/api/safety/contacts/"+alice.id, people[1].tok, nil, 403, "forbidden")

	// Deleting an account ends its SOS and removes every link it is part of.
	r.emergency(t, people[2], alice)
	r.emergency(t, alice, people[2])
	sos := r.startSOS(t, people[2], "", 201)
	r.want(t, "DELETE", "/api/users/me", people[2].tok, api.DeleteAccountRequest{Password: "Password123!"}, 200)
	if r.store.IsEmergencyContact(alice.id, people[2].id) || r.store.IsEmergencyContact(people[2].id, alice.id) {
		t.Fatal("links of a deleted account survived")
	}
	for _, it := range r.contacts(t, alice.tok).Items {
		if it.UserID == people[2].id {
			t.Fatalf("alice still lists the deleted account: %+v", it)
		}
	}
	if v, err := r.store.GetSOS(sos.State.ID); err != nil || v.State.Status != models.SOSCancelled {
		t.Fatalf("SOS of a deleted account = %+v %v", v.State, err)
	}
}

func TestSafety_SettingsRoundTrip(t *testing.T) {
	t.Parallel()
	r := newSafetyRig(t)
	alice, bob := r.user(t, "ss_alice"), r.user(t, "ss_bob")
	var s struct {
		EmergencyNumber string `json:"emergency_number"`
		SharePhone      bool   `json:"share_phone"`
	}
	if err := json.Unmarshal(r.want(t, "GET", "/api/safety/settings", alice.tok, nil, 200), &s); err != nil || s.EmergencyNumber != "" || s.SharePhone {
		t.Fatalf("default settings = %+v %v", s, err)
	}
	r.want(t, "PUT", "/api/safety/settings", alice.tok, map[string]any{"emergency_number": " 112 ", "share_phone": true}, 200)
	if err := json.Unmarshal(r.want(t, "GET", "/api/safety/settings", alice.tok, nil, 200), &s); err != nil || s.EmergencyNumber != "112" || !s.SharePhone {
		t.Fatalf("settings = %+v %v", s, err)
	}
	// Private to their owner.
	if err := json.Unmarshal(r.want(t, "GET", "/api/safety/settings", bob.tok, nil, 200), &s); err != nil || s.EmergencyNumber != "" || s.SharePhone {
		t.Fatalf("bob sees %+v", s)
	}
	r.want(t, "PUT", "/api/safety/settings", alice.tok, map[string]any{"emergency_number": strings.Repeat("9", 16)}, 200)
	r.want(t, "PUT", "/api/safety/settings", alice.tok, map[string]any{"emergency_number": strings.Repeat("ş", 16)}, 200)
	r.wantCode(t, "PUT", "/api/safety/settings", alice.tok, map[string]any{"emergency_number": strings.Repeat("9", 17)}, 400, "sos_invalid")
	r.wantCode(t, "PUT", "/api/safety/settings", alice.tok, map[string]any{"emergency_number": "11\n2"}, 400, "sos_invalid")
}

func TestSafety_SOSGoesToAcceptedContactsOnly(t *testing.T) {
	t.Parallel()
	r := newSafetyRig(t)
	ctx := sfCtx(t)
	alice, bob, carol, dave := r.user(t, "so_alice"), r.user(t, "so_bob"), r.user(t, "so_carol"), r.user(t, "so_dave")
	r.emergency(t, alice, bob)
	r.want(t, "PUT", "/api/safety/contacts/"+carol.id, alice.tok, nil, 201) // still waiting
	ca, cb, cc, cd := wsDial(t, ctx, r.srv, alice.tok), wsDial(t, ctx, r.srv, bob.tok), wsDial(t, ctx, r.srv, carol.tok), wsDial(t, ctx, r.srv, dave.tok)
	for _, c := range []*websocket.Conn{ca, cb, cc, cd} {
		wsSync(t, ctx, c)
	}

	// A note over 200 characters is refused; exactly 200 is fine.
	r.wantCode(t, "POST", "/api/safety/sos", alice.tok, map[string]string{"note": strings.Repeat("a", 201)}, 400, "sos_invalid")
	r.wantCode(t, "POST", "/api/safety/sos", alice.tok, map[string]string{"note": strings.Repeat("ş", 201)}, 400, "sos_invalid")
	if _, ok := r.store.ActiveSOS(alice.id); ok == nil {
		t.Fatal("a refused start created an SOS")
	}

	sos := r.startSOS(t, alice, "I am at the north gate", 201)
	if sos.State == nil || sos.State.ID == "" || sos.State.Status != "active" || sos.State.UserID != alice.id || len(sos.State.OnMyWay) != 0 {
		t.Fatalf("state = %+v", sos.State)
	}
	if exp := sos.State.ExpiresAt.Sub(sos.State.StartedAt); exp != time.Hour {
		t.Fatalf("lasts %v, want 1h", exp)
	}
	bobDM := r.dm(t, alice, bob)
	if len(sos.Messages) != 1 || sos.Messages[0].ChannelID != bobDM {
		t.Fatalf("messages = %+v, want exactly the DM with bob (%s)", sos.Messages, bobDM)
	}

	// Bob gets the message with its state; the others get nothing, and Carol's DM holds no alert.
	msg := wsWait(t, ctx, cb, "message")
	st, _ := msg["sos_state"].(map[string]any)
	if msg["type"] != "sos" || msg["sender_id"] != alice.id || msg["id"] != sos.Messages[0].MessageID || st["id"] != sos.State.ID || st["status"] != "active" {
		t.Fatalf("bob's message = %v", msg)
	}
	noFrame(t, ctx, cc, "message")
	noFrame(t, ctx, cd, "message")
	if got := r.alerts(t, carol.tok, r.dm(t, alice, carol)); len(got) != 0 {
		t.Fatalf("a waiting contact got %d alerts", len(got))
	}
	if _, err := r.store.FindDM(alice.id, dave.id); err == nil {
		t.Fatal("an SOS opened a chat with someone who is not a contact")
	}

	// The body is encrypted with the channel key: version, note and start time; no phone unless shared.
	got := r.alerts(t, bob.tok, bobDM)
	if len(got) != 1 {
		t.Fatalf("bob's alerts = %d", len(got))
	}
	if b := r.body(t, got[0]); b.V != 1 || b.Note != "I am at the north gate" || b.Kind != "" || b.Phone != "" || !b.StartedAt.Equal(sos.State.StartedAt) {
		t.Fatalf("body = %+v", b)
	}
	if got[0].SOSState == nil || got[0].SOSState.ID != sos.State.ID {
		t.Fatalf("listed state = %+v", got[0].SOSState)
	}

	// One at a time: a second start returns the running one and sends nothing new.
	again := r.startSOS(t, alice, "another note", 200)
	if again.State.ID != sos.State.ID || len(again.Messages) != 1 || again.Messages[0].MessageID != sos.Messages[0].MessageID {
		t.Fatalf("second start = %+v", again)
	}
	if len(r.alerts(t, bob.tok, bobDM)) != 1 {
		t.Fatal("a second start sent another alert")
	}
	var active sfSOS
	if err := json.Unmarshal(r.want(t, "GET", "/api/safety/sos/active", alice.tok, nil, 200), &active); err != nil || active.State == nil || active.State.ID != sos.State.ID {
		t.Fatalf("active = %+v %v", active, err)
	}
	if err := json.Unmarshal(r.want(t, "GET", "/api/safety/sos/active", bob.tok, nil, 200), &active); err != nil || active.State != nil {
		t.Fatalf("bob has no SOS, got %+v", active)
	}
	// An empty body and a 200 character note both work (after the first ends).
	r.sosCall(t, alice, sos.State.ID, "safe", nil, 200)
	long := r.startSOS(t, alice, strings.Repeat("ş", 200), 201)
	if long.State.ID == sos.State.ID {
		t.Fatal("a new SOS after safe reused the id")
	}
}

func TestSafety_PositionRateExtendSafeCancel(t *testing.T) {
	t.Parallel()
	r := newSafetyRig(t)
	ctx := sfCtx(t)
	alice, bob := r.user(t, "sp_alice"), r.user(t, "sp_bob")
	r.emergency(t, alice, bob)
	cb := wsDial(t, ctx, r.srv, bob.tok)
	ca := wsDial(t, ctx, r.srv, alice.tok)
	wsSync(t, ctx, cb)
	wsSync(t, ctx, ca)
	sos := r.startSOS(t, alice, "", 201)
	id := sos.State.ID
	wsWait(t, ctx, cb, "message")
	pos := func(lat, lng float64) map[string]any { return map[string]any{"lat": lat, "lng": lng, "acc": 12.5} }

	// Bad positions and strangers are refused.
	r.wantCode(t, "POST", "/api/safety/sos/"+id+"/position", alice.tok, pos(91, 0), 400, "sos_invalid")
	r.wantCode(t, "POST", "/api/safety/sos/"+id+"/position", alice.tok, pos(0, 181), 400, "sos_invalid")
	r.want(t, "POST", "/api/safety/sos/"+id+"/position", bob.tok, pos(1, 1), 403)
	r.want(t, "POST", "/api/safety/sos/nope/position", alice.tok, pos(1, 1), 404)
	r.want(t, "POST", "/api/safety/sos/"+id+"/position", "", pos(1, 1), 401)

	// The first position is accepted at once; the next ones within 5 seconds are dropped, without an event.
	first := r.sosCall(t, alice, id, "position", pos(41.0082, 28.9784), 200)
	if first.Accepted == nil || !*first.Accepted || first.State.Lat == nil || *first.State.Lat != 41.0082 || *first.State.Lng != 28.9784 || first.State.Acc != 12.5 || first.State.UpdatedAt == nil {
		t.Fatalf("first position = %+v", first)
	}
	upd := wsWaitSOS(t, ctx, cb)
	st, _ := upd["sos_state"].(map[string]any)
	if upd["channel_id"] != sos.Messages[0].ChannelID || upd["message_id"] != sos.Messages[0].MessageID || st["lat"] != 41.0082 || st["status"] != "active" {
		t.Fatalf("position update = %v", upd)
	}
	second := r.sosCall(t, alice, id, "position", pos(42, 29), 200)
	if second.Accepted == nil || *second.Accepted || *second.State.Lat != 41.0082 {
		t.Fatalf("a position within 5 s = %+v", second)
	}
	noFrame(t, ctx, cb, "sos_update")
	time.Sleep(5100 * time.Millisecond)
	third := r.sosCall(t, alice, id, "position", pos(43, 30), 200)
	if third.Accepted == nil || !*third.Accepted || *third.State.Lat != 43 {
		t.Fatalf("a position after 5 s = %+v", third)
	}
	wsWaitSOS(t, ctx, cb)

	// Extend: +1 hour each time, 8 hours in all, then refused.
	started, expires := sos.State.StartedAt, *sos.State.ExpiresAt
	for i := 1; i <= 7; i++ {
		ext := r.sosCall(t, alice, id, "extend", nil, 200)
		expires = expires.Add(time.Hour)
		if !ext.State.ExpiresAt.Equal(expires) {
			t.Fatalf("extension %d: expires %v, want %v", i, ext.State.ExpiresAt, expires)
		}
	}
	if !expires.Equal(started.Add(8 * time.Hour)) {
		t.Fatalf("after 7 extensions the SOS runs until %v, started %v", expires, started)
	}
	r.wantCode(t, "POST", "/api/safety/sos/"+id+"/extend", alice.tok, nil, 409, "sos_max_duration")
	r.want(t, "POST", "/api/safety/sos/"+id+"/extend", bob.tok, nil, 403)
	if upd := wsWaitSOS(t, ctx, cb); upd["sos_state"] == nil {
		t.Fatalf("extension update = %v", upd)
	}

	// I'm safe: the card turns safe for the receiver, new positions and extensions are refused, repeating is fine.
	r.want(t, "POST", "/api/safety/sos/"+id+"/safe", bob.tok, nil, 403)
	safe := r.sosCall(t, alice, id, "safe", nil, 200)
	if safe.State.Status != "safe" || safe.State.EndedAt == nil {
		t.Fatalf("safe = %+v", safe.State)
	}
	var seen map[string]any
	for {
		seen = wsWaitSOS(t, ctx, cb)
		if s, _ := seen["sos_state"].(map[string]any); s["status"] == "safe" {
			break
		}
	}
	r.wantCode(t, "POST", "/api/safety/sos/"+id+"/position", alice.tok, pos(1, 1), 409, "sos_ended")
	r.wantCode(t, "POST", "/api/safety/sos/"+id+"/extend", alice.tok, nil, 409, "sos_ended")
	if again := r.sosCall(t, alice, id, "safe", nil, 200); again.State.Status != "safe" {
		t.Fatalf("second safe = %+v", again.State)
	}
	if h := r.alerts(t, bob.tok, sos.Messages[0].ChannelID); len(h) != 1 || h[0].SOSState.Status != "safe" {
		t.Fatalf("listing after safe = %+v", h)
	}

	// Sent by mistake: a fresh SOS ends as cancelled, and one that ended as safe stays safe.
	next := r.startSOS(t, alice, "", 201)
	if next.State.ID == id {
		t.Fatal("new SOS reused the id")
	}
	c := r.sosCall(t, alice, next.State.ID, "cancel", nil, 200)
	if c.State.Status != "cancelled" {
		t.Fatalf("cancel = %+v", c.State)
	}
	if again := r.sosCall(t, alice, next.State.ID, "safe", nil, 200); again.State.Status != "cancelled" {
		t.Fatalf("safe after cancel = %+v", again.State)
	}
	if v, err := r.store.ActiveSOS(alice.id); err == nil {
		t.Fatalf("still active: %+v", v.State)
	}
}

func TestSafety_ExpirySweepAndListing(t *testing.T) {
	t.Parallel()
	r := newSafetyRig(t)
	ctx := sfCtx(t)
	alice, bob := r.user(t, "sx_alice"), r.user(t, "sx_bob")
	r.emergency(t, alice, bob)
	cb := wsDial(t, ctx, r.srv, bob.tok)
	wsSync(t, ctx, cb)

	// An SOS that started two hours ago has run out: it reads as ended at once and the sweep tells the chat.
	dm := r.dm(t, alice, bob)
	view, created, err := r.database.StartSOS(alice.id, "old-sos", time.Now().Add(-2*time.Hour))
	if err != nil || !created {
		t.Fatalf("start old SOS: %v %v", created, err)
	}
	msg := &models.Message{ID: store.NewMessageID(), ChannelID: dm, SenderID: alice.id, Type: models.MessageTypeSOS, Compression: "none", Nonce: []byte("123456789012"), Ciphertext: []byte("x"), SentAt: time.Now().UTC()}
	if err := r.store.SaveMessage(msg); err != nil {
		t.Fatal(err)
	}
	if err := r.database.AddSOSPost(view.State.ID, dm, msg.ID); err != nil {
		t.Fatal(err)
	}
	if got := r.alerts(t, bob.tok, dm); len(got) != 1 || got[0].SOSState.Status != "ended" || got[0].SOSState.EndedAt == nil {
		t.Fatalf("an expired SOS lists as %+v", got)
	}
	if _, err := r.store.ActiveSOS(alice.id); err == nil {
		t.Fatal("an expired SOS counts as active")
	}
	r.hub.SweepSOS()
	upd := wsWaitSOS(t, ctx, cb)
	if st, _ := upd["sos_state"].(map[string]any); upd["message_id"] != msg.ID || st["status"] != "ended" {
		t.Fatalf("sweep event = %v", upd)
	}
	// Swept once: a second sweep tells nobody, and the person can start again.
	r.hub.SweepSOS()
	noFrame(t, ctx, cb, "sos_update")
	r.startSOS(t, alice, "", 201)

	// A running SOS is left alone by the sweep.
	r.hub.SweepSOS()
	noFrame(t, ctx, cb, "sos_update")
}

func TestSafety_OnMyWayAndHelpChannel(t *testing.T) {
	t.Parallel()
	r := newSafetyRig(t)
	ctx := sfCtx(t)
	alice, bob, carol, helper, stranger := r.user(t, "sw_alice"), r.user(t, "sw_bob"), r.user(t, "sw_carol"), r.user(t, "sw_helper"), r.user(t, "sw_stranger")
	r.emergency(t, alice, bob)
	r.emergency(t, alice, carol)
	// The help channel belongs to a safety team; Alice is not a member of it.
	befriend(t, r.store, helper.id, carol.id)
	help := createGroupChannel(t, r.srv, helper.tok, "safety team", carol.id)
	cfg := r.settings.Safety()
	cfg.HelpChannelID = help
	r.settings.SetSafety(cfg)

	cb, ch := wsDial(t, ctx, r.srv, bob.tok), wsDial(t, ctx, r.srv, helper.tok)
	wsSync(t, ctx, cb)
	wsSync(t, ctx, ch)
	sos := r.startSOS(t, alice, "help", 201)
	if len(sos.Messages) != 3 {
		t.Fatalf("messages = %+v, want 2 DMs and the help channel", sos.Messages)
	}
	inHelp := ""
	for _, m := range sos.Messages {
		if m.ChannelID == help {
			inHelp = m.MessageID
		}
	}
	if inHelp == "" {
		t.Fatalf("not posted in the help channel: %+v", sos.Messages)
	}
	if m := wsWait(t, ctx, ch, "message"); m["type"] != "sos" || m["channel_id"] != help || m["sender_id"] != alice.id {
		t.Fatalf("help channel message = %v", m)
	}
	wsWait(t, ctx, cb, "message")
	if got := r.alerts(t, helper.tok, help); len(got) != 1 || got[0].SOSState.ID != sos.State.ID {
		t.Fatalf("help channel history = %+v", got)
	}

	// Receivers say they are coming: contacts and help channel members, once each; the list is in every update.
	r.want(t, "POST", "/api/safety/sos/"+sos.State.ID+"/on-my-way", stranger.tok, nil, 404)
	r.want(t, "POST", "/api/safety/sos/"+sos.State.ID+"/on-my-way", alice.tok, nil, 403)
	r.want(t, "POST", "/api/safety/sos/"+sos.State.ID+"/on-my-way", "", nil, 401)
	got := r.sosCall(t, bob, sos.State.ID, "on-my-way", nil, 200)
	if len(got.State.OnMyWay) != 1 || got.State.OnMyWay[0] != bob.id {
		t.Fatalf("on my way = %+v", got.State.OnMyWay)
	}
	if upd := wsWaitSOS(t, ctx, ch); upd["channel_id"] != help {
		t.Fatalf("help channel update = %v", upd)
	}
	got = r.sosCall(t, bob, sos.State.ID, "on-my-way", nil, 200) // idempotent
	if len(got.State.OnMyWay) != 1 {
		t.Fatalf("on my way twice = %+v", got.State.OnMyWay)
	}
	got = r.sosCall(t, helper, sos.State.ID, "on-my-way", nil, 200)
	if len(got.State.OnMyWay) != 2 {
		t.Fatalf("on my way = %+v", got.State.OnMyWay)
	}
	if h := r.alerts(t, carol.tok, r.dm(t, alice, carol)); len(h) != 1 || len(h[0].SOSState.OnMyWay) != 2 {
		t.Fatalf("carol sees %+v", h)
	}
	r.sosCall(t, alice, sos.State.ID, "safe", nil, 200)
	r.wantCode(t, "POST", "/api/safety/sos/"+sos.State.ID+"/on-my-way", carol.tok, nil, 409, "sos_ended")

	// A help channel of another server is skipped, an unknown one is ignored.
	fed, err := r.store.GetChannel(help)
	if err != nil {
		t.Fatal(err)
	}
	fed.FedDomain = "other.example.org"
	if err := r.store.UpdateChannel(fed); err != nil {
		t.Fatal(err)
	}
	if sos := r.startSOS(t, alice, "", 201); len(sos.Messages) != 2 {
		t.Fatalf("a shared channel got the SOS: %+v", sos.Messages)
	} else {
		r.sosCall(t, alice, sos.State.ID, "cancel", nil, 200)
	}
	cfg.HelpChannelID = "no-such-channel"
	r.settings.SetSafety(cfg)
	if sos := r.startSOS(t, alice, "", 201); len(sos.Messages) != 2 {
		t.Fatalf("unknown help channel: %+v", sos.Messages)
	}
}

func TestSafety_NobodyToTellStillWorks(t *testing.T) {
	t.Parallel()
	r := newSafetyRig(t)
	ctx := sfCtx(t)
	alice := r.user(t, "sn_alice")
	ca := wsDial(t, ctx, r.srv, alice.tok)
	wsSync(t, ctx, ca)
	sos := r.startSOS(t, alice, "", 201)
	if len(sos.Messages) != 0 || sos.State.Status != "active" {
		t.Fatalf("start = %+v", sos)
	}
	// Her own devices still follow it.
	r.sosCall(t, alice, sos.State.ID, "position", map[string]any{"lat": 1, "lng": 2}, 200)
	for {
		upd := wsWaitSOS(t, ctx, ca)
		st, _ := upd["sos_state"].(map[string]any)
		if st["id"] != sos.State.ID {
			t.Fatalf("own update = %v", upd)
		}
		if st["lat"] == 1.0 {
			break
		}
	}
}

func TestSafety_SharedPhoneOnlyInContactChats(t *testing.T) {
	t.Parallel()
	r := newSafetyRig(t)
	alice, bob, helper := r.user(t, "sh_alice"), r.user(t, "sh_bob"), r.user(t, "sh_helper")
	r.emergency(t, alice, bob)
	help := createGroupChannel(t, r.srv, helper.tok, "safety team")
	cfg := r.settings.Safety()
	cfg.HelpChannelID = help
	r.settings.SetSafety(cfg)
	r.want(t, "PUT", "/api/me/contact-details", alice.tok, map[string]string{"phone": "+90 555 000 11 22"}, 200)

	// Not shared by default.
	first := r.startSOS(t, alice, "", 201)
	if b := r.body(t, r.alerts(t, bob.tok, r.dm(t, alice, bob))[0]); b.Phone != "" {
		t.Fatalf("phone sent without consent: %+v", b)
	}
	r.sosCall(t, alice, first.State.ID, "cancel", nil, 200)

	// Shared: the contact's chat gets it, the help channel never does.
	r.want(t, "PUT", "/api/safety/settings", alice.tok, map[string]any{"share_phone": true}, 200)
	r.startSOS(t, alice, "", 201)
	var withPhone int
	for _, m := range r.alerts(t, bob.tok, r.dm(t, alice, bob)) {
		if r.body(t, m).Phone == "+905550001122" {
			withPhone++
		}
	}
	if withPhone != 1 {
		t.Fatalf("%d alerts carry the phone in the contact's chat, want 1", withPhone)
	}
	for _, m := range r.alerts(t, helper.tok, help) {
		if r.body(t, m).Phone != "" {
			t.Fatal("the phone went to the help channel")
		}
	}
}

func TestSafety_DisabledByAdmin(t *testing.T) {
	t.Parallel()
	r := newSafetyRig(t)
	alice, bob := r.user(t, "sd_alice"), r.user(t, "sd_bob")
	caps := func() []string {
		var v struct {
			Capabilities []string `json:"capabilities"`
		}
		if err := json.Unmarshal(r.want(t, "GET", "/api/version", "", nil, 200), &v); err != nil {
			t.Fatal(err)
		}
		return v.Capabilities
	}
	has := func(list []string, s string) bool {
		for _, c := range list {
			if c == s {
				return true
			}
		}
		return false
	}
	if !has(caps(), "sos") {
		t.Fatalf("capabilities on = %v", caps())
	}
	r.emergency(t, alice, bob)
	sos := r.startSOS(t, alice, "", 201)

	cfg := r.settings.Safety()
	cfg.SOSEnabled = false
	if !r.settings.SetSafety(cfg) {
		t.Fatal("turning SOS off was not reported as a toggle")
	}
	if has(caps(), "sos") {
		t.Fatalf("capabilities off = %v", caps())
	}
	for _, c := range []struct{ method, path string }{
		{"GET", "/api/safety/settings"}, {"PUT", "/api/safety/settings"},
		{"GET", "/api/safety/contacts"}, {"PUT", "/api/safety/contacts/" + bob.id}, {"DELETE", "/api/safety/contacts/" + bob.id},
		{"GET", "/api/safety/requests"}, {"POST", "/api/safety/requests/" + alice.id + "/accept"},
		{"POST", "/api/safety/requests/" + alice.id + "/decline"}, {"DELETE", "/api/safety/requests/" + alice.id},
		{"POST", "/api/safety/sos"}, {"GET", "/api/safety/sos/active"},
		{"POST", "/api/safety/sos/" + sos.State.ID + "/position"}, {"POST", "/api/safety/sos/" + sos.State.ID + "/extend"},
		{"POST", "/api/safety/sos/" + sos.State.ID + "/safe"}, {"POST", "/api/safety/sos/" + sos.State.ID + "/cancel"},
		{"POST", "/api/safety/sos/" + sos.State.ID + "/on-my-way"},
	} {
		var body any
		if c.method == "PUT" || strings.HasSuffix(c.path, "/position") {
			body = map[string]any{"lat": 1, "lng": 1}
		}
		r.wantCode(t, c.method, c.path, alice.tok, body, 404, "sos_disabled")
	}
	// Nothing was deleted: back on, the contact is still there.
	cfg.SOSEnabled = true
	r.settings.SetSafety(cfg)
	if !has(caps(), "sos") || len(r.contacts(t, alice.tok).Items) != 1 {
		t.Fatal("turning SOS on again lost data")
	}
}

func TestSafety_MessageTypeRules(t *testing.T) {
	t.Parallel()
	r := newSafetyRig(t)
	ctx := sfCtx(t)
	alice, bob := r.user(t, "sm_alice"), r.user(t, "sm_bob")
	r.emergency(t, alice, bob)
	sos := r.startSOS(t, alice, "", 201)
	dm := sos.Messages[0].ChannelID
	ca := wsDial(t, ctx, r.srv, alice.tok)
	wsSync(t, ctx, ca)

	// Nobody can send one themselves (so none can be faked, or put in a shared channel).
	nonce, ct := sealForChannel2(t, r, dm, `{"v":1,"started_at":"2026-01-01T00:00:00Z"}`)
	wsSend(t, ctx, ca, "message", map[string]any{"channel_id": dm, "type": "sos", "ciphertext": ct, "nonce": nonce})
	if p := wsWait(t, ctx, ca, "message_error"); p["code"] != "sos_invalid" {
		t.Fatalf("client send = %v", p)
	}
	if n := len(r.alerts(t, alice.tok, dm)); n != 1 {
		t.Fatalf("%d alerts after a client send, want 1", n)
	}
	// ... also not in a channel shared with another server.
	fed, err := r.store.GetChannel(dm)
	if err != nil {
		t.Fatal(err)
	}
	fed.FedDomain = "other.example.org"
	if err := r.store.UpdateChannel(fed); err != nil {
		t.Fatal(err)
	}
	wsSend(t, ctx, ca, "message", map[string]any{"channel_id": dm, "type": "sos", "ciphertext": ct, "nonce": nonce})
	if p := wsWait(t, ctx, ca, "message_error"); p["code"] != "sos_invalid" {
		t.Fatalf("federated send = %v", p)
	}
	fed.FedDomain = ""
	_ = r.store.UpdateChannel(fed)

	// Not editable, even by its sender.
	wsSend(t, ctx, ca, "message_edit", map[string]any{"channel_id": dm, "message_id": sos.Messages[0].MessageID, "ciphertext": ct, "nonce": nonce})
	if hasType(wsSync(t, ctx, ca), "message_update") {
		t.Fatal("an sos message was edited")
	}
	if m, err := r.store.GetMessage(dm, sos.Messages[0].MessageID); err != nil || m.EditedAt != nil {
		t.Fatalf("edited: %+v %v", m, err)
	}

	// Never schedulable.
	r.wantCode(t, "POST", "/api/channels/"+dm+"/scheduled", alice.tok, map[string]any{
		"type": "sos", "ciphertext": ct, "nonce": nonce, "compression": "none", "send_at": time.Now().Add(time.Hour).UTC().Format(time.RFC3339),
	}, 400, "validation_failed")
}

func sealForChannel2(t *testing.T, r *safetyRig, chID, plain string) (nonce, ct []byte) {
	t.Helper()
	nonce, ct, err := bots.Seal(r.store, r.kek, chID, []byte(plain))
	if err != nil {
		t.Fatal(err)
	}
	return nonce, ct
}

func TestSafety_PushUrgentOnlyForAcceptedContacts(t *testing.T) {
	t.Parallel()
	r := newSafetyRig(t)
	alice, bob, carol, helper, muted := r.user(t, "sq_alice"), r.user(t, "sq_bob"), r.user(t, "sq_carol"), r.user(t, "sq_helper"), r.user(t, "sq_muted")
	r.emergency(t, alice, bob)
	r.want(t, "PUT", "/api/safety/contacts/"+carol.id, alice.tok, nil, 201) // waiting
	befriend(t, r.store, helper.id, muted.id)
	help := createGroupChannel(t, r.srv, helper.tok, "safety team", muted.id)
	cfg := r.settings.Safety()
	cfg.HelpChannelID = help
	r.settings.SetSafety(cfg)
	subscribe := func(name string, u sfUser) {
		if code, _ := pushSubscribe(t, r.srv.URL, u.tok, webPushBody(t, "https://push.example.org/"+name)); code != http.StatusOK {
			t.Fatalf("subscribe %s = %d", name, code)
		}
	}
	for n, u := range map[string]sfUser{"bob": bob, "carol": carol, "helper": helper, "muted": muted} {
		subscribe(n, u)
	}
	// Bob muted his chat with Alice for good; the help channel member "muted" muted the help channel.
	forever := time.Now().Add(100 * 365 * 24 * time.Hour)
	if _, err := r.store.UpdateChannelPrefs(bob.id, r.dm(t, alice, bob), store.ChannelPrefsPatch{SetMute: true, MutedUntil: forever}); err != nil {
		t.Fatal(err)
	}
	if _, err := r.store.UpdateChannelPrefs(muted.id, help, store.ChannelPrefsPatch{SetMute: true, MutedUntil: forever}); err != nil {
		t.Fatal(err)
	}
	r.disp.Wait()
	before := len(r.sender.snapshot()) // the request lines may have woken someone

	r.startSOS(t, alice, "secret note", 201)
	r.disp.Wait()
	calls := r.sender.snapshot()[before:]
	byEndpoint := map[string]pushCall{}
	for _, c := range calls {
		byEndpoint[c.sub.Endpoint] = c
	}
	bobCall, ok := byEndpoint["https://push.example.org/bob"]
	if !ok {
		t.Fatalf("the accepted contact got no push through a muted chat: %d calls", len(calls))
	}
	var payload map[string]any
	if err := json.Unmarshal(bobCall.payload, &payload); err != nil || payload["urgent"] != true || payload["type"] != "message" || payload["channel_id"] != r.dm(t, alice, bob) || payload["message_id"] == "" {
		t.Fatalf("urgent payload = %s %v", bobCall.payload, err)
	}
	for _, leak := range []string{"secret", "note", "sq_alice", "ciphertext", "lat", "lng"} {
		if strings.Contains(string(bobCall.payload), leak) {
			t.Errorf("urgent payload leaks %q: %s", leak, bobCall.payload)
		}
	}
	// The help channel: an unmuted member gets an ordinary push (no urgent flag), a muted one none; a waiting
	// contact nothing at all.
	helperCall, ok := byEndpoint["https://push.example.org/helper"]
	if !ok {
		t.Fatalf("the help channel member got no push")
	}
	var hp map[string]any
	_ = json.Unmarshal(helperCall.payload, &hp)
	if _, has := hp["urgent"]; has || hp["channel_id"] != help {
		t.Fatalf("help channel payload = %s", helperCall.payload)
	}
	if _, ok := byEndpoint["https://push.example.org/muted"]; ok {
		t.Error("a muted help channel rang")
	}
	if _, ok := byEndpoint["https://push.example.org/carol"]; ok {
		t.Error("a waiting contact got a push")
	}
	if len(calls) != 2 {
		t.Errorf("%d pushes, want 2: %+v", len(calls), byEndpoint)
	}
}

func TestSafety_RequestPushIsNotUrgent(t *testing.T) {
	t.Parallel()
	r := newSafetyRig(t)
	alice, bob := r.user(t, "sg_alice"), r.user(t, "sg_bob")
	if code, _ := pushSubscribe(t, r.srv.URL, bob.tok, webPushBody(t, "https://push.example.org/bob")); code != http.StatusOK {
		t.Fatal("subscribe")
	}
	r.want(t, "PUT", "/api/safety/contacts/"+bob.id, alice.tok, nil, 201)
	r.disp.Wait()
	calls := r.sender.snapshot()
	if len(calls) != 1 {
		t.Fatalf("%d pushes for a contact request, want 1", len(calls))
	}
	if strings.Contains(string(calls[0].payload), "urgent") {
		t.Fatalf("a contact request is urgent: %s", calls[0].payload)
	}
}

func TestSafety_BotsNeverSeeSOS(t *testing.T) {
	t.Parallel()
	e := newBotEnv(t)
	wsURL := e.withHub(t)
	gw := e.gatewayServer(t)
	ch := e.channel(t, "safety team")
	cfg := e.settings.Safety()
	cfg.HelpChannelID = ch
	e.settings.SetSafety(cfg)
	reader := e.createBot(t, e.admin, "sosreader", nil)
	e.install(t, ch, reader.ID, models.ScopeMessagesRead, models.ScopeMessagesSend)
	rc := mustDialGateway(t, gw, reader.Token)
	defer rc.CloseNow()

	// The member asks the admin to be their emergency contact and sends an SOS: it goes to the admin's chat and to the
	// help channel, where the bot reads everything.
	memberID, adminID := e.userID(t, "member"), e.userID(t, "admin")
	wantStatus(t, e.do(t, "PUT", "/api/safety/contacts/"+adminID, e.member, nil), http.StatusCreated)
	wantStatus(t, e.do(t, "POST", "/api/safety/requests/"+memberID+"/accept", e.admin, nil), http.StatusOK)
	resp := e.do(t, "POST", "/api/safety/sos", e.member, map[string]string{"note": "help"})
	wantStatus(t, resp, http.StatusCreated)
	var started sfSOS
	readJSON(t, resp, &started)
	if len(started.Messages) != 2 {
		t.Fatalf("messages = %+v", started.Messages)
	}
	// Telling the bots directly (as the message path does for every other message) is a no-op too.
	for _, m := range started.Messages {
		if msg, err := e.store.GetMessage(m.ChannelID, m.MessageID); err == nil {
			e.disp.EmitMessage(bots.EventMessageCreate, msg)
		}
	}

	// The next thing the bot hears is an ordinary message, not the SOS.
	user := dialUser(t, wsURL, e.member)
	userSend(t, user, "message", e.sealed(t, ch, "all quiet"))
	var ev struct {
		Type    string `json:"type"`
		Content string `json:"content"`
	}
	_ = json.Unmarshal(readEvent(t, rc, "message_create"), &ev)
	if ev.Type != "text" || ev.Content != "all quiet" {
		t.Fatalf("the bot's first message_create = %+v, want the plain text", ev)
	}

	// History for bots leaves sos messages out, and a bot has no SOS endpoints.
	resp = e.asBot(t, "GET", "/api/bots/me/channels/"+ch+"/messages?limit=50", reader.Token, nil)
	var page struct {
		Items []struct {
			Type string `json:"type"`
		} `json:"items"`
	}
	readJSON(t, resp, &page)
	for _, it := range page.Items {
		if it.Type == "sos" {
			t.Fatal("bot history lists an sos message")
		}
	}
	for _, path := range []string{"/api/safety/sos", "/api/safety/contacts", "/api/safety/settings"} {
		method := "GET"
		if path == "/api/safety/sos" {
			method = "POST"
		}
		r := e.asBot(t, method, path, reader.Token, nil)
		if r.StatusCode != http.StatusUnauthorized && r.StatusCode != http.StatusForbidden {
			t.Errorf("a bot reached %s %s: %d", method, path, r.StatusCode)
		}
		r.Body.Close()
	}
}

func TestSafety_AdminLiveEditsAndConfigFile(t *testing.T) {
	t.Parallel()
	e := newWhisperFlagEnv(t)
	e.hub.SetExtraCapabilities(func() []string {
		if e.settings.Safety().SOSEnabled {
			return []string{"sos"}
		}
		return nil
	})
	_, admin, member := e.seedRoles(t)
	hasSOS := func() bool {
		var v struct {
			Capabilities []string `json:"capabilities"`
		}
		readJSON(t, e.get(t, "/api/version", "", nil), &v)
		return slices.Contains(v.Capabilities, "sos")
	}
	if !hasSOS() {
		t.Fatal("sos capability missing on a default server")
	}
	// Both keys are in the admin settings with their defaults.
	var cfg struct {
		Settings []struct {
			Key   string `json:"key"`
			Value any    `json:"value"`
		} `json:"settings"`
	}
	readJSON(t, e.get(t, "/api/admin/config", admin, nil), &cfg)
	found := map[string]any{}
	for _, s := range cfg.Settings {
		if strings.HasPrefix(s.Key, "safety.") {
			found[s.Key] = s.Value
		}
	}
	if found["safety.sos_enabled"] != true || found["safety.help_channel_id"] != "" || len(found) != 2 {
		t.Fatalf("safety settings = %v", found)
	}

	wantStatus(t, e.patchConfig(t, member, map[string]any{"safety.sos_enabled": false}), http.StatusForbidden)
	wantStatus(t, e.patchConfig(t, admin, map[string]any{"safety.help_channel_id": strings.Repeat("x", 65)}), http.StatusBadRequest)
	wantStatus(t, e.patchConfig(t, admin, map[string]any{"safety.sos_enabled": "no"}), http.StatusBadRequest)
	wantStatus(t, e.patchConfig(t, admin, map[string]any{"safety.help_channel_id": "chan-1"}), http.StatusOK)
	if got := e.settings.Safety().HelpChannelID; got != "chan-1" {
		t.Fatalf("help channel after the edit = %q", got)
	}

	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	c := e.dial(t, ctx, member)
	readUntil(t, ctx, c, "hello")
	wantStatus(t, e.patchConfig(t, admin, map[string]any{"safety.sos_enabled": false}), http.StatusOK)
	if m := readUntil(t, ctx, c, "hello"); slices.Contains(helloCaps(t, m), "sos") {
		t.Fatal("pushed hello still lists sos")
	}
	if hasSOS() {
		t.Fatal("sos capability still advertised after the admin switched it off")
	}
	resp := e.do(t, "POST", "/api/safety/sos", member, nil)
	wantStatus(t, resp, http.StatusNotFound)
	resp.Body.Close()
	wantStatus(t, e.patchConfig(t, admin, map[string]any{"safety.sos_enabled": true}), http.StatusOK)
	if !hasSOS() {
		t.Fatal("sos capability not back after switching on")
	}
	// Written to config.toml, which loads back.
	raw, err := os.ReadFile(e.configPath)
	if err != nil || !strings.Contains(string(raw), "[safety]") || !strings.Contains(string(raw), `help_channel_id = "chan-1"`) {
		t.Fatalf("config file = %q %v", raw, err)
	}
}

func TestSafety_ConfigDefaultsAndExample(t *testing.T) {
	t.Parallel()
	if d := config.DefaultSafety(); !d.SOSEnabled || d.HelpChannelID != "" {
		t.Fatalf("defaults = %+v", d)
	}
	if err := config.ValidateSafety(config.SafetyConfig{HelpChannelID: strings.Repeat("x", 65)}); err == nil {
		t.Fatal("a 65 character help channel id was accepted")
	}
	raw, err := os.ReadFile("../config.toml.example")
	if err != nil || !strings.Contains(string(raw), "[safety]") || !strings.Contains(string(raw), "sos_enabled") || !strings.Contains(string(raw), "help_channel_id") {
		t.Fatalf("config.toml.example has no [safety] section: %v", err)
	}
}

// wsWaitSOS waits for the next sos_update about a real SOS, skipping the late updates of
// contact-request lines that setting up emergency contacts leaves behind.
func wsWaitSOS(t *testing.T, ctx context.Context, c *websocket.Conn) map[string]any {
	t.Helper()
	for {
		upd := wsWait(t, ctx, c, "sos_update")
		if st, _ := upd["sos_state"].(map[string]any); st != nil && st["kind"] == "contact_request" {
			continue
		}
		return upd
	}
}
