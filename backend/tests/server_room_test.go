package tests

import (
	"net/http"
	"slices"
	"strings"
	"testing"
	"time"

	"cove/backend/internal/calls"
	"cove/backend/internal/mediarouter"
	"cove/backend/internal/models"
	"cove/udpmedia"
)

func joinRoom(c *client) {
	c.send("call_join", map[string]string{"channel_id": calls.ServerRoomID})
}

func (c *testCluster) roomCapability(t *testing.T, n *testNode) bool {
	t.Helper()
	resp := mustDo(t, newJSONReq(t, http.MethodGet, n.srv.URL+"/api/version", "", nil))
	wantStatus(t, resp, http.StatusOK)
	var out struct {
		Capabilities []string `json:"capabilities"`
	}
	decodeJSON(t, resp, &out)
	return slices.Contains(out.Capabilities, "server_room")
}

func TestServerRoom_JoinRulesPerAccount(t *testing.T) {
	t.Parallel()
	c := newTestCluster(t, "webrtc")
	_, alice := c.user(t, "sr_alice", c.a)
	save := func(u *models.User) {
		u.CreatedAt = time.Now()
		if err := c.store.UpdateUser(u); err != nil {
			t.Fatal(err)
		}
	}
	save(&models.User{ID: "a-bot", Username: "helper_bot", Kind: models.UserKindBot})
	save(&models.User{ID: "a-remote", Username: "far@other.example", Kind: models.UserKindRemote})
	save(&models.User{ID: "a-gone", Username: "Deleted Account", Status: "deleted"})
	system, err := c.store.EnsureSystemUser()
	if err != nil {
		t.Fatal(err)
	}
	on := true
	m := calls.ServerRoomMembership{Members: c.store, Accounts: c.store, Settings: func() (bool, int) { return on, 25 }}
	allowed := func(id string) bool {
		uc, err := m.GetUserChannel(id, calls.ServerRoomID)
		return err == nil && uc.Status == models.StatusActive
	}
	if !allowed(alice) {
		t.Fatal("a person may not join")
	}
	for _, id := range []string{"a-bot", "a-remote", "a-gone", system.ID, "nobody"} {
		if allowed(id) {
			t.Errorf("%s may join", id)
		}
	}
	if err := c.store.SetServerRoomBan(alice, time.Now().Add(time.Minute)); err != nil {
		t.Fatal(err)
	}
	if allowed(alice) {
		t.Error("a removed person may join")
	}
	if err := c.store.SetServerRoomBan(alice, time.Now().Add(-time.Second)); err != nil {
		t.Fatal(err)
	}
	if !allowed(alice) {
		t.Error("the removal did not run out")
	}
	on = false
	if allowed(alice) {
		t.Error("joined a room that is off")
	}
	if _, err := m.GetUserChannel(alice, "no-such-chat"); err == nil {
		t.Error("other ids must still ask the store")
	}
}

func TestServerRoom_TwoNodes(t *testing.T) {
	t.Parallel()
	c := newTestCluster(t, "webrtc")
	ownerTok, ownerID := c.user(t, "sr_boss", c.a)
	if err := c.store.RecoverOwner("sr_boss"); err != nil {
		t.Fatal(err)
	}
	modTok, modID := c.user(t, "sr_mod", c.b)
	if err := c.store.SetServerRole(modID, models.ServerRoleModerator); err != nil {
		t.Fatal(err)
	}
	aliceTok, aliceID := c.user(t, "sr_alice", c.a)
	bobTok, _ := c.user(t, "sr_bob", c.b)
	carolTok, carolID := c.user(t, "sr_carol", c.b)

	setRoom := func(token string, changes map[string]any, want int) {
		t.Helper()
		if got := status(t, c.a, http.MethodPatch, "/api/admin/config", token, map[string]any{"changes": changes}); got != want {
			t.Fatalf("config %v = %d, want %d", changes, got, want)
		}
	}
	remove := func(token, userID string, want int) {
		t.Helper()
		if got := status(t, c.b, http.MethodPost, "/api/voice/server-room/remove", token, map[string]string{"user_id": userID}); got != want {
			t.Fatalf("remove %s = %d, want %d", userID, got, want)
		}
	}

	alice := c.a.connect(t, aliceTok)
	joinRoom(alice)
	alice.waitFor("call_error", "not a member")
	if c.roomCapability(t, c.a) {
		t.Fatal("capability while off")
	}
	remove(modTok, aliceID, http.StatusNotFound)

	setRoom(modTok, map[string]any{"voice.server_room": true}, http.StatusForbidden)
	setRoom(ownerTok, map[string]any{"voice.server_room_max": 1}, http.StatusBadRequest)
	setRoom(ownerTok, map[string]any{"voice.server_room_max": 101}, http.StatusBadRequest)
	setRoom(ownerTok, map[string]any{"voice.server_room": true, "voice.server_room_max": 2}, http.StatusOK)
	eventually(t, "the other node to switch the room on", func() bool { return c.roomCapability(t, c.b) })

	alice.forget()
	bob := c.b.connect(t, bobTok)
	joinRoom(alice)
	alice.waitFor("call_joined", calls.ServerRoomID)
	// Everyone hears who is in it, by name, also on the other node.
	bob.waitFor("voice_state", `"username":"sr_alice"`, `"user_id":"`+aliceID+`"`, `"avatar_id"`, `"channel_id":"server-room"`)
	joinRoom(bob)
	bob.waitFor("call_joined", "sr_alice")
	alice.waitFor("call_participant_joined", "sr_bob")

	// Replayed on connect, and never as a channel's voice_update.
	carol := c.b.connect(t, carolTok)
	carol.waitFor("voice_state", "sr_alice", "sr_bob")
	if _, ok := carol.find("voice_update"); ok {
		t.Error("the open room was sent as a channel call")
	}
	joinRoom(carol)
	carol.waitFor("call_error", "call is full")

	remove(aliceTok, aliceID, http.StatusForbidden)
	remove(modTok, ownerID, http.StatusForbidden)
	remove(modTok, "nobody", http.StatusNotFound)
	bob.forget()
	remove(modTok, aliceID, http.StatusNoContent)
	alice.waitFor("call_ended", `"reason":"removed"`)
	bob.waitFor("call_participant_left", aliceID)
	eventually(t, "alice out of the state", func() bool {
		m, ok := bob.find("voice_state")
		return ok && !strings.Contains(string(m.Payload), aliceID)
	})
	alice.forget()
	joinRoom(alice)
	alice.waitFor("call_error", "not a member")
	entries, err := c.store.ListAudit(20)
	if err != nil {
		t.Fatal(err)
	}
	if !slices.ContainsFunc(entries, func(e *models.AuditEntry) bool {
		return e.Action == "voice.server_room.remove" && e.Target == "sr_alice" && e.ActorID == modID
	}) {
		t.Error("the removal is not in the audit log")
	}

	// A deleted account leaves.
	joinRoom(carol)
	carol.waitFor("call_joined")
	bob.forget()
	if got := status(t, c.b, http.MethodDelete, "/api/users/me", carolTok, map[string]string{"password": clusterPassword}); got != http.StatusOK {
		t.Fatalf("delete account = %d", got)
	}
	bob.waitFor("call_participant_left", carolID)

	// Switching the room off ends the call on whichever node holds it.
	bob.forget()
	setRoom(ownerTok, map[string]any{"voice.server_room": false}, http.StatusOK)
	bob.waitFor("call_ended", `"reason":"server_room_off"`)
	bob.waitFor("voice_state", `"users":[]`)
	eventually(t, "no room left", func() bool {
		return len(c.a.engine.ActiveRooms()) == 0 && len(c.b.engine.ActiveRooms()) == 0
	})
}

// The encrypted UDP path takes the fixed id and the room's own limit too.
func TestServerRoom_UDPRouter(t *testing.T) {
	t.Parallel()
	sender := &callSender{}
	members := calls.ServerRoomMembership{
		Members: &callMembers{}, Accounts: openRoomAccounts{}, Settings: func() (bool, int) { return true, 2 },
	}
	r := mediarouter.New(mediarouter.Config{MaxParticipantsPerCall: 10}, members, sender)
	defer r.Stop()
	join := func(user string) {
		_, req, err := udpmedia.NewClientJoin()
		if err != nil {
			t.Fatal(err)
		}
		payload := jsonBody(t, mediarouter.JoinPayload{ChannelID: calls.ServerRoomID, Media: &req}).Bytes()
		if err := r.HandleSignal(user, user, mediarouter.MsgJoin, payload); err != nil {
			t.Fatal(err)
		}
	}
	for _, u := range []string{"u1", "u2"} {
		join(u)
		if _, ok := sender.take(u, mediarouter.MsgJoined, 2*time.Second); !ok {
			t.Fatalf("%s did not join", u)
		}
	}
	join("u3")
	if raw, ok := sender.take("u3", mediarouter.MsgError, 2*time.Second); !ok || !strings.Contains(string(raw), "call is full") {
		t.Fatalf("third join = %s", raw)
	}
}

type openRoomAccounts struct{}

func (openRoomAccounts) GetUser(id string) (*models.User, error)          { return &models.User{ID: id}, nil }
func (openRoomAccounts) ServerRoomBanned(string, time.Time) (bool, error) { return false, nil }

// gatedMembers holds a join at its membership check until the gate is opened.
type gatedMembers struct{ entered, gate chan struct{} }

func (m gatedMembers) GetUserChannel(userID, channelID string) (*models.UserChannel, error) {
	close(m.entered)
	<-m.gate
	return &models.UserChannel{UserID: userID, ChannelID: channelID, Status: models.StatusActive}, nil
}

func TestServerRoom_RemovalDuringAJoin(t *testing.T) {
	t.Parallel()
	for name, remove := range map[string]func(*mediarouter.Router){
		"one person": func(r *mediarouter.Router) { r.RemoveUserFromChannel("u1", calls.ServerRoomID) },
		"everyone":   func(r *mediarouter.Router) { r.EndChannel(calls.ServerRoomID, "server_room_off") },
	} {
		members := gatedMembers{make(chan struct{}), make(chan struct{})}
		r := mediarouter.New(mediarouter.Config{MaxParticipantsPerCall: 10}, members, &callSender{})
		_, req, err := udpmedia.NewClientJoin()
		if err != nil {
			t.Fatal(err)
		}
		payload := jsonBody(t, mediarouter.JoinPayload{ChannelID: calls.ServerRoomID, Media: &req}).Bytes()
		joined, removed := make(chan error), make(chan struct{})
		go func() { joined <- r.HandleSignal("u1", "u1", mediarouter.MsgJoin, payload) }()
		<-members.entered
		go func() { remove(r); close(removed) }()
		time.Sleep(100 * time.Millisecond)
		close(members.gate)
		if err := <-joined; err != nil {
			t.Fatal(err)
		}
		<-removed
		if rooms := r.ActiveRooms(); len(rooms) != 0 {
			t.Errorf("%s: still in the room: %v", name, rooms)
		}
		r.Stop()
	}
}
