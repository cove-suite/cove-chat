package tests

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/url"
	"strings"
	"testing"
	"time"

	"cove/backend/internal/apistd"
	"cove/backend/internal/bots"
	"cove/backend/internal/models"
	"cove/backend/internal/store"

	"github.com/coder/websocket"
)

// cardBody is a contact body as a client writes it (before encryption).
func cardBody(u models.User, extra map[string]any) string {
	b := map[string]any{"v": 1, "user_id": u.ID, "username": u.Username, "domain": u.ShownDomain()}
	for k, v := range extra {
		b[k] = v
	}
	raw, _ := json.Marshal(b)
	return string(raw)
}

func sendContactMsg(t *testing.T, ctx context.Context, c *websocket.Conn, st *store.Store, chID, plain, compression string) {
	t.Helper()
	nonce, ct := sealForChannel(t, st, chID, plain)
	payload := map[string]any{"channel_id": chID, "type": "contact", "ciphertext": ct, "nonce": nonce}
	if compression != "" {
		payload["compression"] = compression
	}
	wsSend(t, ctx, c, "message", payload)
}

func putContactDetails(t *testing.T, srvURL, token string, body map[string]string) *http.Response {
	t.Helper()
	req := newJSONReq(t, http.MethodPut, srvURL+"/api/me/contact-details", token, jsonBody(t, body))
	return mustDo(t, req)
}

func TestContactDetails_SaveNormalizeValidateAndClear(t *testing.T) {
	t.Parallel()
	srv := testServer(t)
	registerAndLogin(t, srv, "cd_founder", testPassword)
	tok := registerAndLogin(t, srv, "cd_alice", testPassword)
	get := func() map[string]string {
		resp := mustDo(t, newJSONReq(t, http.MethodGet, srv.URL+"/api/me/contact-details", tok, nil))
		wantStatus(t, resp, http.StatusOK)
		var out map[string]string
		readJSON(t, resp, &out)
		return out
	}
	if got := get(); got["phone"] != "" || got["email"] != "" {
		t.Fatalf("new account has details: %v", got)
	}
	if r := mustDo(t, newJSONReq(t, http.MethodGet, srv.URL+"/api/me/contact-details", "", nil)); r.StatusCode != http.StatusUnauthorized {
		t.Fatalf("unauthenticated read = %d", r.StatusCode)
	}

	resp := putContactDetails(t, srv.URL, tok, map[string]string{"phone": "+90 (555) 123-45 67", "email": "ali@example.com"})
	wantStatus(t, resp, http.StatusOK)
	if got := get(); got["phone"] != "+905551234567" || got["email"] != "ali@example.com" {
		t.Fatalf("stored = %v", got)
	}

	for name, body := range map[string]map[string]string{
		"phone too short":     {"phone": "123"},
		"phone too long":      {"phone": strings.Repeat("1", 21)},
		"phone letters":       {"phone": "555-CALL-NOW"},
		"phone plus inside":   {"phone": "555+1234567"},
		"phone too many nums": {"phone": "1234567890123456"},
		"email no at":         {"email": "ali.example.com"},
		"email no domain dot": {"email": "ali@example"},
		"email spaces":        {"email": "a li@example.com"},
		"email with name":     {"email": "Ali <ali@example.com>"},
		"email too long":      {"email": strings.Repeat("a", 250) + "@x.com"},
	} {
		r := putContactDetails(t, srv.URL, tok, body)
		if r.StatusCode != http.StatusBadRequest {
			t.Errorf("%s = %d, want 400", name, r.StatusCode)
			continue
		}
		if _, code := errEnvelope(t, r); code != apistd.CodeContactDetailsInvalid {
			t.Errorf("%s code = %q", name, code)
		}
	}
	// A refused save leaves the saved values alone.
	if got := get(); got["phone"] != "+905551234567" {
		t.Fatalf("a refused save changed the details: %v", got)
	}

	// An empty field removes it.
	wantStatus(t, putContactDetails(t, srv.URL, tok, map[string]string{"phone": "", "email": "ali@example.com"}), http.StatusOK)
	if got := get(); got["phone"] != "" || got["email"] != "ali@example.com" {
		t.Fatalf("after clearing the phone: %v", got)
	}
}

func TestContactDetails_NeverLeakThroughOtherEndpoints(t *testing.T) {
	t.Parallel()
	srv, st, cleanup := setupWhisperTestServer(t)
	defer cleanup()

	tokA := registerAndLogin(t, srv, "pv_alice", "Password123!")
	tokB := registerAndLogin(t, srv, "pv_bob", "Password123!")
	alice, bob := getUser(t, srv, tokA), getUser(t, srv, tokB)
	befriend(t, st, alice.ID, bob.ID)
	chID := createGroupChannel(t, srv, tokA, "g", bob.ID)
	const phone, email = "+905550001122", "secret.alice@example.org"
	wantStatus(t, putContactDetails(t, srv.URL, tokA, map[string]string{"phone": phone, "email": email}), http.StatusOK)

	read := func(token, path string) string {
		resp := mustDo(t, newJSONReq(t, http.MethodGet, srv.URL+path, token, nil))
		defer resp.Body.Close()
		b, _ := io.ReadAll(resp.Body)
		return string(b)
	}
	paths := []string{
		"/api/me",
		"/api/users/" + alice.ID,
		"/api/users?q=" + url.QueryEscape("pv_alice"),
		"/api/users/lookup?username=pv_alice",
		"/api/users/" + alice.ID + "/presence",
		"/api/users/" + alice.ID + "/relationship",
		"/api/channels/" + chID + "/members",
		"/api/channels",
		"/api/friends",
	}
	for _, token := range []string{tokA, tokB} {
		for _, p := range paths {
			body := read(token, p)
			if strings.Contains(body, phone) || strings.Contains(body, "5550001122") || strings.Contains(body, email) {
				t.Errorf("GET %s leaks the private contact details: %s", p, body)
			}
		}
	}
	// Bob reads his own (empty) details, never Alice's.
	resp := mustDo(t, newJSONReq(t, http.MethodGet, srv.URL+"/api/me/contact-details", tokB, nil))
	var mine map[string]string
	readJSON(t, resp, &mine)
	if mine["phone"] != "" || mine["email"] != "" {
		t.Fatalf("bob sees %v", mine)
	}
	// The user record itself holds no phone or email (the details have a key of their own).
	raw, _ := json.Marshal(getUser(t, srv, tokA))
	if strings.Contains(string(raw), "5550001122") || strings.Contains(string(raw), email) {
		t.Fatalf("user record carries the details: %s", raw)
	}
}

func TestContact_OwnCardOthersCardAndRules(t *testing.T) {
	t.Parallel()
	srv, st, cleanup := setupWhisperTestServer(t)
	defer cleanup()
	ctx, cancel := context.WithTimeout(context.Background(), 40*time.Second)
	defer cancel()

	tokA := registerAndLogin(t, srv, "ct_alice", "Password123!")
	tokB := registerAndLogin(t, srv, "ct_bob", "Password123!")
	tokC := registerAndLogin(t, srv, "ct_carol", "Password123!")
	alice, bob, carol := getUser(t, srv, tokA), getUser(t, srv, tokB), getUser(t, srv, tokC)
	befriend(t, st, alice.ID, bob.ID)
	chID := createGroupChannel(t, srv, tokA, "g", bob.ID)
	ca, cb := wsDial(t, ctx, srv, tokA), wsDial(t, ctx, srv, tokB)
	wsSync(t, ctx, ca)
	wsSync(t, ctx, cb)

	// Alice's own card without phone or email: stored with the type, marked as hers, delivered to Bob.
	sendContactMsg(t, ctx, ca, st, chID, cardBody(alice, nil), "")
	msg := wsWait(t, ctx, cb, "message")
	if msg["type"] != "contact" || msg["self"] != true {
		t.Fatalf("own card = %v", msg)
	}
	wsWait(t, ctx, ca, "message")
	ownID := msg["id"].(string)

	// The same card with a phone is refused until the phone is saved, and only the saved value goes through.
	phone, email := "+905550001122", "alice@example.org"
	sendContactMsg(t, ctx, ca, st, chID, cardBody(alice, map[string]any{"phone": phone}), "")
	if p := wsWait(t, ctx, ca, "message_error"); p["code"] != "contact_invalid" {
		t.Fatalf("a phone that is not saved: %v", p)
	}
	wantStatus(t, putContactDetails(t, srv.URL, tokA, map[string]string{"phone": "+90 555 000 11 22", "email": email}), http.StatusOK)
	for name, extra := range map[string]map[string]any{
		"phone and email": {"phone": phone, "email": email},
		"phone only":      {"phone": phone},
		"email only":      {"email": email},
	} {
		sendContactMsg(t, ctx, ca, st, chID, cardBody(alice, extra), "")
		if p := wsWait(t, ctx, ca, "message"); p["type"] != "contact" || p["self"] != true {
			t.Errorf("own card with %s: %v", name, p)
		}
	}
	// A different number than the saved one is refused, even in another notation.
	for name, extra := range map[string]map[string]any{
		"other phone":      {"phone": "+905559999999"},
		"unnormalised":     {"phone": "+90 555 000 11 22"},
		"other email":      {"email": "mallory@example.org"},
		"phone ok email x": {"phone": phone, "email": "x@example.org"},
	} {
		sendContactMsg(t, ctx, ca, st, chID, cardBody(alice, extra), "")
		if p := wsWait(t, ctx, ca, "message_error"); p["code"] != "contact_invalid" {
			t.Errorf("%s: %v", name, p)
		}
	}

	// Someone else's card: allowed, not marked as the sender's own.
	sendContactMsg(t, ctx, ca, st, chID, cardBody(bob, nil), "")
	if p := wsWait(t, ctx, ca, "message"); p["type"] != "contact" || p["self"] == true {
		t.Fatalf("bob's card sent by alice = %v", p)
	}
	sendContactMsg(t, ctx, ca, st, chID, cardBody(carol, nil), "")
	if p := wsWait(t, ctx, ca, "message"); p["type"] != "contact" || p["self"] == true {
		t.Fatalf("carol's card sent by alice = %v", p)
	}
	// ...but never with the other person's phone or email, even when it matches what that person saved.
	wantStatus(t, putContactDetails(t, srv.URL, tokB, map[string]string{"phone": "+905557778899", "email": "bob@example.org"}), http.StatusOK)
	for name, extra := range map[string]map[string]any{
		"bob's phone":     {"phone": "+905557778899"},
		"bob's email":     {"email": "bob@example.org"},
		"alice's phone":   {"phone": phone},
		"made-up phone":   {"phone": "+905550000000"},
		"phone and email": {"phone": "+905557778899", "email": "bob@example.org"},
	} {
		sendContactMsg(t, ctx, ca, st, chID, cardBody(bob, extra), "")
		if p := wsWait(t, ctx, ca, "message_error"); p["code"] != "contact_invalid" {
			t.Errorf("another user's card with %s: %v", name, p)
		}
	}

	// A body that does not match the account, or names none, is refused.
	wrongName := cardBody(bob, map[string]any{"username": "ct_alice"})
	wrongDomain := cardBody(bob, map[string]any{"domain": "elsewhere.example"})
	wrongID := cardBody(bob, map[string]any{"user_id": "no-such-user"})
	long := cardBody(bob, map[string]any{"username": strings.Repeat("a", 3000)})
	for name, body := range map[string]string{
		"wrong username":   wrongName,
		"wrong domain":     wrongDomain,
		"unknown user":     wrongID,
		"empty user id":    cardBody(bob, map[string]any{"user_id": ""}),
		"missing domain":   `{"v":1,"user_id":"` + bob.ID + `","username":"ct_bob"}`,
		"wrong version":    cardBody(bob, map[string]any{"v": 2}),
		"not json":         `ct_bob`,
		"not an object":    `[1]`,
		"oversize":         long,
		"case differs":     cardBody(bob, map[string]any{"username": "CT_BOB"}),
		"unknown + phone":  cardBody(bob, map[string]any{"user_id": "no-such-user", "phone": phone}),
		"remote not known": `{"v":1,"user_id":"fed-user-x","username":"sara","domain":"peer.example"}`,
	} {
		sendContactMsg(t, ctx, ca, st, chID, body, "")
		if p := wsWait(t, ctx, ca, "message_error"); p["code"] != "contact_invalid" {
			t.Errorf("%s: %v", name, p)
		}
	}
	// A compressed body is refused: the server could not read it. So is one the channel key does not open.
	sendContactMsg(t, ctx, ca, st, chID, cardBody(bob, nil), "zstd")
	if p := wsWait(t, ctx, ca, "message_error"); p["code"] != "contact_invalid" {
		t.Errorf("compressed: %v", p)
	}
	wsSend(t, ctx, ca, "message", map[string]any{"channel_id": chID, "type": "contact", "ciphertext": []byte("garbage-garbage-garbage"), "nonce": []byte("123456789012")})
	if p := wsWait(t, ctx, ca, "message_error"); p["code"] != "contact_invalid" {
		t.Errorf("garbage: %v", p)
	}

	// A remote account the server has seen can be shared as name@domain; the names must match it.
	remote := models.User{ID: store.RemoteUserID("peer.example", "r1"), Username: "sara", Domain: "peer.example", Kind: models.UserKindRemote, RemoteID: "r1"}
	if err := st.UpdateUser(&remote); err != nil {
		t.Fatal(err)
	}
	sendContactMsg(t, ctx, ca, st, chID, cardBody(remote, nil), "")
	if p := wsWait(t, ctx, ca, "message"); p["type"] != "contact" || p["self"] == true {
		t.Fatalf("remote card = %v", p)
	}
	sendContactMsg(t, ctx, ca, st, chID, cardBody(remote, map[string]any{"domain": "other.example"}), "")
	if p := wsWait(t, ctx, ca, "message_error"); p["code"] != "contact_invalid" {
		t.Errorf("remote card with the wrong server: %v", p)
	}

	// A card cannot be edited, even by its sender.
	nonce, ct := sealForChannel(t, st, chID, cardBody(bob, nil))
	wsSend(t, ctx, ca, "message_edit", map[string]any{"channel_id": chID, "message_id": ownID, "ciphertext": ct, "nonce": nonce})
	wsSync(t, ctx, ca)
	if m, err := st.GetMessage(chID, ownID); err != nil || m.EditedAt != nil {
		t.Fatalf("the card was edited: %+v %v", m, err)
	}
	// The stored message keeps the server's flag.
	if m, err := st.GetMessage(chID, ownID); err != nil || !m.Self || m.Type != models.MessageTypeContact {
		t.Fatalf("stored own card = %+v %v", m, err)
	}

	// A deleted account cannot be shared any more.
	delTok := registerAndLogin(t, srv, "ct_dave", "Password123!")
	dave := getUser(t, srv, delTok)
	if err := st.DeleteUser(dave.ID); err != nil {
		t.Fatal(err)
	}
	sendContactMsg(t, ctx, ca, st, chID, cardBody(dave, nil), "")
	if p := wsWait(t, ctx, ca, "message_error"); p["code"] != "contact_invalid" {
		t.Errorf("deleted account: %v", p)
	}

	// A chat shared with another server refuses it, like locations and polls.
	ch, err := st.GetChannel(chID)
	if err != nil {
		t.Fatal(err)
	}
	ch.FedDomains = []string{"peer.example"}
	if err := st.UpdateChannel(ch); err != nil {
		t.Fatal(err)
	}
	sendContactMsg(t, ctx, ca, st, chID, cardBody(bob, nil), "")
	if p := wsWait(t, ctx, ca, "message_error"); p["code"] != "federation_unsupported_type" {
		t.Fatalf("card in a shared chat: %v", p)
	}
}

func TestContact_ScheduledAndDeletionRemovesDetails(t *testing.T) {
	t.Parallel()
	srv, st, cleanup := setupWhisperTestServer(t)
	defer cleanup()

	registerAndLogin(t, srv, "cs_founder", "Password123!")
	tokA := registerAndLogin(t, srv, "cs_alice", "Password123!")
	tokB := registerAndLogin(t, srv, "cs_bob", "Password123!")
	alice, bob := getUser(t, srv, tokA), getUser(t, srv, tokB)
	befriend(t, st, alice.ID, bob.ID)
	chID := createGroupChannel(t, srv, tokA, "g", bob.ID)

	schedule := func(plain string) *http.Response {
		nonce, ct := sealForChannel(t, st, chID, plain)
		body := map[string]any{"type": "contact", "ciphertext": ct, "nonce": nonce, "compression": "none", "send_at": time.Now().Add(time.Hour).UTC().Format(time.RFC3339)}
		return mustDo(t, newJSONReq(t, http.MethodPost, srv.URL+"/api/channels/"+chID+"/scheduled", tokA, jsonBody(t, body)))
	}
	wantStatus(t, schedule(cardBody(bob, nil)), http.StatusCreated)
	wantStatus(t, schedule(cardBody(alice, nil)), http.StatusCreated)
	r := schedule(cardBody(bob, map[string]any{"phone": "+905550001122"}))
	if r.StatusCode != http.StatusBadRequest {
		t.Fatalf("scheduled card with another user's phone = %d", r.StatusCode)
	}
	if _, code := errEnvelope(t, r); code != apistd.CodeContactInvalid {
		t.Fatalf("code = %q", code)
	}
	if r := schedule(cardBody(bob, map[string]any{"user_id": "nobody"})); r.StatusCode != http.StatusBadRequest {
		t.Fatalf("scheduled card for an unknown user = %d", r.StatusCode)
	}

	// Deleting the account removes the saved details.
	wantStatus(t, putContactDetails(t, srv.URL, tokB, map[string]string{"phone": "+905557778899"}), http.StatusOK)
	if d, _ := st.GetContactDetails(bob.ID); d.Phone == "" {
		t.Fatal("details were not saved")
	}
	if err := st.DeleteUser(bob.ID); err != nil {
		t.Fatal(err)
	}
	if d, _ := st.GetContactDetails(bob.ID); d.Phone != "" || d.Email != "" {
		t.Fatalf("details survived the account: %+v", d)
	}
}

func TestContact_Capability(t *testing.T) {
	t.Parallel()
	srv := testServer(t)
	resp := mustDo(t, newJSONReq(t, http.MethodGet, srv.URL+"/api/version", "", nil))
	var v struct {
		Capabilities []string `json:"capabilities"`
	}
	readJSON(t, resp, &v)
	found := false
	for _, c := range v.Capabilities {
		found = found || c == apistd.CapContacts
	}
	if !found {
		t.Fatalf("capabilities = %v, want %q", v.Capabilities, apistd.CapContacts)
	}
	if !(models.MessageTypeContact).Valid() {
		t.Fatal("contact is not a valid message type")
	}
}

// ---- bots ----------------------------------------------------------------------------------------------------------

func TestBotContact_RestRules(t *testing.T) {
	t.Parallel()
	e := newBotEnv(t)
	ch := e.channel(t, "room")
	b := e.createBot(t, e.admin, "cardbot", nil)
	e.install(t, ch, b.ID, models.ScopeMessagesSend, models.ScopeMessagesRead)
	base := "/api/bots/me/channels/" + ch + "/messages"
	member := e.userID(t, "member")
	post := func(body map[string]any) *http.Response { return e.asBot(t, "POST", base, b.Token, body) }

	// For itself.
	resp := post(map[string]any{"contact": map[string]any{"user_id": b.ID}})
	wantStatus(t, resp, http.StatusCreated)
	var made struct{ ID string }
	readJSON(t, resp, &made)
	m, err := e.store.GetMessage(ch, made.ID)
	if err != nil || m.Type != models.MessageTypeContact || m.SenderID != b.ID || !m.Self {
		t.Fatalf("own card = %+v %v", m, err)
	}
	plain, _ := bots.Open(e.store, e.handler.KEK, m)
	var body store.ContactBody
	if err := json.Unmarshal([]byte(plain), &body); err != nil || body.V != 1 || body.UserID != b.ID || body.Username != "cardbot" || body.Domain == "" || body.Phone != "" || body.Email != "" {
		t.Fatalf("body = %s", plain)
	}

	// For a member of the chat: never with phone or email, even when the member saved them.
	if _, err := e.store.SetContactDetails(member, "+905550001122", "member@example.org"); err != nil {
		t.Fatal(err)
	}
	resp = post(map[string]any{"contact": map[string]any{"user_id": member}})
	wantStatus(t, resp, http.StatusCreated)
	readJSON(t, resp, &made)
	m, _ = e.store.GetMessage(ch, made.ID)
	plain, _ = bots.Open(e.store, e.handler.KEK, m)
	if m.Self || strings.Contains(plain, "5550001122") || strings.Contains(plain, "member@example.org") {
		t.Fatalf("a member's card = self %v %s", m.Self, plain)
	}

	// For a user who is not in the chat and never used the bot: refused. After they used it: allowed.
	if _, err := e.store.CreateUser("outsider", testPassword, "chat.test"); err != nil {
		t.Fatal(err)
	}
	outsider := e.userID(t, "outsider")
	r := post(map[string]any{"contact": map[string]any{"user_id": outsider}})
	if r.StatusCode != http.StatusForbidden {
		t.Fatalf("stranger = %d, want 403", r.StatusCode)
	}
	if _, code := errEnvelope(t, r); code != apistd.CodeContactNotAllowed {
		t.Fatalf("stranger code = %q", code)
	}
	if err := e.store.RecordBotContact(b.ID, outsider); err != nil {
		t.Fatal(err)
	}
	wantStatus(t, post(map[string]any{"contact": map[string]any{"user_id": outsider}}), http.StatusCreated)

	// An unknown account, and bad combinations, are 400.
	r = post(map[string]any{"contact": map[string]any{"user_id": "nobody"}})
	if r.StatusCode != http.StatusBadRequest {
		t.Fatalf("unknown account = %d", r.StatusCode)
	}
	if _, code := errEnvelope(t, r); code != apistd.CodeContactInvalid {
		t.Fatalf("unknown account code = %q", code)
	}
	good := map[string]any{"user_id": b.ID}
	for name, body := range map[string]map[string]any{
		"text and contact":     {"text": "hi", "contact": good},
		"buttons and contact":  {"contact": good, "buttons": [][]map[string]any{{{"label": "x", "custom_id": "x"}}}},
		"format and contact":   {"contact": good, "format": "plain"},
		"location and contact": {"contact": good, "location": map[string]any{"lat": 1, "lng": 2}},
		"empty user id":        {"contact": map[string]any{"user_id": ""}},
	} {
		if resp := post(body); resp.StatusCode != http.StatusBadRequest {
			t.Errorf("%s = %d, want 400", name, resp.StatusCode)
		}
	}
}

func TestBotContact_BotReadsACardAndOnlyAnOwnCardCarriesDetails(t *testing.T) {
	t.Parallel()
	e := newBotEnv(t)
	ch := e.channel(t, "room")
	b := e.createBot(t, e.admin, "askbot2", nil)
	e.install(t, ch, b.ID, models.ScopeMessagesSend, models.ScopeMessagesRead)
	base := "/api/bots/me/channels/" + ch + "/messages"
	member, admin := e.userID(t, "member"), e.userID(t, "admin")
	if _, err := e.store.SetContactDetails(member, "+905550001122", "member@example.org"); err != nil {
		t.Fatal(err)
	}
	save := func(sender string, self bool, body store.ContactBody) {
		raw, _ := json.Marshal(body)
		nonce, ct, _ := bots.Seal(e.store, e.handler.KEK, ch, raw)
		um := &models.Message{ID: store.NewMessageID(), ChannelID: ch, SenderID: sender, Type: models.MessageTypeContact, Ciphertext: ct, Nonce: nonce, Compression: "none", Self: self}
		if err := e.store.SaveMessage(um); err != nil {
			t.Fatal(err)
		}
	}
	// The member shares their own card with both boxes ticked; the admin shares the member's card.
	save(member, true, store.ContactBody{V: 1, UserID: member, Username: "member", Domain: "chat.test", Phone: "+905550001122", Email: "member@example.org"})
	save(admin, false, store.ContactBody{V: 1, UserID: member, Username: "member", Domain: "chat.test"})

	resp := e.asBot(t, "GET", base+"?limit=2", b.Token, nil)
	var page struct {
		Items []struct {
			Type    string
			Content string
			Author  struct{ ID string }
			Contact *struct {
				UserID   string `json:"user_id"`
				Username string
				Domain   string
				Self     bool
				Phone    string
				Email    string
			}
		}
	}
	readJSON(t, resp, &page)
	if len(page.Items) != 2 {
		t.Fatalf("history = %+v", page)
	}
	for _, it := range page.Items {
		if it.Type != "contact" || it.Content != "" || it.Contact == nil || it.Contact.UserID != member || it.Contact.Username != "member" {
			t.Fatalf("item = %+v", it)
		}
		own := it.Author.ID == member
		if it.Contact.Self != own {
			t.Errorf("self = %v for author %s", it.Contact.Self, it.Author.ID)
		}
		if own && (it.Contact.Phone != "+905550001122" || it.Contact.Email != "member@example.org") {
			t.Errorf("the person's own card lost its details: %+v", it.Contact)
		}
		if !own && (it.Contact.Phone != "" || it.Contact.Email != "") {
			t.Errorf("someone else's card carries details: %+v", it.Contact)
		}
	}
}

func TestBotContact_RequestButton(t *testing.T) {
	t.Parallel()
	e := newBotEnv(t)
	ch := e.channel(t, "room")
	b := e.createBot(t, e.admin, "findbot", nil)
	e.install(t, ch, b.ID, models.ScopeMessagesSend)
	msgs := "/api/bots/me/channels/" + ch + "/messages"
	kb := "/api/bots/me/channels/" + ch + "/keyboard"
	rows := func(btn map[string]any) [][]map[string]any { return [][]map[string]any{{btn}} }

	wantStatus(t, e.asBot(t, "POST", msgs, b.Token, map[string]any{"text": "Share your contact?", "buttons": rows(map[string]any{"label": "Share contact", "request": "contact"})}), http.StatusCreated)
	wantStatus(t, e.asBot(t, "PUT", kb, b.Token, map[string]any{"rows": rows(map[string]any{"label": "Share contact", "request": "contact"})}), http.StatusOK)
	if resp := e.asBot(t, "POST", msgs, b.Token, map[string]any{"text": "?", "buttons": rows(map[string]any{"label": "x", "request": "contact", "custom_id": "a"})}); resp.StatusCode != http.StatusBadRequest {
		t.Errorf("contact request with a custom id = %d, want 400", resp.StatusCode)
	}
}
