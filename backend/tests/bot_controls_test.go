package tests

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"cove/backend/internal/botpkg"
	"cove/backend/internal/bots"
	"cove/backend/internal/config"
	"cove/backend/internal/models"
)

var (
	ctlOnce sync.Once
	ctlWasm []byte
	ctlErr  error
)

// controlsPackage is a code bot with restricted commands, built from the sandbox test guest.
func controlsPackage(t *testing.T, version string) []byte {
	t.Helper()
	ctlOnce.Do(func() {
		dir, _ := filepath.Abs("../internal/botrt/testdata/guest")
		ctlWasm, ctlErr = botpkg.BuildWasm(context.Background(), dir)
	})
	if ctlErr != nil {
		t.Fatal(ctlErr)
	}
	manifest := `{"schema":1,"id":"test.controls","name":"Controls","version":"` + version + `","description":"Test.","author":"Test",
		"kind":"wasm","username":"controls_bot",
		"permissions":{"events":["commands","messages"],"actions":["send_message"],"storage":{"max_kb":64}},
		"limits":{"calls_per_minute":30},
		"commands":[{"name":"say","description":"Say","access":"bot_admins","options":[{"name":"args","description":"Text","type":"string"}]},
			{"name":"whoami","description":"Who"},
			{"name":"member","description":"Member","access":"chat_admins"}]}`
	data, err := botpkg.Pack(map[string][]byte{botpkg.FileManifest: []byte(manifest), botpkg.FileWasm: ctlWasm}, nil)
	if err != nil {
		t.Fatal(err)
	}
	return data
}

func (e *pkgEnv) installControls(t *testing.T, ch string) string {
	t.Helper()
	file := controlsPackage(t, "1.0.0")
	resp := e.installPkg(t, e.owner, file, e.inspect(t, e.owner, file), ch)
	wantStatus(t, resp, http.StatusCreated)
	var item struct {
		BotID string `json:"bot_id"`
	}
	readJSON(t, resp, &item)
	return item.BotID
}

type limitsItem struct {
	Limits        models.BotLimits        `json:"limits"`
	LimitOverride models.BotLimitOverride `json:"limit_override"`
	PackageLimits models.BotLimits        `json:"package_limits"`
}

func (e *pkgEnv) patchLimits(t *testing.T, token, bot string, limits map[string]any, status int) (limitsItem, string) {
	t.Helper()
	resp := e.do(t, "PATCH", "/api/admin/bot-packages/"+bot, token, map[string]any{"limits": limits, "password": testPassword})
	wantStatus(t, resp, status)
	raw, _ := io.ReadAll(resp.Body)
	_ = resp.Body.Close()
	var out limitsItem
	if status == http.StatusOK {
		if err := json.Unmarshal(raw, &out); err != nil {
			t.Fatal(err)
		}
	}
	return out, string(raw)
}

// sayAs posts a message as username and hands it to the bots.
func (e *pkgEnv) sayAs(t *testing.T, ch, username, text string) {
	t.Helper()
	e.disp.EmitMessage(bots.EventMessageCreate, e.userMessage(t, ch, e.userID(t, username), text))
}

// replies returns what the bot posted, oldest first, after waiting for at least n.
func (e *pkgEnv) replies(t *testing.T, ch, bot string, n int) []string {
	t.Helper()
	deadline := time.Now().Add(20 * time.Second)
	for {
		msgs, err := e.store.ListMessages(ch, "", 50)
		if err != nil {
			t.Fatal(err)
		}
		var out []string
		for _, m := range msgs {
			if m.SenderID == bot {
				text, _ := bots.Open(e.store, e.handler.KEK, m)
				out = append(out, text)
			}
		}
		if len(out) >= n || time.Now().After(deadline) {
			// Let anything that should not have happened show up.
			if len(out) == n {
				time.Sleep(700 * time.Millisecond)
				if msgs, _ = e.store.ListMessages(ch, "", 50); msgs != nil {
					out = out[:0]
					for _, m := range msgs {
						if m.SenderID == bot {
							text, _ := bots.Open(e.store, e.handler.KEK, m)
							out = append(out, text)
						}
					}
				}
			}
			return out
		}
		time.Sleep(50 * time.Millisecond)
	}
}

func TestBotControls_LimitOverride(t *testing.T) {
	e := newPkgEnv(t)
	mod := e.seedModerator(t, e.owner)
	ch := e.channel(t, "limits")
	bot := e.installControls(t, ch)

	got, _ := e.patchLimits(t, e.admin, bot, map[string]any{"calls_per_minute": 500, "memory_mb": 16, "storage_kb": 32}, http.StatusOK)
	if got.Limits.CallsPerMinute != 500 || got.Limits.MemoryMB != 16 || got.Limits.StorageKB != 32 || got.PackageLimits.CallsPerMinute != 30 || got.LimitOverride.MemoryMB != 16 {
		t.Fatalf("override: %+v", got)
	}
	// 0 clears one field, the others stay.
	got, _ = e.patchLimits(t, e.owner, bot, map[string]any{"memory_mb": 0}, http.StatusOK)
	if got.LimitOverride.MemoryMB != 0 || got.Limits.MemoryMB != got.PackageLimits.MemoryMB || got.Limits.CallsPerMinute != 500 {
		t.Fatalf("clear: %+v", got)
	}
	for _, bad := range []map[string]any{{"memory_mb": 1 << 20}, {"memory_mb": 4}, {"calls_per_minute": -1}} {
		_, body := e.patchLimits(t, e.owner, bot, bad, http.StatusBadRequest)
		if !strings.Contains(body, "validation_failed") || !strings.Contains(body, `"field"`) || !strings.Contains(body, `"max"`) {
			t.Fatalf("%v: %s", bad, body)
		}
	}
	e.patchLimits(t, mod, bot, map[string]any{"calls_per_minute": 5}, http.StatusForbidden)
	e.patchLimits(t, e.member, bot, map[string]any{"calls_per_minute": 5}, http.StatusForbidden)
	wantStatus(t, e.do(t, "PATCH", "/api/admin/bot-packages/"+bot, e.owner, map[string]any{"limits": map[string]any{"calls_per_minute": 5}, "password": "wrong"}), http.StatusForbidden)

	list := e.do(t, "GET", "/api/admin/bot-packages", e.owner, nil)
	wantStatus(t, list, http.StatusOK)
	var l struct {
		Policy struct {
			Ranges map[string]struct{ Min, Max int } `json:"limit_ranges"`
		} `json:"policy"`
	}
	readJSON(t, list, &l)
	if r := l.Policy.Ranges["memory_mb"]; r.Min != 8 || r.Max != e.settings.Bots().Uploads.MaxMemoryMB {
		t.Fatalf("ranges: %+v", l.Policy.Ranges)
	}

	// The running bot gets the new budget at once: one event a minute.
	e.sayAs(t, ch, "member", "/whoami")
	if r := e.replies(t, ch, bot, 1); len(r) != 1 {
		t.Fatalf("replies = %q", r)
	}
	e.patchLimits(t, e.owner, bot, map[string]any{"calls_per_minute": 1}, http.StatusOK)
	time.Sleep(time.Second) // the restart delivers its own "start" event, which uses the one call
	e.sayAs(t, ch, "member", "/whoami")
	if r := e.replies(t, ch, bot, 1); len(r) != 1 {
		t.Fatalf("over its new budget the bot still answered: %q", r)
	}

	// An update keeps the override.
	up := e.upload(t, "POST", "/api/admin/bot-packages/"+bot+"/update", e.owner, controlsPackage(t, "1.0.1"), map[string]any{"password": testPassword})
	wantStatus(t, up, http.StatusOK)
	var item limitsItem
	readJSON(t, up, &item)
	if item.Limits.CallsPerMinute != 1 || item.LimitOverride.CallsPerMinute != 1 || item.PackageLimits.CallsPerMinute != 30 {
		t.Fatalf("after update: %+v", item)
	}

	// Rules packages have no limits.
	file := rulesPackage(t)
	resp := e.installPkg(t, e.owner, file, e.inspect(t, e.owner, file))
	wantStatus(t, resp, http.StatusCreated)
	var rules struct {
		BotID string `json:"bot_id"`
	}
	readJSON(t, resp, &rules)
	if _, body := e.patchLimits(t, e.owner, rules.BotID, map[string]any{"memory_mb": 16}, http.StatusBadRequest); !strings.Contains(body, "bot_limits_no_code") {
		t.Fatal(body)
	}
}

func TestBotControls_CodeBotRolesAndTypedCommands(t *testing.T) {
	e := newPkgEnv(t)
	ch := e.channel(t, "typed")
	bot := e.installControls(t, ch)

	// Restricted commands of others never reach the bot; the channel admin passes chat_admins only.
	e.sayAs(t, ch, "member", "/say leaked")
	e.sayAs(t, ch, "member", "/member "+e.userID(t, "owner"))
	e.sayAs(t, ch, "member", "/whoami")
	if r := e.replies(t, ch, bot, 1); len(r) != 1 || r[0] != "chat=member bot=" {
		t.Fatalf("member: %q", r)
	}
	e.sayAs(t, ch, "owner", "/say hi")
	r := e.replies(t, ch, bot, 2)
	if len(r) != 2 || !hasText(r, "hi") {
		t.Fatalf("owner: %q", r)
	}
	e.sayAs(t, ch, "owner", "/member "+e.userID(t, "admin"))
	if r = e.replies(t, ch, bot, 3); !hasText(r, "member chat=admin bot=admin") {
		t.Fatalf("get_member: %q", r)
	}
	e.sayAs(t, ch, "owner", "/member nobody")
	if r = e.replies(t, ch, bot, 4); !strings.Contains(strings.Join(r, "|"), "not_found") {
		t.Fatalf("get_member of a stranger: %q", r)
	}
}

func hasText(list []string, s string) bool {
	for _, x := range list {
		if x == s {
			return true
		}
	}
	return false
}

type seenEvent struct {
	bot, typ string
	user     bots.Author
}

func TestBotControls_Access(t *testing.T) {
	e := newBotEnv(t)
	var mu sync.Mutex
	var seen []seenEvent
	e.disp.SetInternal(func(botID, typ string, payload any) bool {
		raw, _ := json.Marshal(payload)
		var p struct {
			User   bots.Author `json:"user"`
			Author bots.Author `json:"author"`
		}
		_ = json.Unmarshal(raw, &p)
		if p.User.ID == "" {
			p.User = p.Author
		}
		mu.Lock()
		seen = append(seen, seenEvent{botID, typ, p.User})
		mu.Unlock()
		return true
	})
	events := func(typ string) map[string]bots.Author {
		mu.Lock()
		defer mu.Unlock()
		out := map[string]bots.Author{}
		for _, s := range seen {
			if s.typ == typ {
				out[s.bot] = s.user
			}
		}
		return out
	}
	// "mine" belongs to the member, "theirs" to the owner.
	e.setBots(func(c *config.BotsConfig) { c.Creation = config.BotCreationUsers })
	ch := e.channel(t, "access")
	mine := e.createBot(t, e.member, "mine_bot", map[string]any{"public": true})
	theirs := e.createBot(t, e.owner, "theirs_bot", nil)
	for _, b := range []botMade{mine, theirs} {
		e.install(t, ch, b.ID, models.ScopeMessagesRead, models.ScopeMessagesSend, models.ScopeMembersRead)
	}
	commands := map[string]any{"commands": []map[string]any{
		{"name": "open", "description": "Everyone", "access": "everyone"},
		{"name": "mods", "description": "Chat admins", "access": "chat_admins"},
		{"name": "stats", "description": "Bot admins", "access": "bot_admins"},
	}}
	wantStatus(t, e.asBot(t, "PUT", "/api/bots/me/commands", mine.Token, commands), http.StatusOK)
	bad := e.asBot(t, "PUT", "/api/bots/me/commands", mine.Token, map[string]any{"commands": []map[string]any{{"name": "x", "description": "x", "access": "friends"}}})
	wantStatus(t, bad, http.StatusBadRequest)

	// A third account that is only a chat member: "admin" is server staff, so demote it for the checks below.
	admin, _ := e.store.GetUser(e.userID(t, "admin"))
	listed := func(token, channel string) string {
		resp := e.do(t, "GET", "/api/channels/"+channel+"/commands", token, nil)
		wantStatus(t, resp, http.StatusOK)
		raw, _ := io.ReadAll(resp.Body)
		_ = resp.Body.Close()
		var out struct {
			Items []struct{ Name string } `json:"items"`
		}
		_ = json.Unmarshal(raw, &out)
		var names []string
		for _, i := range out.Items {
			names = append(names, i.Name)
		}
		return strings.Join(names, ",")
	}
	run := func(token, channel, bot, name string, status int) {
		t.Helper()
		resp := e.do(t, "POST", "/api/channels/"+channel+"/interactions", token, map[string]any{"bot_id": bot, "type": "command", "command": name})
		wantStatus(t, resp, status)
		_ = resp.Body.Close()
	}
	if got := listed(e.member, ch); got != "mods,open,stats" { // the bot's owner
		t.Fatalf("owner of the bot sees %q", got)
	}
	if got := listed(e.admin, ch); got != "mods,open,stats" { // server admin
		t.Fatalf("server admin sees %q", got)
	}
	admin.ServerRole = ""
	if err := e.store.UpdateUser(admin); err != nil {
		t.Fatal(err)
	}
	if got := listed(e.admin, ch); got != "mods,open" { // chat admin only; demoted server admin loses at once
		t.Fatalf("chat admin sees %q", got)
	}
	before, _ := e.store.ListMessages(ch, "", 50)
	run(e.admin, ch, mine.ID, "stats", http.StatusForbidden)
	after, _ := e.store.ListMessages(ch, "", 50)
	if len(after) != len(before) || len(events(bots.EventInteractionCreate)) != 0 {
		t.Fatal("a refused command was posted or delivered")
	}
	resp := e.do(t, "POST", "/api/channels/"+ch+"/interactions", e.admin, map[string]any{"bot_id": mine.ID, "type": "command", "command": "stats"})
	raw, _ := io.ReadAll(resp.Body)
	_ = resp.Body.Close()
	if !strings.Contains(string(raw), "command_not_allowed") {
		t.Fatal(string(raw))
	}
	run(e.admin, ch, mine.ID, "mods", http.StatusAccepted)
	wantStatus(t, e.do(t, "PATCH", "/api/channels/"+ch+"/members/"+e.userID(t, "admin"), e.owner, map[string]int{"role": models.RoleMember}), http.StatusOK)
	run(e.admin, ch, mine.ID, "mods", http.StatusForbidden)
	if got := listed(e.admin, ch); got != "open" {
		t.Fatalf("member sees %q", got)
	}

	// bot_role differs per bot for the same person in the same chat.
	e.disp.EmitMessage(bots.EventMessageCreate, e.userMessage(t, ch, e.userID(t, "member"), "hello"))
	deadline := time.Now().Add(5 * time.Second)
	for len(events(bots.EventMessageCreate)) < 2 && time.Now().Before(deadline) {
		time.Sleep(20 * time.Millisecond)
	}
	got := events(bots.EventMessageCreate)
	if got[mine.ID].BotRole != "owner" || got[theirs.ID].BotRole != "" || got[mine.ID].ChatRole != "member" {
		t.Fatalf("message authors: %+v", got)
	}
	run(e.owner, ch, mine.ID, "open", http.StatusAccepted)
	if u := events(bots.EventInteractionCreate)[mine.ID]; u.ChatRole != "owner" || u.BotRole != "admin" {
		t.Fatalf("interaction user: %+v", u)
	}

	// Members for the bot.
	one := e.asBot(t, "GET", "/api/bots/me/channels/"+ch+"/members/"+e.userID(t, "member"), mine.Token, nil)
	wantStatus(t, one, http.StatusOK)
	var m struct {
		ChatRole string `json:"chat_role"`
		BotRole  string `json:"bot_role"`
	}
	readJSON(t, one, &m)
	if m.ChatRole != "member" || m.BotRole != "owner" {
		t.Fatalf("member = %+v", m)
	}
	wantStatus(t, e.asBot(t, "GET", "/api/bots/me/channels/"+ch+"/members/nobody", mine.Token, nil), http.StatusNotFound)
	all := e.asBot(t, "GET", "/api/bots/me/channels/"+ch+"/members", theirs.Token, nil)
	wantStatus(t, all, http.StatusOK)
	raw, _ = io.ReadAll(all.Body)
	_ = all.Body.Close()
	if !strings.Contains(string(raw), `"chat_role":"owner"`) || !strings.Contains(string(raw), `"bot_role":"owner"`) {
		t.Fatal(string(raw))
	}

	// The profile shows restricted commands to the bot's managers only.
	for token, want := range map[string]bool{e.member: true, e.admin: false} {
		p := e.do(t, "GET", "/api/bots/"+mine.ID+"/profile", token, nil)
		wantStatus(t, p, http.StatusOK)
		raw, _ = io.ReadAll(p.Body)
		_ = p.Body.Close()
		if strings.Contains(string(raw), `"stats"`) != want || strings.Contains(string(raw), `"mods"`) != want {
			t.Fatalf("profile: %s", raw)
		}
	}

	// In a direct chat a chat_admins command is for bot managers only, and a blocker cannot use the bot.
	start := e.do(t, "POST", "/api/bots/"+mine.ID+"/start", e.admin, nil)
	wantStatus(t, start, http.StatusCreated)
	var dm struct {
		ChannelID string `json:"channel_id"`
	}
	readJSON(t, start, &dm)
	if u := events(bots.EventBotStart)[mine.ID]; u.ChatRole != "member" || u.BotRole != "" {
		t.Fatalf("bot_start user: %+v", u)
	}
	if got := listed(e.admin, dm.ChannelID); got != "open" {
		t.Fatalf("DM sees %q", got)
	}
	run(e.admin, dm.ChannelID, mine.ID, "mods", http.StatusForbidden)
	run(e.admin, dm.ChannelID, mine.ID, "open", http.StatusAccepted)
	wantStatus(t, e.do(t, "PUT", "/api/users/"+mine.ID+"/relationship", e.admin, map[string]string{"action": "block"}), http.StatusOK)
	run(e.admin, dm.ChannelID, mine.ID, "open", http.StatusForbidden)
}
