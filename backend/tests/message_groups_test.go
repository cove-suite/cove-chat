package tests

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"slices"
	"sync"
	"testing"
	"time"

	"cove/backend/internal/api"
	"cove/backend/internal/db"
	"cove/backend/internal/models"
	"cove/backend/internal/push"
	"cove/backend/internal/store"
)

type groupEnv struct {
	*schedEnv
	ctx  context.Context
	a, b *wsConn
}

func newGroupEnv(t *testing.T, tag string) *groupEnv {
	t.Helper()
	e, cleanup := newSchedEnv(t, tag)
	ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
	t.Cleanup(func() { cancel(); cleanup() })
	return &groupEnv{schedEnv: e, ctx: ctx, a: dialWS(t, ctx, e.srv.URL, e.tokA), b: dialWS(t, ctx, e.srv.URL, e.tokB)}
}

// send sends a message over conn and returns the stored event, or the refusal's code.
func (e *groupEnv) send(t *testing.T, conn *wsConn, ch string, extra map[string]any) (event map[string]any, code string) {
	t.Helper()
	nonce, ct := sealForChannel(t, e.st, ch, "file-"+store.NewMessageID())
	body := map[string]any{"channel_id": ch, "type": "file", "ciphertext": ct, "nonce": nonce, "compression": "none"}
	for k, v := range extra {
		body[k] = v
	}
	sendWS(t, e.ctx, conn.Conn, "message", body)
	raw, _ := json.Marshal(ct)
	want := string(raw[1 : len(raw)-1])
	deadline := time.After(5 * time.Second)
	for {
		select {
		case m := <-conn.events:
			if m == nil {
				t.Fatal("socket closed")
			}
			var p map[string]any
			_ = json.Unmarshal(m.Payload, &p)
			if m.Type == "message_error" {
				c, _ := p["code"].(string)
				return p, c
			}
			if m.Type == "message" && p["ciphertext"] == want {
				return p, ""
			}
		case <-deadline:
			t.Fatal("no answer to a message")
		}
	}
}

func part(id string, pos, size int) map[string]any {
	return map[string]any{"group_id": id, "group_pos": pos, "group_size": size}
}

// stored sends a part that must be accepted and returns its message id.
func (e *groupEnv) stored(t *testing.T, group string, pos, size int) string {
	t.Helper()
	p, code := e.send(t, e.a, e.ch, part(group, pos, size))
	if code != "" {
		t.Fatalf("part %d of %s refused: %s", pos, group, code)
	}
	return p["id"].(string)
}

func (e *groupEnv) page(t *testing.T, cursor string, limit string) api.MessagePageResponse {
	t.Helper()
	resp := mustDo(t, newJSONReq(t, http.MethodGet, e.srv.URL+"/api/channels/"+e.ch+"/messages?limit="+limit+"&cursor="+cursor, e.tokB, nil))
	wantStatus(t, resp, http.StatusOK)
	var out api.MessagePageResponse
	decodeJSON(t, resp, &out)
	return out
}

func msgIDs(msgs []*models.Message) []string {
	out := []string{}
	for _, m := range msgs {
		out = append(out, m.ID)
	}
	return out
}

func unreadOf(t *testing.T, st *store.Store, userID, ch string) int {
	t.Helper()
	channels, err := st.ListUserChannels(userID)
	if err != nil {
		t.Fatal(err)
	}
	for _, c := range channels {
		if c.ID == ch {
			return c.UnreadCount
		}
	}
	t.Fatalf("no channel %s", ch)
	return 0
}

func (e *groupEnv) read(t *testing.T) {
	t.Helper()
	time.Sleep(20 * time.Millisecond)
	if _, err := e.st.MarkChannelRead(e.bob.ID, e.ch); err != nil {
		t.Fatal(err)
	}
	time.Sleep(20 * time.Millisecond)
}

func TestGroups_AcceptedAndRefused(t *testing.T) {
	t.Parallel()
	e := newGroupEnv(t, "gv")
	const g = "group-one_1"

	first, code := e.send(t, e.a, e.ch, part(g, 0, 3))
	if code != "" || first["group_id"] != g || first["group_pos"] != float64(0) || first["group_size"] != float64(3) {
		t.Fatalf("first part: %s %v", code, first)
	}
	// Positions may pass the size: the size is what was sent, and one that failed keeps its position.
	e.stored(t, g, 3, 3)

	other := createGroupChannel(t, e.srv, e.tokA, "other", e.bob.ID)
	text := part("group-text", 0, 2)
	text["type"] = "text"
	for name, tc := range map[string]struct {
		conn *wsConn
		ch   string
		body map[string]any
		code string
	}{
		"no size":        {e.a, e.ch, map[string]any{"group_id": g, "group_pos": 1}, "group_invalid"},
		"no position":    {e.a, e.ch, map[string]any{"group_id": g, "group_size": 2}, "group_invalid"},
		"only position":  {e.a, e.ch, map[string]any{"group_pos": 0}, "group_invalid"},
		"short id":       {e.a, e.ch, part("short", 0, 2), "group_invalid"},
		"bad characters": {e.a, e.ch, part("group:one", 0, 2), "group_invalid"},
		"position 10":    {e.a, e.ch, part(g, 10, 3), "group_invalid"},
		"size 1":         {e.a, e.ch, part("group-size", 0, 1), "group_invalid"},
		"size 11":        {e.a, e.ch, part("group-size", 0, 11), "group_invalid"},
		"not a file":     {e.a, e.ch, text, "group_invalid"},
		"position taken": {e.a, e.ch, part(g, 0, 3), "group_position_taken"},
		"other sender":   {e.b, e.ch, part(g, 1, 3), "group_conflict"},
		"other chat":     {e.a, other, part(g, 1, 3), "group_conflict"},
	} {
		p, code := e.send(t, tc.conn, tc.ch, tc.body)
		if code != tc.code {
			t.Errorf("%s: code %q, want %q (%v)", name, code, tc.code, p)
		}
	}
	if n := len(e.messages(t)); n != 2 {
		t.Fatalf("%d messages stored, want 2", n)
	}

	// Too old: the group began more than an hour ago.
	old := &models.Message{ID: store.NewMessageID(), ChannelID: e.ch, SenderID: e.alice.ID, Type: models.MessageTypeFile,
		GroupID: "group-old-1", GroupPos: new(int), GroupSize: 2, SentAt: time.Now().Add(-61 * time.Minute)}
	if _, err := e.st.SaveGroupMessage(nil, nil, old); err != nil {
		t.Fatal(err)
	}
	if _, code := e.send(t, e.a, e.ch, part("group-old-1", 1, 2)); code != "group_closed" {
		t.Fatalf("late part: %q", code)
	}

	// Kept on an edit.
	id := first["id"].(string)
	sendWS(t, e.ctx, e.a.Conn, "message_edit", map[string]any{"channel_id": e.ch, "message_id": id, "ciphertext": []byte("new"), "nonce": []byte("123456789012")})
	up := waitForWSEvent(e.a, "message_update", 5*time.Second)
	if up["group_id"] != g || up["group_pos"] != float64(0) {
		t.Fatalf("edit event %v", up)
	}
}

func TestGroups_UnreadAndMentions(t *testing.T) {
	t.Parallel()
	e := newGroupEnv(t, "gu")
	const g = "group-unread"
	mentions := func() int {
		e.st.WaitMentions()
		uc, err := e.st.GetUserChannel(e.bob.ID, e.ch)
		if err != nil {
			t.Fatal(err)
		}
		return uc.UnreadMentions
	}
	mentioning := func(pos int) string {
		body := part(g, pos, 4)
		body["mentions"] = []string{e.bob.ID}
		p, code := e.send(t, e.a, e.ch, body)
		if code != "" {
			t.Fatal(code)
		}
		return p["id"].(string)
	}
	e.read(t)
	// The first part arrives last: it is the anchor all the same.
	e.stored(t, g, 2, 4)
	mentioning(1)
	anchor := mentioning(0)
	if n := unreadOf(t, e.st, e.bob.ID, e.ch); n != 1 {
		t.Fatalf("unread %d, want 1", n)
	}
	if n := mentions(); n != 1 {
		t.Fatalf("mentions %d, want 1", n)
	}
	if got := mentionIDs(t, e.srv, e.tokB, e.ch, "10"); !slices.Equal(got, []string{anchor}) {
		t.Fatalf("mention ids %v, want the anchor %s", got, anchor)
	}

	// A retry after the rest was read counts again.
	e.read(t)
	mentioning(3)
	if n, m := unreadOf(t, e.st, e.bob.ID, e.ch), mentions(); n != 1 || m != 1 {
		t.Fatalf("after a retry: unread %d, mentions %d", n, m)
	}
	// While something of the group is unread, more of it adds nothing.
	mentioning(4)
	if n, m := unreadOf(t, e.st, e.bob.ID, e.ch), mentions(); n != 1 || m != 1 {
		t.Fatalf("after another: unread %d, mentions %d", n, m)
	}
	e.stored(t, "group-second", 0, 2)
	if n := unreadOf(t, e.st, e.bob.ID, e.ch); n != 2 {
		t.Fatalf("two groups: unread %d", n)
	}
}

func TestGroups_PagesDoNotCutAGroup(t *testing.T) {
	t.Parallel()
	e := newGroupEnv(t, "gp")
	text := func(s string) string { return e.putMessage(t, e.alice.ID, s).ID }

	// A group at the start of the chat, then two messages.
	p0, p1, p2 := e.stored(t, "group-start", 0, 3), e.stored(t, "group-start", 1, 3), e.stored(t, "group-start", 2, 3)
	x, y := text("x"), text("y")

	// The page would end inside the group: it takes the rest, and nothing is left.
	got := e.page(t, "", "3")
	if !slices.Equal(msgIDs(got.Items), []string{y, x, p2, p1, p0}) || got.NextCursor != "" {
		t.Fatalf("page %v next %q", msgIDs(got.Items), got.NextCursor)
	}
	// Ending before the group: the older page holds the whole group, even for a limit of 1.
	got = e.page(t, "", "2")
	if !slices.Equal(msgIDs(got.Items), []string{y, x}) || got.NextCursor == "" {
		t.Fatalf("page %v", msgIDs(got.Items))
	}
	older := e.page(t, got.NextCursor, "1")
	if !slices.Equal(msgIDs(older.Items), []string{p2, p1, p0}) || older.NextCursor != "" {
		t.Fatalf("older %v next %q", msgIDs(older.Items), older.NextCursor)
	}

	// A group with other messages between its parts: a page with the late one brings the earlier ones, and the older
	// page brings them again.
	q0 := e.stored(t, "group-split", 0, 2)
	m1, m2 := text("m1"), text("m2")
	q1 := e.stored(t, "group-split", 1, 2)
	got = e.page(t, "", "1")
	if !slices.Equal(msgIDs(got.Items), []string{q1, q0}) || got.NextCursor == "" {
		t.Fatalf("late part page %v", msgIDs(got.Items))
	}
	got = e.page(t, got.NextCursor, "3")
	if !slices.Equal(msgIDs(got.Items), []string{q1, m2, m1, q0}) {
		t.Fatalf("older page %v", msgIDs(got.Items))
	}

	// What was cleared does not come back with the group.
	time.Sleep(20 * time.Millisecond)
	if err := e.st.ClearChannelForUser(e.bob.ID, e.ch, time.Now().UTC()); err != nil {
		t.Fatal(err)
	}
	time.Sleep(20 * time.Millisecond)
	r := e.stored(t, "group-split", 2, 3)
	got = e.page(t, "", "10")
	if !slices.Equal(msgIDs(got.Items), []string{r}) || got.NextCursor != "" {
		t.Fatalf("after clearing %v next %q", msgIDs(got.Items), got.NextCursor)
	}
}

func TestGroups_Delete(t *testing.T) {
	t.Parallel()
	e := newGroupEnv(t, "gd")
	const g = "group-delete"
	p0, p1, p2 := e.stored(t, g, 0, 3), e.stored(t, g, 1, 3), e.stored(t, g, 2, 3)
	remove := func(conn *wsConn, id string, group bool) {
		sendWS(t, e.ctx, conn.Conn, "message_delete", map[string]any{"channel_id": e.ch, "message_id": id, "group": group})
	}
	deleted := func() string {
		m := waitForWSEvent(e.b, "message_delete", 5*time.Second)
		if m == nil {
			t.Fatal("no message_delete")
		}
		return m["message_id"].(string)
	}
	anchor := func() string {
		parts, err := e.st.GroupMessages(e.ch, g)
		if err != nil || len(parts) == 0 {
			return ""
		}
		return parts[0].ID
	}

	// Somebody else's group stays.
	remove(e.b, p1, true)
	// Without group only that one goes: here the anchor, and the next one takes over.
	remove(e.a, p0, false)
	if got := deleted(); got != p0 {
		t.Fatalf("deleted %s, want %s", got, p0)
	}
	if got := anchor(); got != p1 {
		t.Fatalf("anchor %s, want %s", got, p1)
	}
	if n := unreadOf(t, e.st, e.bob.ID, e.ch); n != 1 {
		t.Fatalf("unread %d", n)
	}
	// The position of a deleted part stays used.
	if _, code := e.send(t, e.a, e.ch, part(g, 0, 3)); code != "group_position_taken" {
		t.Fatalf("reused position: %q", code)
	}
	remove(e.a, p2, true)
	got := []string{deleted(), deleted()}
	if !slices.Equal(got, []string{p1, p2}) || len(e.messages(t)) != 0 {
		t.Fatalf("deleted %v", got)
	}
}

func TestGroups_ModeratorRemovesTheGroup(t *testing.T) {
	t.Parallel()
	e := newGroupEnv(t, "gm")
	// alice owns the chat; bob sends and alice reports and closes.
	for _, whole := range []bool{false, true} {
		g := map[bool]string{false: "group-report-one", true: "group-report-all"}[whole]
		var first string
		for pos := range 2 {
			p, code := e.send(t, e.b, e.ch, part(g, pos, 2))
			if code != "" {
				t.Fatal(code)
			}
			if pos == 0 {
				first = p["id"].(string)
			}
		}
		resp := mustDo(t, newJSONReq(t, http.MethodPost, e.srv.URL+"/api/reports", e.tokA,
			jsonBody(t, map[string]any{"kind": "message", "channel_id": e.ch, "message_id": first, "reason": "spam"})))
		var made struct {
			ID string `json:"id"`
		}
		decodeJSON(t, resp, &made)
		closed := mustDo(t, newJSONReq(t, http.MethodPost, e.srv.URL+"/api/reports/"+made.ID+"/close", e.tokA,
			jsonBody(t, map[string]any{"action": "delete_message", "group": whole})))
		wantStatus(t, closed, http.StatusOK)
		parts, err := e.st.GroupMessages(e.ch, g)
		if err != nil || len(parts) != map[bool]int{false: 1, true: 0}[whole] {
			t.Fatalf("group %v: %d parts left %v", whole, len(parts), err)
		}
	}
}

func TestGroups_SlowModeCountsAGroupOnce(t *testing.T) {
	t.Parallel()
	e := newGroupEnv(t, "gs")
	ch, err := e.st.GetChannel(e.ch)
	if err != nil {
		t.Fatal(err)
	}
	ch.SlowModeSeconds = 60
	if err := e.st.UpdateChannel(ch); err != nil {
		t.Fatal(err)
	}
	for pos := range models.MaxGroupSize {
		if _, code := e.send(t, e.b, e.ch, part("group-slow-1", pos, 10)); code != "" {
			t.Fatalf("part %d: %s", pos, code)
		}
	}
	if _, code := e.send(t, e.b, e.ch, part("group-slow-1", 10, 10)); code != "group_invalid" {
		t.Fatalf("an eleventh file: %q", code)
	}
	p, code := e.send(t, e.b, e.ch, part("group-slow-2", 0, 2))
	if code != "slow_mode" || p["group_id"] != "group-slow-2" || p["retry_after_ms"] == nil {
		t.Fatalf("second group: %q %v", code, p)
	}
	if parts, _ := e.st.GroupMessages(e.ch, "group-slow-2"); len(parts) != 0 {
		t.Fatal("a refused group was stored")
	}
}

func TestGroups_OnePush(t *testing.T) {
	t.Parallel()
	rig := newPushRig(t)
	tokA := registerAndLogin(t, rig.srv, "gpush_alice", "Password123!")
	tokB := registerAndLogin(t, rig.srv, "gpush_bob", "Password123!")
	alice, bob := getUser(t, rig.srv, tokA), getUser(t, rig.srv, tokB)
	ch := createGroupChannel(t, rig.srv, tokA, "pushgroups", bob.ID)
	if code, _ := pushSubscribe(t, rig.srv.URL, tokB, webPushBody(t, "https://push.example.org/gbob")); code != http.StatusOK {
		t.Fatalf("subscribe = %d", code)
	}
	sender := &pushRecordingSender{}
	// A tiny window, so only the group rule stands between the parts and more pushes.
	disp := push.New(push.Options{Storage: rig.store, Sender: sender, Online: func(string) bool { return false }, Window: time.Millisecond})
	defer disp.Close()
	send := func(group string, pos int, change func(*models.Message)) {
		time.Sleep(20 * time.Millisecond)
		m := &models.Message{ID: store.NewMessageID(), ChannelID: ch, SenderID: alice.ID, Type: models.MessageTypeFile,
			GroupID: group, GroupPos: &pos, GroupSize: 4, SentAt: time.Now().UTC()}
		if change != nil {
			change(m)
		}
		if _, err := rig.store.SaveGroupMessage(nil, nil, m); err != nil {
			t.Fatal(err)
		}
		disp.MessageCreated(m)
		disp.Wait()
	}
	want := func(what string, n int) {
		t.Helper()
		time.Sleep(30 * time.Millisecond)
		disp.Wait()
		if got := len(sender.snapshot()); got != n {
			t.Fatalf("%s: %d pushes, want %d", what, got, n)
		}
	}
	send("group-push-1", 1, nil)
	send("group-push-1", 0, nil)
	want("two parts", 1)
	if _, err := rig.store.MarkChannelRead(bob.ID, ch); err != nil {
		t.Fatal(err)
	}
	send("group-push-1", 2, nil)
	want("a retry after reading", 2)

	// Muted: the parts without the mention wake nobody, the caption that arrives last does.
	until := time.Now().Add(time.Hour)
	uc, err := rig.store.GetUserChannel(bob.ID, ch)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := rig.store.UpdateChannelPrefs(bob.ID, ch, store.ChannelPrefsPatch{SetMute: true, MutedUntil: until}); err != nil {
		t.Fatalf("mute %v: %v", uc.UserID, err)
	}
	send("group-push-2", 1, nil)
	want("muted", 2)
	mention := func(m *models.Message) { m.Mentions = []string{bob.ID} }
	send("group-push-2", 0, mention)
	send("group-push-2", 2, mention)
	want("mentioned", 3)
}

// The checks are one transaction each, so two servers that receive parts at the same instant agree.
func TestGroups_ConcurrentAcrossNodes(t *testing.T) {
	t.Parallel()
	c := newTestCluster(t, "webrtc")
	tokA, _ := c.user(t, "gc_alice", c.a)
	tokB, bobID := c.user(t, "gc_bob", c.b)
	ch := createGroupChannel(t, c.a.srv, tokA, "groups", bobID)
	one, two, bob := c.a.connect(t, tokA), c.b.connect(t, tokA), c.b.connect(t, tokB)

	body := func(group string, pos int, mark string) map[string]any {
		m := part(group, pos, 2)
		m["channel_id"], m["type"], m["compression"] = ch, "file", "none"
		m["ciphertext"], m["nonce"], m["mentions"] = []byte(mark), []byte("123456789012"), []string{bobID}
		return m
	}
	both := func(a, b map[string]any) {
		var wg sync.WaitGroup
		for cl, m := range map[*client]map[string]any{one: a, two: b} {
			wg.Go(func() { cl.send("message", m) })
		}
		wg.Wait()
	}
	count := func(group string) int {
		parts, err := c.store.GroupMessages(ch, group)
		if err != nil {
			t.Fatal(err)
		}
		return len(parts)
	}

	for i := range 5 {
		group := "group-node-" + store.NewMessageID()
		both(body(group, 0, "a"), body(group, 1, "b"))
		eventually(t, "both parts", func() bool { return count(group) == 2 })
		eventually(t, "one unread and one mention per group", func() bool {
			uc, err := c.store.GetUserChannel(bobID, ch)
			return err == nil && uc.UnreadMentions == i+1 && unreadOf(t, c.store, bobID, ch) == i+1
		})
	}
	bob.waitFor("message", "group-node-")

	group := "group-same-position"
	one.forget()
	two.forget()
	both(body(group, 0, "a"), body(group, 0, "b"))
	eventually(t, "one refusal", func() bool {
		_, x := one.find("message_error", "group_position_taken")
		_, y := two.find("message_error", "group_position_taken")
		return x != y
	})
	if n := count(group); n != 1 {
		t.Fatalf("%d messages hold one position", n)
	}

	// The notice is given once, whoever asks first.
	msg := &models.Message{ChannelID: ch, GroupID: group, SentAt: time.Now()}
	var mu sync.Mutex
	var firsts int
	var wg sync.WaitGroup
	for range 8 {
		wg.Go(func() {
			if c.store.ClaimGroupNotice(bobID, msg) {
				mu.Lock()
				firsts++
				mu.Unlock()
			}
		})
	}
	wg.Wait()
	if firsts != 1 {
		t.Fatalf("%d pushes claimed", firsts)
	}
}

func TestGroups_ChannelDeletionForgetsThem(t *testing.T) {
	t.Parallel()
	e := newGroupEnv(t, "gx")
	e.stored(t, "group-gone-1", 0, 2)
	if err := e.st.DeleteChannel(e.ch); err != nil {
		t.Fatal(err)
	}
	// The sender may use the id again: nothing of the group is left.
	other := createGroupChannel(t, e.srv, e.tokA, "next", e.bob.ID)
	if _, code := e.send(t, e.a, other, part("group-gone-1", 0, 2)); code != "" {
		t.Fatalf("id still taken: %s", code)
	}
	m := &models.Message{ID: store.NewMessageID(), ChannelID: e.ch, SenderID: e.alice.ID, GroupID: "group-gone-1",
		GroupPos: new(int), GroupSize: 2, SentAt: time.Now()}
	if _, err := e.st.SaveGroupMessage(nil, nil, m); !errors.Is(err, db.ErrGroupOwner) {
		t.Fatalf("err = %v", err)
	}
}

func TestGroups_Capability(t *testing.T) {
	t.Parallel()
	e, cleanup := newSchedEnv(t, "gk")
	defer cleanup()
	resp := mustDo(t, newJSONReq(t, http.MethodGet, e.srv.URL+"/api/version", "", nil))
	var v api.VersionResponse
	decodeJSON(t, resp, &v)
	if !slices.Contains(v.Capabilities, "message_groups") {
		t.Fatalf("capabilities %v", v.Capabilities)
	}
}

func TestGroups_ReachTheOtherServer(t *testing.T) {
	t.Parallel()
	a, b := fedPair(t)
	alice, bob := a.user("alice"), b.user("bob")
	chA := alice.openDM(bob)

	var sent []string
	for pos := range 2 {
		fileID := uploadFile(t, a.web, alice.token, chA.ID, "content")
		nonce, ct := a.seal(chA.ID, `{"file_id":"`+fileID+`","name":"report.txt","size":7}`)
		alice.ws.forget()
		m := part("group-federated", pos, 2)
		m["channel_id"], m["type"], m["ciphertext"], m["nonce"], m["compression"] = chA.ID, "file", ct, nonce, "none"
		alice.ws.send("message", m)
		var got models.Message
		if err := json.Unmarshal(alice.ws.waitFor("message", `"group_pos"`).Payload, &got); err != nil {
			t.Fatal(err)
		}
		sent = append(sent, got.ID)
	}
	bob.ws.waitFor("message", sent[1])
	chB := bob.remoteChannel(alice)
	parts, err := b.st.GroupMessages(chB.ID, "group-federated")
	if err != nil || !slices.Equal(msgIDs(parts), sent) || *parts[1].GroupPos != 1 || parts[1].GroupSize != 2 {
		t.Fatalf("on the other server: %v %v", msgIDs(parts), err)
	}
	if n := unreadOf(t, b.st, bob.id, chB.ID); n != 1 {
		t.Fatalf("unread on the other server: %d", n)
	}
}

func TestGroups_EmailCountsOne(t *testing.T) {
	t.Parallel()
	e := newEmailEnv(t)
	e.switchOn(t)
	e.addAddress(t, e.member, "me@example.com")
	dm := e.channel(t, "")
	before := len(e.smtp.sent())
	for pos := range 3 {
		e.message(t, dm, e.ownerID, func(m *models.Message) {
			m.Type, m.GroupID, m.GroupPos, m.GroupSize = models.MessageTypeFile, "group-mailed", &pos, 3
		})
	}
	if n := e.pass(2 * time.Hour); n != 1 {
		t.Fatalf("sent %d", n)
	}
	header, _, _ := parts(t, e.smtp.sent()[before].data)
	if got := header.Get("Subject"); got != "You have 1 unread message" {
		t.Fatalf("subject %q", got)
	}
}
