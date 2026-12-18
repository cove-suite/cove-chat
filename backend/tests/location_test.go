package tests

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"testing"
	"time"

	"cove/backend/internal/models"
	"cove/backend/internal/store"

	"github.com/coder/websocket"
)

// locBody is a location body as a client writes it (before encryption).
func locBody(lat, lng float64, extra map[string]any) string {
	b := map[string]any{"v": 1, "lat": lat, "lng": lng}
	for k, v := range extra {
		b[k] = v
	}
	raw, _ := json.Marshal(b)
	return string(raw)
}

func sendLocationMsg(t *testing.T, ctx context.Context, c *websocket.Conn, st *store.Store, chID, plain, compression string) {
	t.Helper()
	nonce, ct := sealForChannel(t, st, chID, plain)
	payload := map[string]any{"channel_id": chID, "type": "location", "ciphertext": ct, "nonce": nonce}
	if compression != "" {
		payload["compression"] = compression
	}
	wsSend(t, ctx, c, "message", payload)
}

func liveUntil(d time.Duration) map[string]any {
	return map[string]any{"live": map[string]any{"until": time.Now().Add(d).UTC().Format(time.RFC3339)}}
}

func TestLocation_SendValidationEditAndFederated(t *testing.T) {
	t.Parallel()
	srv, st, cleanup := setupWhisperTestServer(t)
	defer cleanup()
	ctx, cancel := context.WithTimeout(context.Background(), 40*time.Second)
	defer cancel()

	tokA := registerAndLogin(t, srv, "loc_alice", "Password123!")
	tokB := registerAndLogin(t, srv, "loc_bob", "Password123!")
	alice, bob := getUser(t, srv, tokA), getUser(t, srv, tokB)
	befriend(t, st, alice.ID, bob.ID)
	chID := createGroupChannel(t, srv, tokA, "g", bob.ID)
	ca, cb := wsDial(t, ctx, srv, tokA), wsDial(t, ctx, srv, tokB)
	wsSync(t, ctx, ca)
	wsSync(t, ctx, cb)

	// A place and a position are stored with the type and reach the members.
	sendLocationMsg(t, ctx, ca, st, chID, locBody(41.0082, 28.9784, map[string]any{"name": "Galata Tower", "address": "Istanbul", "acc": 12.5}), "")
	msg := wsWait(t, ctx, cb, "message")
	if msg["type"] != "location" {
		t.Fatalf("message = %v", msg)
	}
	placeID := msg["id"].(string)
	wsWait(t, ctx, ca, "message")

	long := func(n int) string { return strings.Repeat("a", n) }
	bad := map[string]string{
		"latitude too big":    locBody(91, 0, nil),
		"latitude too small":  locBody(-90.5, 0, nil),
		"longitude too big":   locBody(0, 180.5, nil),
		"longitude too small": locBody(0, -181, nil),
		"missing latitude":    `{"v":1,"lng":1}`,
		"missing longitude":   `{"v":1,"lat":1}`,
		"wrong version":       `{"v":2,"lat":1,"lng":1}`,
		"not json":            `lat=1,lng=2`,
		"not an object":       `[1,2]`,
		"negative accuracy":   locBody(1, 1, map[string]any{"acc": -1}),
		"accuracy too big":    locBody(1, 1, map[string]any{"acc": 100001}),
		"name too long":       locBody(1, 1, map[string]any{"name": long(201)}),
		"address too long":    locBody(1, 1, map[string]any{"address": long(301)}),
		"live in the past":    locBody(1, 1, liveUntil(-time.Minute)),
		"live under a minute": locBody(1, 1, liveUntil(20*time.Second)),
		"live over 8 hours":   locBody(1, 1, liveUntil(9*time.Hour)),
		"live without until":  locBody(1, 1, map[string]any{"live": map[string]any{}}),
	}
	for name, body := range bad {
		sendLocationMsg(t, ctx, ca, st, chID, body, "")
		if p := wsWait(t, ctx, ca, "message_error"); p["code"] != "location_invalid" {
			t.Errorf("%s: %v", name, p)
		}
	}
	// The limits themselves are valid.
	for name, body := range map[string]string{
		"edge latitude":   locBody(-90, 180, nil),
		"edge accuracy":   locBody(0, 0, map[string]any{"acc": 100000}),
		"name 200":        locBody(1, 1, map[string]any{"name": long(200), "address": long(300)}),
		"live 8h edge":    locBody(1, 1, liveUntil(8*time.Hour-time.Minute)),
		"live 1m+ edge":   locBody(1, 1, liveUntil(2*time.Minute)),
		"unicode 200 runes": locBody(1, 1, map[string]any{"name": strings.Repeat("ş", 200)}),
	} {
		sendLocationMsg(t, ctx, ca, st, chID, body, "")
		if p := wsWait(t, ctx, ca, "message"); p["type"] != "location" {
			t.Errorf("%s: %v", name, p)
		}
	}
	// A compressed body is refused: the server could not read it.
	sendLocationMsg(t, ctx, ca, st, chID, locBody(1, 1, nil), "zstd")
	if p := wsWait(t, ctx, ca, "message_error"); p["code"] != "location_invalid" {
		t.Errorf("compressed: %v", p)
	}
	// A body that cannot be opened with the channel key is refused too.
	wsSend(t, ctx, ca, "message", map[string]any{"channel_id": chID, "type": "location", "ciphertext": []byte("garbage-garbage-garbage"), "nonce": []byte("123456789012")})
	if p := wsWait(t, ctx, ca, "message_error"); p["code"] != "location_invalid" {
		t.Errorf("garbage: %v", p)
	}

	// A location cannot be edited, even by its sender.
	nonce, ct := sealForChannel(t, st, chID, locBody(2, 2, nil))
	wsSend(t, ctx, ca, "message_edit", map[string]any{"channel_id": chID, "message_id": placeID, "ciphertext": ct, "nonce": nonce})
	wsSync(t, ctx, ca)
	if m, err := st.GetMessage(chID, placeID); err != nil || m.EditedAt != nil {
		t.Fatalf("the location was edited: %+v %v", m, err)
	}

	// A chat shared with another server refuses it with the same code polls use for stickers and polls.
	ch, err := st.GetChannel(chID)
	if err != nil {
		t.Fatal(err)
	}
	ch.FedDomains = []string{"peer.example"}
	if err := st.UpdateChannel(ch); err != nil {
		t.Fatal(err)
	}
	sendLocationMsg(t, ctx, ca, st, chID, locBody(1, 1, nil), "")
	if p := wsWait(t, ctx, ca, "message_error"); p["code"] != "federation_unsupported_type" {
		t.Fatalf("location in a shared chat: %v", p)
	}
}

func TestLocation_ListingCarriesLiveState(t *testing.T) {
	t.Parallel()
	srv, st, cleanup := setupWhisperTestServer(t)
	defer cleanup()
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	tokA := registerAndLogin(t, srv, "ll_alice", "Password123!")
	tokB := registerAndLogin(t, srv, "ll_bob", "Password123!")
	alice, bob := getUser(t, srv, tokA), getUser(t, srv, tokB)
	befriend(t, st, alice.ID, bob.ID)
	chID := createGroupChannel(t, srv, tokA, "g", bob.ID)
	ca, cb := wsDial(t, ctx, srv, tokA), wsDial(t, ctx, srv, tokB)
	wsSync(t, ctx, ca)
	wsSync(t, ctx, cb)

	sendLocationMsg(t, ctx, ca, st, chID, locBody(41, 29, nil), "")
	plain := wsWait(t, ctx, cb, "message")["id"].(string)
	sendLocationMsg(t, ctx, ca, st, chID, locBody(41.5, 29.5, mergeMaps(liveUntil(time.Hour), map[string]any{"acc": 9})), "")
	live := wsWait(t, ctx, cb, "message")["id"].(string)

	// The live message has a state from the first position; a plain place has none.
	_, m := historyOf(t, srv.URL, tokB, chID, live)
	if m.LiveState == nil || m.LiveState.Lat != 41.5 || m.LiveState.Lng != 29.5 || m.LiveState.Acc != 9 || m.LiveState.Ended {
		t.Fatalf("live_state = %+v", m.LiveState)
	}
	if time.Until(m.LiveState.Until) < 50*time.Minute {
		t.Fatalf("until = %v", m.LiveState.Until)
	}
	if _, m := historyOf(t, srv.URL, tokB, chID, plain); m.LiveState != nil {
		t.Fatalf("a plain place has a live_state: %+v", m.LiveState)
	}
	// The server's copy of the end time, not a client claim, decides: the stored message carries no live fields.
	raw, _ := historyOf(t, srv.URL, tokB, chID, live)
	if strings.Contains(raw, `"live":`) {
		t.Fatalf("listing leaks a plaintext live block: %s", raw)
	}
}

func mergeMaps(a, b map[string]any) map[string]any {
	out := map[string]any{}
	for k, v := range a {
		out[k] = v
	}
	for k, v := range b {
		out[k] = v
	}
	return out
}

func TestLocation_LiveUpdateStopSweepAndRate(t *testing.T) {
	t.Parallel()
	srv, st, hub, cleanup := setupWhisperTestServerHub(t)
	defer cleanup()
	ctx, cancel := context.WithTimeout(context.Background(), 40*time.Second)
	defer cancel()
	tokA := registerAndLogin(t, srv, "lv_alice", "Password123!")
	tokB := registerAndLogin(t, srv, "lv_bob", "Password123!")
	tokE := registerAndLogin(t, srv, "lv_eve", "Password123!")
	alice, bob := getUser(t, srv, tokA), getUser(t, srv, tokB)
	befriend(t, st, alice.ID, bob.ID)
	chID := createGroupChannel(t, srv, tokA, "g", bob.ID)
	ca, cb, ce := wsDial(t, ctx, srv, tokA), wsDial(t, ctx, srv, tokB), wsDial(t, ctx, srv, tokE)
	for _, c := range []*websocket.Conn{ca, cb, ce} {
		wsSync(t, ctx, c)
	}

	sendLocationMsg(t, ctx, ca, st, chID, locBody(41, 29, liveUntil(time.Hour)), "")
	liveID := wsWait(t, ctx, cb, "message")["id"].(string)
	wsWait(t, ctx, ca, "message")

	update := func(c *websocket.Conn, lat float64) {
		wsSend(t, ctx, c, "location_update", map[string]any{"channel_id": chID, "message_id": liveID, "lat": lat, "lng": 29.5, "acc": 6})
	}
	// The sender's update reaches the members as location_live.
	update(ca, 41.25)
	p := wsWait(t, ctx, cb, "location_live")
	if p["message_id"] != liveID || p["lat"] != 41.25 || p["lng"] != 29.5 || p["acc"] != float64(6) || p["updated_at"] == nil || p["ended"] != nil {
		t.Fatalf("location_live = %v", p)
	}
	wsWait(t, ctx, ca, "location_live")

	// A second update within 5 seconds is dropped silently: nobody hears about it and the position stays.
	update(ca, 41.75)
	wsSync(t, ctx, ca)
	for _, m := range wsSync(t, ctx, cb) {
		if m.Type == "location_live" {
			t.Fatalf("a rate-limited update was announced: %s", m.Payload)
		}
	}
	if _, m := historyOf(t, srv.URL, tokB, chID, liveID); m.LiveState.Lat != 41.25 {
		t.Fatalf("a dropped update moved the position: %+v", m.LiveState)
	}

	// Only the sender can move or stop it; a member (bob) and an outsider (eve) are ignored.
	update(cb, 10)
	update(ce, 10)
	wsSend(t, ctx, cb, "location_stop", map[string]any{"channel_id": chID, "message_id": liveID})
	wsSend(t, ctx, ce, "location_stop", map[string]any{"channel_id": chID, "message_id": liveID})
	for _, c := range []*websocket.Conn{ca, cb, ce} {
		for _, m := range wsSync(t, ctx, c) {
			if m.Type == "location_live" {
				t.Fatalf("someone else's update or stop was announced: %s", m.Payload)
			}
		}
	}
	// Bad coordinates are ignored.
	wsSend(t, ctx, ca, "location_update", map[string]any{"channel_id": chID, "message_id": liveID, "lat": 123, "lng": 1})
	for _, m := range wsSync(t, ctx, cb) {
		if m.Type == "location_live" {
			t.Fatalf("an out-of-range update was announced: %s", m.Payload)
		}
	}

	// Stopping ends it for everyone and keeps the last position.
	wsSend(t, ctx, ca, "location_stop", map[string]any{"channel_id": chID, "message_id": liveID})
	p = wsWait(t, ctx, cb, "location_live")
	if p["ended"] != true || p["lat"] != 41.25 {
		t.Fatalf("stop event = %v", p)
	}
	wsWait(t, ctx, ca, "location_live")
	_, m := historyOf(t, srv.URL, tokB, chID, liveID)
	if !m.LiveState.Ended || m.LiveState.Lat != 41.25 {
		t.Fatalf("live_state after stop = %+v", m.LiveState)
	}
	update(ca, 50)
	for _, m := range wsSync(t, ctx, cb) {
		if m.Type == "location_live" {
			t.Fatalf("an update after stop was announced: %s", m.Payload)
		}
	}

	// A share that runs out is ended by the sweep, which tells the chat once.
	exp := &models.Message{ID: store.NewMessageID(), ChannelID: chID, SenderID: alice.ID, Type: models.MessageTypeLocation,
		Ciphertext: []byte("c"), Nonce: []byte("123456789012"), Compression: "none", SentAt: time.Now().UTC()}
	if err := st.SaveMessage(exp); err != nil {
		t.Fatal(err)
	}
	lat, lng := 1.0, 2.0
	if err := st.StartLiveLocation(chID, exp.ID, &store.LocationBody{Lat: &lat, Lng: &lng, Live: &store.LocationLive{Until: time.Now().Add(1200 * time.Millisecond)}}); err != nil {
		t.Fatal(err)
	}
	hub.SweepLiveLocations()
	for _, m := range wsSync(t, ctx, cb) {
		if m.Type == "location_live" {
			t.Fatalf("a running share was swept: %s", m.Payload)
		}
	}
	time.Sleep(2100 * time.Millisecond) // the index is in whole seconds
	hub.SweepLiveLocations()
	p = wsWait(t, ctx, cb, "location_live")
	if p["message_id"] != exp.ID || p["ended"] != true {
		t.Fatalf("sweep event = %v", p)
	}
	hub.SweepLiveLocations()
	for _, m := range wsSync(t, ctx, cb) {
		if m.Type == "location_live" {
			t.Fatalf("an expired share was announced twice: %s", m.Payload)
		}
	}
}

func TestLocation_ScheduledOnlyWithoutLive(t *testing.T) {
	t.Parallel()
	e, cleanup := newSchedEnv(t, "ls")
	defer cleanup()
	post := func(body string) *http.Response {
		nonce, ct := sealForChannel(t, e.st, e.ch, body)
		return mustDo(t, newJSONReq(t, http.MethodPost, e.srv.URL+"/api/channels/"+e.ch+"/scheduled", e.tokA,
			jsonBody(t, map[string]any{"type": "location", "ciphertext": ct, "nonce": nonce, "send_at": time.Now().Add(time.Hour)})))
	}
	wantStatus(t, post(locBody(41, 29, map[string]any{"name": "Meet here"})), http.StatusCreated)
	wantCode(t, post(locBody(41, 29, liveUntil(2*time.Hour))), http.StatusBadRequest, "location_invalid")
	wantCode(t, post(locBody(200, 29, nil)), http.StatusBadRequest, "location_invalid")

	// When it is due it is sent like any message, and goes through the same validation.
	sm := e.list(t, e.tokA)[0]
	if _, err := e.hub.SendScheduledNow(e.alice.ID, sm.ID); err != nil {
		t.Fatal(err)
	}
	ms, err := e.st.ListMessages(e.ch, "", 10)
	if err != nil || len(ms) != 1 || ms[0].Type != models.MessageTypeLocation {
		t.Fatalf("messages = %+v %v", ms, err)
	}
}

func TestCluster_LiveLocationReachesOtherNode(t *testing.T) {
	t.Parallel()
	c := newTestCluster(t, "webrtc")
	alice, aliceID := c.user(t, "alice", c.a)
	bob, bobID := c.user(t, "bob", c.b)
	befriend(t, c.store, aliceID, bobID)
	channel := createGroupChannel(t, c.a.srv, alice, "team", bobID)
	msg := &models.Message{ID: store.NewMessageID(), ChannelID: channel, SenderID: aliceID, Type: models.MessageTypeLocation,
		Ciphertext: []byte("c"), Nonce: []byte("123456789012"), Compression: "none", SentAt: time.Now().UTC()}
	if err := c.store.SaveMessage(msg); err != nil {
		t.Fatal(err)
	}
	lat, lng := 1.0, 2.0
	if err := c.store.StartLiveLocation(channel, msg.ID, &store.LocationBody{Lat: &lat, Lng: &lng, Live: &store.LocationLive{Until: time.Now().Add(time.Hour)}}); err != nil {
		t.Fatal(err)
	}
	aliceWS := c.a.connect(t, alice)
	bobWS := c.b.connect(t, bob)
	aliceWS.send("location_update", map[string]any{"channel_id": channel, "message_id": msg.ID, "lat": 3.5, "lng": 4.5})
	bobWS.waitFor("location_live", msg.ID, `"lat":3.5`)
	aliceWS.send("location_stop", map[string]any{"channel_id": channel, "message_id": msg.ID})
	bobWS.waitFor("location_live", msg.ID, `"ended":true`)
}
