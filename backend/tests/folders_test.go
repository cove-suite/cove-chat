package tests

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"cove/backend/internal/api"
	"cove/backend/internal/apistd"
	"cove/backend/internal/crypto"
	"cove/backend/internal/models"
)

func folder(id, name string, chats ...string) models.Folder {
	return models.Folder{ID: id, Name: name, Icon: "star", ChannelIDs: chats}
}

func putFoldersRaw(t *testing.T, srv *httptest.Server, tok string, body any) (int, []byte) {
	t.Helper()
	resp := mustDo(t, newJSONReq(t, http.MethodPut, srv.URL+"/api/me/folders", tok, jsonBody(t, body)))
	defer resp.Body.Close()
	raw, err := io.ReadAll(resp.Body)
	if err != nil {
		t.Fatal(err)
	}
	return resp.StatusCode, raw
}

func putFolders(t *testing.T, srv *httptest.Server, tok string, version int64, folders ...models.Folder) models.FolderState {
	t.Helper()
	if folders == nil {
		folders = []models.Folder{}
	}
	code, raw := putFoldersRaw(t, srv, tok, api.PutFoldersRequest{Version: version, Folders: folders})
	if code != http.StatusOK {
		t.Fatalf("put folders = %d %s", code, raw)
	}
	var st models.FolderState
	mustUnmarshal(t, raw, &st)
	return st
}

func getFolders(t *testing.T, srv *httptest.Server, tok string) models.FolderState {
	t.Helper()
	resp := mustDo(t, newJSONReq(t, http.MethodGet, srv.URL+"/api/me/folders", tok, nil))
	wantStatus(t, resp, http.StatusOK)
	var st models.FolderState
	decodeJSON(t, resp, &st)
	return st
}

func TestFolders_SaveValidateAndKeepPrivate(t *testing.T) {
	t.Parallel()
	e, cleanup := newSchedEnv(t, "fv")
	defer cleanup()
	if !slices.Contains(apistd.Capabilities(true), apistd.CapChatFolders) {
		t.Fatal("chat_folders is not advertised")
	}

	resp := mustDo(t, newJSONReq(t, http.MethodGet, e.srv.URL+"/api/me/folders", e.tokA, nil))
	wantStatus(t, resp, http.StatusOK)
	raw, _ := io.ReadAll(resp.Body)
	resp.Body.Close()
	if got := strings.TrimSpace(string(raw)); got != `{"version":0,"folders":[]}` {
		t.Fatalf("empty state = %s", got)
	}

	// Trimmed name, generated id, repeated and unknown chats left out, empty list as [] and not null.
	name := strings.Repeat("é", 24)
	st := putFolders(t, e.srv, e.tokA, 0,
		models.Folder{Name: "  " + name + "  ", Icon: "bot", ChannelIDs: []string{e.ch, e.ch, "nope"}},
		folder("two", "Empty"))
	if st.Version != 1 || len(st.Folders) != 2 || st.Folders[0].Name != name || st.Folders[0].ID == "" ||
		!slices.Equal(st.Folders[0].ChannelIDs, []string{e.ch}) || st.Folders[1].ChannelIDs == nil {
		t.Fatalf("saved = %+v", st)
	}
	if got := getFolders(t, e.srv, e.tokA); got.Version != 1 || len(got.Folders) != 2 || got.Folders[1].ID != "two" {
		t.Fatalf("read back = %+v", got)
	}

	// A chat of somebody else's is as unknown as one that does not exist; bob sees none of alice's folders.
	secret := createGroupChannel(t, e.srv, e.tokA, "alone")
	if got := getFolders(t, e.srv, e.tokB); got.Version != 0 || len(got.Folders) != 0 {
		t.Fatalf("bob sees %+v", got)
	}
	if got := putFolders(t, e.srv, e.tokB, 0, folder("b", "Bob", secret, e.ch)); !slices.Equal(got.Folders[0].ChannelIDs, []string{e.ch}) {
		t.Fatalf("bob's folder = %+v", got)
	}
	if got := getFolders(t, e.srv, e.tokA); got.Version != 1 || len(got.Folders) != 2 {
		t.Fatalf("bob's write reached alice: %+v", got)
	}

	// A stale write answers 409 with the current state and changes nothing.
	code, body := putFoldersRaw(t, e.srv, e.tokA, api.PutFoldersRequest{Version: 0, Folders: []models.Folder{}})
	var conflict api.FoldersConflictResponse
	mustUnmarshal(t, body, &conflict)
	if code != http.StatusConflict || conflict.Code != "conflict" || conflict.Version != 1 || len(conflict.Folders) != 2 {
		t.Fatalf("stale = %d %s", code, body)
	}

	many := func(n int) []models.Folder {
		out := make([]models.Folder, n)
		for i := range out {
			out[i] = folder("", "f")
		}
		return out
	}
	chats := make([]string, models.MaxFolderChats+1)
	for i := range chats {
		chats[i] = "c" + strings.Repeat("x", i)
	}
	for label, folders := range map[string][]models.Folder{
		"21 folders":      many(21),
		"201 chats":       {folder("a", "a", chats...)},
		"empty name":      {folder("a", "   ")},
		"25 characters":   {folder("a", strings.Repeat("é", 25))},
		"unknown icon":    {{ID: "a", Name: "a", Icon: "rocket"}},
		"repeated id":     {folder("a", "a"), folder("a", "b")},
		"id too long":     {folder(strings.Repeat("i", 65), "a")},
		"missing folders": nil,
	} {
		if code, body := putFoldersRaw(t, e.srv, e.tokA, map[string]any{"version": 1, "folders": folders}); code != http.StatusBadRequest {
			t.Errorf("%s = %d %s, want 400", label, code, body)
		}
	}
	if st := putFolders(t, e.srv, e.tokA, 1, many(models.MaxFolders)...); len(st.Folders) != models.MaxFolders {
		t.Fatalf("20 folders = %+v", st)
	}
	putFolders(t, e.srv, e.tokA, 2, folder("a", "a", chats[:models.MaxFolderChats]...))

	// Deleting the account removes them (bob: the owner cannot delete theirs).
	resp = mustDo(t, newJSONReq(t, http.MethodDelete, e.srv.URL+"/api/users/me", e.tokB, jsonBody(t, api.DeleteAccountRequest{Password: "Password123!"})))
	if resp.StatusCode >= 300 {
		t.Fatalf("delete account = %d", resp.StatusCode)
	}
	resp.Body.Close()
	got, err := e.st.GetFolders(e.bob.ID, crypto.DeriveKEK("whisper-test-kek"))
	if err != nil || got.Version != 0 || len(got.Folders) != 0 {
		t.Fatalf("folders after account delete = %+v, %v", got, err)
	}
}

func TestFolders_ParallelWritesOfOneVersion(t *testing.T) {
	t.Parallel()
	e, cleanup := newSchedEnv(t, "fp")
	defer cleanup()
	for version := int64(0); version < 8; version++ {
		var wg sync.WaitGroup
		codes := make([]int, 2)
		bodies := make([][]byte, 2)
		for i, name := range []string{"first", "second"} {
			wg.Add(1)
			go func() {
				defer wg.Done()
				codes[i], bodies[i] = putFoldersRaw(t, e.srv, e.tokA, api.PutFoldersRequest{Version: version, Folders: []models.Folder{folder("x", name)}})
			}()
		}
		wg.Wait()
		win, lose := 0, 1
		if codes[0] == http.StatusConflict {
			win, lose = 1, 0
		}
		if codes[win] != http.StatusOK || codes[lose] != http.StatusConflict {
			t.Fatalf("version %d: statuses = %v %s %s", version, codes, bodies[0], bodies[1])
		}
		var won, lost models.FolderState
		mustUnmarshal(t, bodies[win], &won)
		mustUnmarshal(t, bodies[lose], &lost)
		if won.Version != version+1 || lost.Version != won.Version || lost.Folders[0].Name != won.Folders[0].Name {
			t.Fatalf("version %d: winner %+v, loser got %+v", version, won, lost)
		}
	}
}

func TestFolders_LeftRemovedAndDeletedChatsDropOut(t *testing.T) {
	t.Parallel()
	e, cleanup := newSchedEnv(t, "fl")
	defer cleanup()
	left := createGroupChannel(t, e.srv, e.tokA, "left", e.bob.ID)
	removed := createGroupChannel(t, e.srv, e.tokA, "removed", e.bob.ID)
	deleted := createGroupChannel(t, e.srv, e.tokA, "deleted", e.bob.ID)
	putFolders(t, e.srv, e.tokB, 0, folder("f", "All", e.ch, left, removed, deleted))

	for _, r := range []struct{ tok, path string }{
		{e.tokB, "/api/channels/" + left + "/members/" + e.bob.ID},
		{e.tokA, "/api/channels/" + removed + "/members/" + e.bob.ID},
		{e.tokA, "/api/channels/" + deleted},
	} {
		resp := mustDo(t, newJSONReq(t, http.MethodDelete, e.srv.URL+r.path, r.tok, nil))
		if resp.StatusCode >= 300 {
			t.Fatalf("DELETE %s = %d", r.path, resp.StatusCode)
		}
		resp.Body.Close()
	}
	for range 2 {
		got := getFolders(t, e.srv, e.tokB)
		if got.Version != 1 || !slices.Equal(got.Folders[0].ChannelIDs, []string{e.ch}) {
			t.Fatalf("after leaving = %+v (the read must not write)", got)
		}
	}
}

// wantFoldersEvent checks the version and the only folder name of a folders_update payload.
func wantFoldersEvent(t *testing.T, raw json.RawMessage, version int64, name string) {
	t.Helper()
	var st models.FolderState
	mustUnmarshal(t, raw, &st)
	if st.Version != version || len(st.Folders) != 1 || st.Folders[0].Name != name {
		t.Fatalf("folders_update = %s", raw)
	}
}

func TestFolders_EventsReachOnlyTheOwnerOnEveryNode(t *testing.T) {
	t.Parallel()
	c := newTestCluster(t, "webrtc")
	alice := registerAndLogin(t, c.a.srv, "fc_alice", "Password123!")
	bob := registerAndLogin(t, c.a.srv, "fc_bob", "Password123!")
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	here, there, other := wsDial(t, ctx, c.a.srv, alice), wsDial(t, ctx, c.b.srv, alice), wsDial(t, ctx, c.b.srv, bob)
	wsSync(t, ctx, here)
	wsSync(t, ctx, there)
	wsSync(t, ctx, other)

	putFolders(t, c.a.srv, alice, 0, folder("w", "Work"))
	wantFoldersEvent(t, userRead(t, here, "folders_update"), 1, "Work")
	wantFoldersEvent(t, userRead(t, there, "folders_update"), 1, "Work")
	wsNoEvent(t, other, "folders_update", 500*time.Millisecond)
}

func TestMarkUnread_MarkAndClear(t *testing.T) {
	t.Parallel()
	e, cleanup := newSchedEnv(t, "mu")
	defer cleanup()
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	a, a2, cb := wsDial(t, ctx, e.srv, e.tokA), wsDial(t, ctx, e.srv, e.tokA), wsDial(t, ctx, e.srv, e.tokB)
	wsSync(t, ctx, a)
	wsSync(t, ctx, a2)
	wsSync(t, ctx, cb)

	before := listedChannel(t, e.srv, e.tokA, e.ch)
	code, p := patchPrefs(t, e.srv, e.tokA, e.ch, map[string]any{"marked_unread": true})
	if code != http.StatusOK || !p.MarkedUnread {
		t.Fatalf("mark = %d %+v", code, p)
	}
	var ev models.ChannelPrefs
	mustUnmarshal(t, userRead(t, a2, "channel_prefs"), &ev)
	if ev.ChannelID != e.ch || !ev.MarkedUnread {
		t.Fatalf("channel_prefs = %+v", ev)
	}
	after := listedChannel(t, e.srv, e.tokA, e.ch)
	if !after.MarkedUnread || after.UnreadCount != before.UnreadCount || after.UnreadMentions != before.UnreadMentions ||
		(after.LastReadAt == nil) != (before.LastReadAt == nil) || (after.LastReadAt != nil && !after.LastReadAt.Equal(*before.LastReadAt)) {
		t.Fatalf("marking changed more than the mark: before %+v after %+v", before, after)
	}
	if listedChannel(t, e.srv, e.tokB, e.ch).MarkedUnread {
		t.Fatal("bob sees alice's mark")
	}
	// Nobody else hears about it, and no receipt is sent.
	for _, m := range wsSync(t, ctx, cb) {
		if m.Type == "read_update" || m.Type == "channel_prefs" {
			t.Fatalf("bob got %s %s", m.Type, m.Payload)
		}
	}

	// A read receipt clears it and tells the other devices.
	wsSend(t, ctx, a, "read_receipt", map[string]any{"channel_id": e.ch})
	mustUnmarshal(t, userRead(t, a2, "channel_prefs"), &ev)
	if ev.MarkedUnread {
		t.Fatalf("after read receipt = %+v", ev)
	}
	got := listedChannel(t, e.srv, e.tokA, e.ch)
	if got.MarkedUnread || got.LastReadAt == nil {
		t.Fatalf("list after read = %+v", got)
	}

	// Unmarking by hand, and members only.
	patchPrefs(t, e.srv, e.tokA, e.ch, map[string]any{"marked_unread": true})
	if code, p := patchPrefs(t, e.srv, e.tokA, e.ch, map[string]any{"marked_unread": false}); code != http.StatusOK || p.MarkedUnread {
		t.Fatalf("unmark = %d %+v", code, p)
	}
	eve := registerAndLogin(t, e.srv, "mu_eve", "Password123!")
	if code, _ := patchPrefs(t, e.srv, eve, e.ch, map[string]any{"marked_unread": true}); code != http.StatusNotFound {
		t.Fatalf("outsider mark = %d, want 404", code)
	}
}
