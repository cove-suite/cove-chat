package tests

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"

	"cove/backend/internal/botrt"
	"cove/backend/internal/bots"
	"cove/backend/internal/models"
)

// storedBody opens a stored bot message and returns its type and (for bot bodies) the parsed body.
func (e *botEnv) storedBody(t *testing.T, ch, id string) (models.MessageType, models.BotMessageBody, string) {
	t.Helper()
	m, err := e.store.GetMessage(ch, id)
	if err != nil {
		t.Fatalf("message %s: %v", id, err)
	}
	plain, ok := bots.Open(e.store, e.handler.KEK, m)
	if !ok {
		t.Fatalf("message %s cannot be opened", id)
	}
	var body models.BotMessageBody
	if m.Type == models.MessageTypeBot {
		if err := json.Unmarshal([]byte(plain), &body); err != nil {
			t.Fatalf("bot body %q: %v", plain, err)
		}
	}
	return m.Type, body, plain
}

// The default format is Markdown: text stays a plain `text` message so every client renders it the same way.
func TestBotFormat_MarkdownIsTheDefault(t *testing.T) {
	t.Parallel()
	e := newBotEnv(t)
	ch := e.channel(t, "room")
	b := e.createBot(t, e.admin, "mathbot", nil)
	e.install(t, ch, b.ID, models.ScopeMessagesSend)
	base := "/api/bots/me/channels/" + ch + "/messages"
	for _, body := range []map[string]any{
		{"text": "Solve $x^2=4$"},
		{"text": "Solve $x^2=4$", "format": "markdown"},
	} {
		resp := e.asBot(t, "POST", base, b.Token, body)
		wantStatus(t, resp, http.StatusCreated)
		var made struct{ ID string }
		readJSON(t, resp, &made)
		typ, _, plain := e.storedBody(t, ch, made.ID)
		if typ != models.MessageTypeText || plain != "Solve $x^2=4$" {
			t.Fatalf("markdown must be stored as plain text message, got %q %q", typ, plain)
		}
	}
}

// Plain text must reach clients as plain text, so it is stored as a bot body with format "plain", with or without buttons.
func TestBotFormat_PlainIsStoredAsABotBody(t *testing.T) {
	t.Parallel()
	e := newBotEnv(t)
	ch := e.channel(t, "room")
	b := e.createBot(t, e.admin, "plainbot", nil)
	e.install(t, ch, b.ID, models.ScopeMessagesSend, models.ScopeMessagesRead)
	base := "/api/bots/me/channels/" + ch + "/messages"

	resp := e.asBot(t, "POST", base, b.Token, map[string]any{"text": "keep **these** $5 and $x$", "format": "plain"})
	wantStatus(t, resp, http.StatusCreated)
	var made struct{ ID string }
	readJSON(t, resp, &made)
	typ, body, _ := e.storedBody(t, ch, made.ID)
	if typ != models.MessageTypeBot || body.Format != "plain" || body.Text != "keep **these** $5 and $x$" || len(body.Buttons) != 0 {
		t.Fatalf("plain message = %q %+v", typ, body)
	}

	resp = e.asBot(t, "POST", base, b.Token, map[string]any{"text": "pick", "format": "plain", "buttons": [][]map[string]any{{{"label": "Yes", "custom_id": "y"}}}})
	wantStatus(t, resp, http.StatusCreated)
	readJSON(t, resp, &made)
	if _, body, _ = e.storedBody(t, ch, made.ID); body.Format != "plain" || len(body.Buttons) != 1 {
		t.Fatalf("plain message with buttons = %+v", body)
	}

	// Buttons without a format stay Markdown: the stored body has no format field.
	resp = e.asBot(t, "POST", base, b.Token, map[string]any{"text": "pick", "buttons": [][]map[string]any{{{"label": "Yes", "custom_id": "y"}}}})
	wantStatus(t, resp, http.StatusCreated)
	readJSON(t, resp, &made)
	if _, body, plain := e.storedBody(t, ch, made.ID); body.Format != "" || strings.Contains(plain, "format") {
		t.Fatalf("markdown body must not carry a format: %q", plain)
	}

	// The bot reads its own history as text, whatever the format.
	resp = e.asBot(t, "GET", base+"?limit=1", b.Token, nil)
	var page struct {
		Items []struct{ Content string }
	}
	readJSON(t, resp, &page)
	if len(page.Items) != 1 || page.Items[0].Content != "pick" {
		t.Fatalf("history = %+v", page)
	}
}

func TestBotFormat_UnknownFormatIsRefused(t *testing.T) {
	t.Parallel()
	e := newBotEnv(t)
	ch := e.channel(t, "room")
	b := e.createBot(t, e.admin, "fmtbot", nil)
	e.install(t, ch, b.ID, models.ScopeMessagesSend)
	base := "/api/bots/me/channels/" + ch + "/messages"
	for _, f := range []string{"html", "Markdown", "rich", " plain"} {
		wantStatus(t, e.asBot(t, "POST", base, b.Token, map[string]any{"text": "x", "format": f}), http.StatusBadRequest)
	}
	// The refusal happens before anything is stored or edited.
	resp := e.asBot(t, "POST", base, b.Token, map[string]any{"text": "x"})
	wantStatus(t, resp, http.StatusCreated)
	var made struct{ ID string }
	readJSON(t, resp, &made)
	wantStatus(t, e.asBot(t, "PATCH", base+"/"+made.ID, b.Token, map[string]any{"text": "y", "format": "html"}), http.StatusBadRequest)
	if _, _, plain := e.storedBody(t, ch, made.ID); plain != "x" {
		t.Fatalf("a refused edit must not change the message: %q", plain)
	}
}

// Editing can switch the format both ways; the type follows the content.
func TestBotFormat_EditSwitchesFormat(t *testing.T) {
	t.Parallel()
	e := newBotEnv(t)
	ch := e.channel(t, "room")
	b := e.createBot(t, e.admin, "editbot", nil)
	e.install(t, ch, b.ID, models.ScopeMessagesSend)
	base := "/api/bots/me/channels/" + ch + "/messages"
	resp := e.asBot(t, "POST", base, b.Token, map[string]any{"text": "one"})
	wantStatus(t, resp, http.StatusCreated)
	var made struct{ ID string }
	readJSON(t, resp, &made)

	wantStatus(t, e.asBot(t, "PATCH", base+"/"+made.ID, b.Token, map[string]any{"text": "**two**", "format": "plain"}), http.StatusOK)
	if typ, body, _ := e.storedBody(t, ch, made.ID); typ != models.MessageTypeBot || body.Format != "plain" || body.Text != "**two**" {
		t.Fatalf("after plain edit: %q %+v", typ, body)
	}
	wantStatus(t, e.asBot(t, "PATCH", base+"/"+made.ID, b.Token, map[string]any{"text": "**three**"}), http.StatusOK)
	if typ, _, plain := e.storedBody(t, ch, made.ID); typ != models.MessageTypeText || plain != "**three**" {
		t.Fatalf("after markdown edit: %q %q", typ, plain)
	}
}

// The interaction callback accepts the same field for new messages and for update_message.
func TestBotFormat_InteractionCallback(t *testing.T) {
	t.Parallel()
	e := newBotEnv(t)
	hook := newHookServer(t)
	b, ch := e.webhookBot(t, "cbbot", hook, models.ScopeMessagesSend)
	hook.next(t, bots.EventBotInstall)
	wantStatus(t, e.asBot(t, "PUT", "/api/bots/me/commands", b.Token, map[string]any{"commands": []map[string]any{{"name": "go", "description": "Go"}}}), http.StatusOK)

	invoke := func() (id, token string) {
		wantStatus(t, e.do(t, "POST", "/api/channels/"+ch+"/interactions", e.member, map[string]any{"type": "command", "bot_id": b.ID, "command": "go"}), http.StatusAccepted)
		var ie struct{ ID, Token string }
		if err := json.Unmarshal(hook.next(t, bots.EventInteractionCreate).Payload, &ie); err != nil {
			t.Fatal(err)
		}
		return ie.ID, ie.Token
	}
	id, token := invoke()
	cb := "/api/interactions/" + id + "/" + token + "/callback"
	// An invalid format is refused without using up the interaction.
	wantStatus(t, e.asBot(t, "POST", cb, b.Token, map[string]any{"type": "message", "text": "x", "format": "html"}), http.StatusBadRequest)
	resp := e.asBot(t, "POST", cb, b.Token, map[string]any{"type": "message", "text": "a *b*", "format": "plain"})
	wantStatus(t, resp, http.StatusOK)
	var sent struct{ ID string }
	readJSON(t, resp, &sent)
	if typ, body, _ := e.storedBody(t, ch, sent.ID); typ != models.MessageTypeBot || body.Format != "plain" {
		t.Fatalf("callback message = %q %+v", typ, body)
	}
}

// The WASM host functions send_message and edit_message go through botrt.Actions with the same rules.
func TestBotFormat_ActionsSendAndEdit(t *testing.T) {
	t.Parallel()
	e := newBotEnv(t)
	ch := e.channel(t, "room")
	b := e.createBot(t, e.admin, "wasmbot", nil)
	e.install(t, ch, b.ID, models.ScopeMessagesSend)
	act := &botrt.Actions{Store: e.store, KEK: e.handler.KEK, Bots: e.disp}

	id, err := act.Send(b.ID, ch, "from wasm $x$", "", "")
	if err != nil {
		t.Fatal(err)
	}
	if typ, _, plain := e.storedBody(t, ch, id); typ != models.MessageTypeText || plain != "from wasm $x$" {
		t.Fatalf("markdown send = %q %q", typ, plain)
	}
	if err := act.Edit(b.ID, ch, id, "raw *text*", "plain"); err != nil {
		t.Fatal(err)
	}
	if typ, body, _ := e.storedBody(t, ch, id); typ != models.MessageTypeBot || body.Format != "plain" || body.Text != "raw *text*" {
		t.Fatalf("plain edit = %q %+v", typ, body)
	}
	pid, err := act.Send(b.ID, ch, "plain send", "", "plain")
	if err != nil {
		t.Fatal(err)
	}
	if typ, body, _ := e.storedBody(t, ch, pid); typ != models.MessageTypeBot || body.Format != "plain" {
		t.Fatalf("plain send = %q %+v", typ, body)
	}
	if _, err := act.Send(b.ID, ch, "x", "", "html"); err == nil {
		t.Fatal("an unknown format must be refused")
	}
	if err := act.Edit(b.ID, ch, id, "x", "html"); err == nil {
		t.Fatal("an unknown format must be refused on edit")
	}
}

func TestNormalizeFormat(t *testing.T) {
	t.Parallel()
	for in, want := range map[string]string{"": "", "markdown": "", "plain": "plain"} {
		got, err := bots.NormalizeFormat(in)
		if err != nil || got != want {
			t.Errorf("NormalizeFormat(%q) = %q, %v", in, got, err)
		}
	}
	if _, err := bots.NormalizeFormat("html"); err == nil {
		t.Error("html must be refused")
	}
}
