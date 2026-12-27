package tests

import (
	"context"
	"encoding/json"
	"net/http"
	"testing"
	"time"

	"cove/backend/internal/botrt"
	"cove/backend/internal/bots"
)

// startBot opens the member's DM with a public bot and returns its id.
func (e *botEnv) startBot(t *testing.T, botID, token string) string {
	t.Helper()
	resp := e.do(t, "POST", "/api/bots/"+botID+"/start", token, nil)
	if resp.StatusCode != http.StatusOK {
		wantStatus(t, resp, http.StatusCreated)
	}
	var s struct {
		ChannelID string `json:"channel_id"`
	}
	readJSON(t, resp, &s)
	return s.ChannelID
}

func (e *botEnv) block(t *testing.T, token, userID, action string) {
	t.Helper()
	wantStatus(t, e.do(t, "PUT", "/api/users/"+userID+"/relationship", token, map[string]any{"action": action}), http.StatusOK)
}

func TestBotDelete_DirectChatStaysWithDeletedAccount(t *testing.T) {
	t.Parallel()
	e := newBotEnv(t)
	wsURL := e.withHub(t)
	b := e.createBot(t, e.admin, "goner", map[string]any{"public": true})
	ch := e.channel(t, "room")
	e.install(t, ch, b.ID)
	dm := e.startBot(t, b.ID, e.member)
	wantStatus(t, e.asBot(t, "POST", "/api/bots/me/channels/"+dm+"/messages", b.Token, map[string]any{"text": "hi"}), http.StatusCreated)
	wantStatus(t, e.asBot(t, "PUT", "/api/bots/me/channels/"+dm+"/keyboard", b.Token, map[string]any{"rows": [][]map[string]any{{{"label": "a", "custom_id": "a"}}}}), http.StatusOK)

	user := dialUser(t, wsURL, e.member)
	wantStatus(t, e.do(t, "DELETE", "/api/bots/"+b.ID, e.admin, nil), http.StatusOK)

	// The person's open client hears that the other side of the chat is gone.
	for {
		var ev struct {
			Type      string `json:"type"`
			ChannelID string `json:"channel_id"`
			UserID    string `json:"user_id"`
		}
		if err := json.Unmarshal(userRead(t, user, "channel_update"), &ev); err != nil {
			t.Fatal(err)
		}
		if ev.Type == "account_deleted" && ev.ChannelID == dm && ev.UserID == b.ID {
			break
		}
	}

	u, err := e.store.GetUser(b.ID)
	if err != nil || u.Username != "Deleted Account" || u.Status != "deleted" || !u.IsBot() || u.OwnerID != "" || u.Verified {
		t.Fatalf("tombstone = %+v, %v", u, err)
	}
	if members, _ := e.store.GetChannelMembers(dm); len(members) != 2 {
		t.Fatalf("the DM has %d members, want 2", len(members))
	}
	if members, _ := e.store.GetChannelMembers(ch); len(members) != 3 {
		t.Fatalf("the group has %d members, want the 3 people", len(members))
	}
	if _, err := e.store.GetKeyboard(dm, b.ID); err == nil {
		t.Fatal("the DM keyboard must be gone")
	}
	if n := e.messageCount(t, dm, e.member); n != 1 {
		t.Fatalf("history = %d messages, want 1", n)
	}
	// Nothing treats the record as a live bot.
	wantStatus(t, e.asBot(t, "GET", "/api/bots/me", b.Token, nil), http.StatusUnauthorized)
	wantStatus(t, e.do(t, "POST", "/api/bots/"+b.ID+"/start", e.member, nil), http.StatusNotFound)
	if e.searchHas(t, e.member, "Deleted Account") {
		t.Fatal("a deleted bot must not be found by search")
	}
	// A person cannot write into it, and is told why.
	userSend(t, user, "message", e.sealed(t, dm, "anyone there?"))
	var refused struct {
		Code string `json:"code"`
	}
	if err := json.Unmarshal(userRead(t, user, "message_error"), &refused); err != nil || refused.Code != "account_deleted" {
		t.Fatalf("refusal = %+v, %v", refused, err)
	}
	// The username is free at once, twice over, and the old chat can be removed.
	again := e.createBot(t, e.admin, "goner", map[string]any{"public": true})
	e.startBot(t, again.ID, e.member)
	wantStatus(t, e.do(t, "DELETE", "/api/bots/"+again.ID, e.admin, nil), http.StatusOK)
	e.createBot(t, e.admin, "goner", nil)
	wantStatus(t, e.do(t, "DELETE", "/api/channels/"+dm+"?for_both=true", e.member, nil), http.StatusOK)
}

func TestBotDelete_NeverInAChatLeavesNothing(t *testing.T) {
	t.Parallel()
	e := newBotEnv(t)
	b := e.createBot(t, e.admin, "unused", nil)
	wantStatus(t, e.do(t, "DELETE", "/api/bots/"+b.ID, e.admin, nil), http.StatusOK)
	if u, err := e.store.GetUser(b.ID); err == nil {
		t.Fatalf("a bot nobody met leaves no record, got %+v", u)
	}
}

func TestBotBlock_EveryPathIsClosedAndReopens(t *testing.T) {
	t.Parallel()
	e := newBotEnv(t)
	wsURL := e.withHub(t)
	gw := e.gatewayServer(t)
	b := e.createBot(t, e.admin, "pest", map[string]any{"public": true})
	room := e.channel(t, "room")
	e.install(t, room, b.ID)
	dm := e.startBot(t, b.ID, e.member)
	memberID := e.userID(t, "member")
	base := "/api/bots/me/channels/" + dm
	resp := e.asBot(t, "POST", base+"/messages", b.Token, map[string]any{"text": "hi"})
	wantStatus(t, resp, http.StatusCreated)
	var mine struct {
		ID string `json:"id"`
	}
	readJSON(t, resp, &mine)

	user := dialUser(t, wsURL, e.member)
	userSend(t, user, "message", e.sealed(t, dm, "before the block"))
	var sent struct {
		ID       string `json:"id"`
		SenderID string `json:"sender_id"`
	}
	for sent.SenderID != memberID {
		if err := json.Unmarshal(userRead(t, user, "message"), &sent); err != nil {
			t.Fatal(err)
		}
	}
	e.block(t, e.member, b.ID, "block")
	conn := mustDialGateway(t, gw, b.Token)
	defer conn.CloseNow()

	// The bot: no writing, editing, deleting, keyboard or opening the chat.
	wantStatus(t, e.asBot(t, "POST", base+"/messages", b.Token, map[string]any{"text": "x"}), http.StatusForbidden)
	wantStatus(t, e.asBot(t, "PATCH", base+"/messages/"+mine.ID, b.Token, map[string]any{"text": "x"}), http.StatusForbidden)
	wantStatus(t, e.asBot(t, "DELETE", base+"/messages/"+mine.ID, b.Token, nil), http.StatusForbidden)
	wantStatus(t, e.asBot(t, "PUT", base+"/keyboard", b.Token, map[string]any{"rows": [][]map[string]any{{{"label": "a", "custom_id": "a"}}}}), http.StatusForbidden)
	wantStatus(t, e.asBot(t, "POST", "/api/bots/me/dm", b.Token, map[string]any{"user_id": memberID}), http.StatusForbidden)
	// Uploaded code and rules bots act through the same Actions.
	actions := &botrt.Actions{Store: e.store, KEK: e.handler.KEK}
	if _, err := actions.Send(b.ID, dm, "x", "", ""); err == nil {
		t.Fatal("actions: send must be refused")
	}
	if err := actions.Edit(b.ID, dm, mine.ID, "x", ""); err == nil {
		t.Fatal("actions: edit must be refused")
	}
	if err := actions.Delete(b.ID, dm, mine.ID); err == nil {
		t.Fatal("actions: delete must be refused")
	}
	if err := actions.React(b.ID, dm, sent.ID, "👍", true); err == nil {
		t.Fatal("actions: react must be refused")
	}
	if err := actions.Pin(b.ID, dm, sent.ID, true); err == nil {
		t.Fatal("actions: pin must be refused")
	}
	if !e.store.BotBlockedInChat(dm) || e.store.BotBlockedInChat(room) {
		t.Fatal("only the direct chat is blocked")
	}
	// The group is unaffected.
	wantStatus(t, e.asBot(t, "POST", "/api/bots/me/channels/"+room+"/messages", b.Token, map[string]any{"text": "still here"}), http.StatusCreated)

	// The person: cannot write, edit or start it.
	refusedWith := func(want string) {
		t.Helper()
		var refused struct {
			Code string `json:"code"`
		}
		if err := json.Unmarshal(userRead(t, user, "message_error"), &refused); err != nil || refused.Code != want {
			t.Fatalf("refusal = %+v, %v; want %s", refused, err, want)
		}
	}
	userSend(t, user, "message", e.sealed(t, dm, "while blocked"))
	refusedWith("bot_blocked")
	edit := e.sealed(t, dm, "edited while blocked")
	edit["message_id"] = sent.ID
	userSend(t, user, "message_edit", edit)
	refusedWith("bot_blocked")
	wantStatus(t, e.do(t, "POST", "/api/bots/"+b.ID+"/start", e.member, nil), http.StatusForbidden)
	// Removing the chat for themselves, then asking for a new one, is refused too once it is gone for both.
	wantStatus(t, e.do(t, "DELETE", "/api/channels/"+dm, e.member, nil), http.StatusOK)
	if ids := e.listedDMs(t, e.member); len(ids) != 0 {
		t.Fatalf("the removed chat is still listed: %v", ids)
	}
	wantStatus(t, e.asBot(t, "POST", base+"/messages", b.Token, map[string]any{"text": "x"}), http.StatusForbidden)

	// Deleting their own earlier message stays possible, and the bot is not told (the next event it gets is the
	// start after unblocking).
	userSend(t, user, "message_delete", map[string]any{"channel_id": dm, "message_id": sent.ID})
	userRead(t, user, "message_delete")

	e.block(t, e.member, b.ID, "unblock")
	if got := e.startBot(t, b.ID, e.member); got != dm {
		t.Fatalf("starting again gives %q, want the old chat %q", got, dm)
	}
	if ids := e.listedDMs(t, e.member); len(ids) != 1 || ids[0] != dm {
		t.Fatalf("starting again brings the chat back, got %v", ids)
	}
	for {
		var ev struct {
			Type string `json:"type"`
		}
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		_, data, err := conn.Read(ctx)
		cancel()
		if err != nil || json.Unmarshal(data, &ev) != nil {
			t.Fatalf("waiting for the start event: %v", err)
		}
		if ev.Type == bots.EventMessageDelete || ev.Type == bots.EventMessageUpdate {
			t.Fatalf("the bot heard %s from a chat that blocked it", ev.Type)
		}
		if ev.Type == bots.EventBotStart {
			break
		}
	}
	wantStatus(t, e.asBot(t, "POST", base+"/messages", b.Token, map[string]any{"text": "welcome back"}), http.StatusCreated)
	if _, err := actions.Send(b.ID, dm, "and from code", "", ""); err != nil {
		t.Fatalf("after unblocking: %v", err)
	}

	// Removed for both, the bot cannot reach the chat at all, and a blocked bot cannot be given a new one.
	wantStatus(t, e.do(t, "DELETE", "/api/channels/"+dm+"?for_both=true", e.member, nil), http.StatusOK)
	wantStatus(t, e.asBot(t, "POST", base+"/messages", b.Token, map[string]any{"text": "x"}), http.StatusNotFound)
	e.block(t, e.member, b.ID, "block")
	wantStatus(t, e.do(t, "POST", "/api/channels", e.member, map[string]any{"members": []string{b.ID}}), http.StatusForbidden)
}
