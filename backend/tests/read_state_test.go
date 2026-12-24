package tests

import (
	"encoding/json"
	"testing"
	"time"
)

// A read receipt that reads something tells the reader's other sockets, on both nodes, and nobody else; one with
// nothing unread tells nobody. Read receipts being off does not stop it: these are the reader's own devices.
func TestReadState_OnlyOwnOtherSocketsAndOnlyWhenSomethingWasRead(t *testing.T) {
	t.Parallel()
	c := newTestCluster(t, "webrtc")
	alice, aliceID := c.user(t, "alice", c.a)
	bob, bobID := c.user(t, "bob", c.b)
	befriend(t, c.store, aliceID, bobID)
	channel := createGroupChannel(t, c.a.srv, alice, "pair", bobID)
	if got := status(t, c.a, "PATCH", "/api/users/me", alice, map[string]any{"send_read_receipts": false}); got != 200 {
		t.Fatalf("patch: %d", got)
	}

	reader := c.a.connect(t, alice)
	sameNode := c.a.connect(t, alice)
	otherNode := c.b.connect(t, alice)
	bobWS := c.b.connect(t, bob)

	bobWS.send("message", map[string]any{"channel_id": channel, "type": "text", "ciphertext": []byte("x"), "nonce": []byte("123456789012")})
	reader.waitFor("message", channel)
	reader.send("read_receipt", map[string]any{"channel_id": channel})

	for _, ws := range []*client{sameNode, otherNode} {
		ev := ws.waitFor("read_state", channel)
		var p struct {
			ChannelID  string    `json:"channel_id"`
			LastReadAt time.Time `json:"last_read_at"`
			Unread     *int      `json:"unread_count"`
			Mentions   *int      `json:"unread_mentions"`
		}
		if err := json.Unmarshal(ev.Payload, &p); err != nil || p.ChannelID != channel || p.LastReadAt.IsZero() ||
			p.Unread == nil || *p.Unread != 0 || p.Mentions == nil || *p.Mentions != 0 {
			t.Fatalf("read_state = %s (%v)", ev.Payload, err)
		}
	}

	reader.send("read_receipt", map[string]any{"channel_id": channel})
	time.Sleep(700 * time.Millisecond)
	if n := sameNode.count("read_state") + otherNode.count("read_state"); n != 2 {
		t.Errorf("%d read_state events, want 2: a receipt with nothing unread sends none", n)
	}
	if reader.count("read_state") != 0 {
		t.Error("read_state came back to the socket that read")
	}
	if bobWS.count("read_state") != 0 {
		t.Error("read_state reached another person")
	}
}
