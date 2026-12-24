package tests

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/coder/websocket"

	"cove/backend/internal/api"
	"cove/backend/internal/crypto"
	"cove/backend/internal/models"
	"cove/backend/internal/store"
)

func postReminder(t *testing.T, base, tok, chID, msgID string, at time.Time) *http.Response {
	t.Helper()
	return mustDo(t, newJSONReq(t, http.MethodPost, base+"/api/me/reminders", tok,
		jsonBody(t, map[string]any{"channel_id": chID, "message_id": msgID, "remind_at": at})))
}

func listReminders(t *testing.T, base, tok string) []api.ReminderResponse {
	t.Helper()
	resp := mustDo(t, newJSONReq(t, http.MethodGet, base+"/api/me/reminders", tok, nil))
	wantStatus(t, resp, http.StatusOK)
	var out api.ReminderListResponse
	decodeJSON(t, resp, &out)
	return out.Items
}

// putMessage stores a message of the channel as sender, bypassing the socket.
func (e *schedEnv) putMessage(t *testing.T, sender, text string) *models.Message {
	t.Helper()
	nonce, ct := sealForChannel(t, e.st, e.ch, text)
	m := &models.Message{ID: store.NewMessageID(), ChannelID: e.ch, SenderID: sender, Type: models.MessageTypeText,
		Ciphertext: ct, Nonce: nonce, Compression: "none", SentAt: time.Now().UTC()}
	if err := e.st.SaveMessage(m); err != nil {
		t.Fatal(err)
	}
	return m
}

func (e *schedEnv) saved(t *testing.T, userID string) []*models.Message {
	t.Helper()
	msgs, err := e.st.ListMessages(store.SavedChannelID(userID), "", 100)
	if err != nil {
		t.Fatal(err)
	}
	return msgs
}

func readBody(t *testing.T, resp *http.Response, want int) string {
	t.Helper()
	wantStatus(t, resp, want)
	defer resp.Body.Close()
	b, err := io.ReadAll(resp.Body)
	if err != nil {
		t.Fatal(err)
	}
	return strings.TrimSpace(string(b))
}

func TestReminders_APIRulesAndSingleMessage(t *testing.T) {
	t.Parallel()
	e, cleanup := newSchedEnv(t, "rma")
	defer cleanup()
	now := time.Now()
	msg := e.putMessage(t, e.bob.ID, "call me")
	if _, err := e.st.SetReaction(e.ch, msg.ID, e.alice.ID, "\U0001F44D", true); err != nil {
		t.Fatal(err)
	}
	get := func(tok, ch, mid string) *http.Response {
		return mustDo(t, newJSONReq(t, http.MethodGet, e.srv.URL+"/api/channels/"+ch+"/messages/"+mid, tok, nil))
	}

	// The single message is the list's item.
	var page struct {
		Items []json.RawMessage `json:"items"`
	}
	resp := mustDo(t, newJSONReq(t, http.MethodGet, e.srv.URL+"/api/channels/"+e.ch+"/messages", e.tokA, nil))
	wantStatus(t, resp, http.StatusOK)
	decodeJSON(t, resp, &page)
	if one := readBody(t, get(e.tokA, e.ch, msg.ID), http.StatusOK); one != string(page.Items[0]) || !strings.Contains(one, `"reactions"`) {
		t.Fatalf("single message\n%s\nlist item\n%s", one, page.Items[0])
	}

	// Missing and not allowed look alike, on both routes.
	eve := registerAndLogin(t, e.srv, "rma_eve", "Password123!")
	missing := readBody(t, get(e.tokA, e.ch, "nope"), http.StatusNotFound)
	if !strings.Contains(missing, "apiErrors.message_not_found") {
		t.Fatalf("missing = %s", missing)
	}
	for name, r := range map[string]*http.Response{
		"outsider":     get(eve, e.ch, msg.ID),
		"ghost chat":   get(e.tokA, "no-such-chat", msg.ID),
		"remind other": postReminder(t, e.srv.URL, eve, e.ch, msg.ID, now.Add(time.Hour)),
		"remind ghost": postReminder(t, e.srv.URL, e.tokA, e.ch, "nope", now.Add(time.Hour)),
	} {
		if got := readBody(t, r, http.StatusNotFound); got != missing {
			t.Errorf("%s = %s, want %s", name, got, missing)
		}
	}

	// Window.
	wantCode(t, postReminder(t, e.srv.URL, e.tokA, e.ch, msg.ID, now.Add(30*time.Second)), http.StatusBadRequest, "reminder_time_invalid")
	wantCode(t, postReminder(t, e.srv.URL, e.tokA, e.ch, msg.ID, now.Add(366*24*time.Hour)), http.StatusBadRequest, "reminder_time_invalid")
	wantStatus(t, postReminder(t, e.srv.URL, e.tokA, "", "", now.Add(time.Hour)), http.StatusBadRequest)

	// Set, set again (moved, same id), patch, ownership, delete.
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	ca := wsDial(t, ctx, e.srv, e.tokA)
	wsSync(t, ctx, ca)
	var first, moved api.ReminderResponse
	resp = postReminder(t, e.srv.URL, e.tokA, e.ch, msg.ID, now.Add(time.Hour))
	wantStatus(t, resp, http.StatusCreated)
	decodeJSON(t, resp, &first)
	if p := wsWait(t, ctx, ca, "reminder_update"); p["action"] != "created" || p["id"] != first.ID || p["item"] == nil {
		t.Fatalf("created event = %v", p)
	}
	resp = postReminder(t, e.srv.URL, e.tokA, e.ch, msg.ID, now.Add(2*time.Hour))
	wantStatus(t, resp, http.StatusOK)
	decodeJSON(t, resp, &moved)
	if moved.ID != first.ID || !moved.RemindAt.After(first.RemindAt) || len(listReminders(t, e.srv.URL, e.tokA)) != 1 {
		t.Fatalf("moved = %+v, first = %+v", moved, first)
	}
	// Saved Messages exists from the first reminder on, so the list has a place.
	if _, err := e.st.GetChannel(store.SavedChannelID(e.alice.ID)); err != nil {
		t.Fatalf("no saved messages: %v", err)
	}
	url := e.srv.URL + "/api/me/reminders/" + first.ID
	for _, method := range []string{http.MethodPatch, http.MethodDelete} {
		wantStatus(t, mustDo(t, newJSONReq(t, method, url, e.tokB, jsonBody(t, map[string]any{"remind_at": now.Add(time.Hour)}))), http.StatusNotFound)
	}
	wantCode(t, mustDo(t, newJSONReq(t, http.MethodPatch, url, e.tokA, jsonBody(t, map[string]any{"remind_at": now}))), http.StatusBadRequest, "reminder_time_invalid")
	wantStatus(t, mustDo(t, newJSONReq(t, http.MethodPatch, url, e.tokA, jsonBody(t, map[string]any{"remind_at": now.Add(3 * time.Hour)}))), http.StatusOK)
	wantStatus(t, mustDo(t, newJSONReq(t, http.MethodDelete, url, e.tokA, nil)), http.StatusOK)
	wantStatus(t, mustDo(t, newJSONReq(t, http.MethodDelete, url, e.tokA, nil)), http.StatusNotFound)

	// Cleared history is as good as gone.
	if err := e.st.ClearHistoryForUser(e.alice.ID, e.ch, time.Now().UTC()); err != nil {
		t.Fatal(err)
	}
	if got := readBody(t, get(e.tokA, e.ch, msg.ID), http.StatusNotFound); got != missing {
		t.Fatalf("cleared = %s", got)
	}
	wantStatus(t, postReminder(t, e.srv.URL, e.tokA, e.ch, msg.ID, now.Add(time.Hour)), http.StatusNotFound)
	wantStatus(t, get(e.tokB, e.ch, msg.ID), http.StatusOK)
}

func TestReminders_ClientsCannotSendOrEditThem(t *testing.T) {
	t.Parallel()
	e, cleanup := newSchedEnv(t, "rmc")
	defer cleanup()
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	ca := wsDial(t, ctx, e.srv, e.tokA)
	wsSync(t, ctx, ca)
	nonce, ct := sealForChannel(t, e.st, e.ch, `{"channel_id":"x","message_id":"y"}`)

	wsSend(t, ctx, ca, "message", map[string]any{"channel_id": e.ch, "type": "reminder", "ciphertext": ct, "nonce": nonce})
	wsSync(t, ctx, ca)
	if len(e.messages(t)) != 0 {
		t.Fatal("a client posted a reminder")
	}
	resp := mustDo(t, newJSONReq(t, http.MethodPost, e.srv.URL+"/api/channels/"+e.ch+"/scheduled", e.tokA,
		jsonBody(t, map[string]any{"type": "reminder", "ciphertext": ct, "nonce": nonce, "send_at": time.Now().Add(time.Hour)})))
	wantStatus(t, resp, http.StatusBadRequest)

	m := e.putMessage(t, e.alice.ID, "original")
	m.Type = models.MessageTypeReminder
	if err := e.st.UpdateMessage(m); err != nil {
		t.Fatal(err)
	}
	wsSend(t, ctx, ca, "message_edit", map[string]any{"channel_id": e.ch, "message_id": m.ID, "ciphertext": ct, "nonce": nonce})
	wsSync(t, ctx, ca)
	if got, _ := e.st.GetMessage(e.ch, m.ID); got.EditedAt != nil {
		t.Fatal("a reminder was edited")
	}
}

func TestReminders_DeliveryOnceIntoSavedMessages(t *testing.T) {
	t.Parallel()
	e, cleanup := newSchedEnv(t, "rmd")
	defer cleanup()
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	msg := e.putMessage(t, e.alice.ID, "very secret words")
	gone := e.putMessage(t, e.alice.ID, "deleted later")
	// Bob sets one, then the message goes and he leaves: the reminders stay and are still posted.
	wantStatus(t, postReminder(t, e.srv.URL, e.tokB, e.ch, msg.ID, time.Now().Add(2*time.Minute)), http.StatusCreated)
	wantStatus(t, postReminder(t, e.srv.URL, e.tokB, e.ch, gone.ID, time.Now().Add(3*time.Minute)), http.StatusCreated)
	if err := e.st.DeleteMessage(e.ch, gone.ID); err != nil {
		t.Fatal(err)
	}
	if err := e.st.RemoveMemberFromChannel(e.ch, e.bob.ID, models.StatusLeft); err != nil {
		t.Fatal(err)
	}
	cb := wsDial(t, ctx, e.srv, e.tokB)
	wsSync(t, ctx, cb)

	if n := e.hub.SendDueReminders(ctx, time.Now()); n != 0 {
		t.Fatalf("posted %d before time", n)
	}
	// Long overdue (a server that was down), and several passes at once: each exactly once.
	due := time.Now().Add(48 * time.Hour)
	var wg sync.WaitGroup
	for range 6 {
		wg.Add(1)
		go func() { defer wg.Done(); e.hub.SendDueReminders(ctx, due) }()
	}
	wg.Wait()
	e.hub.SendDueReminders(ctx, due)
	msgs := e.saved(t, e.bob.ID)
	if len(msgs) != 2 || len(listReminders(t, e.srv.URL, e.tokB)) != 0 {
		t.Fatalf("%d reminder messages, want 2 and none waiting", len(msgs))
	}
	ch, err := e.st.GetChannel(store.SavedChannelID(e.bob.ID))
	if err != nil {
		t.Fatal(err)
	}
	key, err := e.st.DecryptChannelKey(ch, crypto.DeriveKEK("whisper-test-kek"))
	if err != nil {
		t.Fatal(err)
	}
	var targets []string
	for _, m := range msgs {
		if m.Type != models.MessageTypeReminder || m.SenderID != e.bob.ID || m.Compression != "none" {
			t.Fatalf("message = %+v", m)
		}
		plain, err := crypto.OpenGCM(key, m.Nonce, m.Ciphertext)
		if err != nil {
			t.Fatal(err)
		}
		var body map[string]string
		if err := json.Unmarshal(plain, &body); err != nil || len(body) != 2 || body["channel_id"] != e.ch {
			t.Fatalf("body = %s %v", plain, err)
		}
		targets = append(targets, body["message_id"])
	}
	if !slices.Contains(targets, msg.ID) || !slices.Contains(targets, gone.ID) {
		t.Fatalf("targets = %v", targets)
	}
	if m := wsWait(t, ctx, cb, "message"); m["type"] != "reminder" || m["channel_id"] != ch.ID {
		t.Fatalf("socket got %v", m)
	}
	chans := listChannels(t, e.srv.URL, e.tokB)
	i := slices.IndexFunc(chans, func(c api.ChannelResponse) bool { return c.ID == ch.ID })
	if i < 0 || chans[i].UnreadCount != 2 {
		t.Fatalf("saved messages in the list = %d, unread want 2", i)
	}
}

func TestReminders_AccountDeletion(t *testing.T) {
	t.Parallel()
	e, cleanup := newSchedEnv(t, "rmx")
	defer cleanup()
	msg := e.putMessage(t, e.alice.ID, "x")
	wantStatus(t, postReminder(t, e.srv.URL, e.tokB, e.ch, msg.ID, time.Now().Add(2*time.Minute)), http.StatusCreated)
	if err := e.st.DeleteUser(e.bob.ID); err != nil {
		t.Fatal(err)
	}
	if l, _ := e.st.ListReminders(e.bob.ID); len(l) != 0 {
		t.Fatal("reminders survived the account")
	}
	if n := e.hub.SendDueReminders(context.Background(), time.Now().Add(time.Hour)); n != 0 {
		t.Fatalf("posted %d for a deleted account", n)
	}
	if _, err := e.st.GetChannel(store.SavedChannelID(e.bob.ID)); err == nil {
		t.Fatal("saved messages of a deleted account came back")
	}
}

// The owner is the sender, and is still woken; a muted Saved Messages stays quiet. The payload quotes nothing.
func TestReminders_PushWakesTheOwner(t *testing.T) {
	t.Parallel()
	rig := newPushRig(t)
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	tokA := registerAndLogin(t, rig.srv, "rmp_alice", "Password123!")
	alice := getUser(t, rig.srv, tokA)
	chID := createGroupChannel(t, rig.srv, tokA, "rmproom")
	aliceConn := dialWS(t, ctx, rig.srv.URL, tokA)
	secret := []byte("the-secret-ciphertext-bytes")
	sendWS(t, ctx, aliceConn.Conn, "message", map[string]any{"channel_id": chID, "type": "text", "ciphertext": secret, "nonce": []byte("nonce-12bytes")})
	saved := waitForMessage(t, rig.store, chID, secret)
	aliceConn.Close(websocket.StatusNormalClosure, "")
	for deadline := time.Now().Add(5 * time.Second); rig.hub.IsUserOnline(alice.ID) && time.Now().Before(deadline); {
		time.Sleep(10 * time.Millisecond)
	}
	if code, _ := pushSubscribe(t, rig.srv.URL, tokA, webPushBody(t, "https://push.example.org/alice")); code != http.StatusOK {
		t.Fatalf("subscribe = %d", code)
	}
	wantStatus(t, postReminder(t, rig.srv.URL, tokA, chID, saved.ID, time.Now().Add(2*time.Minute)), http.StatusCreated)
	rig.hub.SendDueReminders(ctx, time.Now().Add(time.Hour))
	rig.disp.Wait()
	calls := rig.sender.snapshot()
	if len(calls) != 1 || !strings.Contains(string(calls[0].payload), store.SavedChannelID(alice.ID)) {
		t.Fatalf("pushes = %d", len(calls))
	}
	for _, leak := range []string{chID, saved.ID, "the-secret", "ciphertext"} {
		if strings.Contains(string(calls[0].payload), leak) {
			t.Errorf("payload has %q: %s", leak, calls[0].payload)
		}
	}

	// Muted: no second wake-up, not even after the window.
	resp := mustDo(t, newJSONReq(t, http.MethodPatch, rig.srv.URL+"/api/channels/"+store.SavedChannelID(alice.ID)+"/me", tokA,
		jsonBody(t, map[string]any{"muted_until": "9999-12-31T23:59:59Z"})))
	wantStatus(t, resp, http.StatusOK)
	wantStatus(t, postReminder(t, rig.srv.URL, tokA, chID, saved.ID, time.Now().Add(2*time.Minute)), http.StatusCreated)
	rig.hub.SendDueReminders(ctx, time.Now().Add(time.Hour))
	rig.disp.Wait()
	if n := len(rig.sender.snapshot()); n != 1 {
		t.Fatalf("pushes after mute = %d, want 1", n)
	}
}

func listChannels(t *testing.T, base, tok string) []api.ChannelResponse {
	t.Helper()
	resp := mustDo(t, newJSONReq(t, http.MethodGet, base+"/api/channels?limit=100", tok, nil))
	wantStatus(t, resp, http.StatusOK)
	var out struct {
		Items []api.ChannelResponse `json:"items"`
	}
	decodeJSON(t, resp, &out)
	return out.Items
}
