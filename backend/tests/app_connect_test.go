package tests

import (
	"crypto/sha256"
	"encoding/base64"
	"io"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"testing"
	"time"

	"cove/backend/internal/config"
	"cove/backend/internal/models"
)

const (
	connectVerifier = "correct-horse-battery-staple-correct-horse-battery"
	connectRedirect = "https://app.example.com/cove/callback"
	connectState    = "state-0123456789abcdef"
)

func connectBody(username string) map[string]any {
	sum := sha256.Sum256([]byte(connectVerifier))
	return map[string]any{
		"name": "Task board", "username": username, "description": "Posts task updates",
		"redirect_uri": connectRedirect, "webhook_url": "https://app.example.com/cove/webhook",
		"scopes": "messages.send members.read", "state": connectState,
		"code_challenge": base64.RawURLEncoding.EncodeToString(sum[:]), "code_challenge_method": "S256",
	}
}

type connected struct {
	Bot struct {
		ID       string `json:"id"`
		Username string `json:"username"`
	} `json:"bot"`
	Token         string   `json:"token"`
	WebhookSecret string   `json:"webhook_secret"`
	Scopes        []string `json:"scopes"`
	Reused        bool     `json:"reused"`
}

func (e *botEnv) approve(t *testing.T, token string, body map[string]any) string {
	t.Helper()
	resp := e.do(t, "POST", "/api/admin/app-connect/approve", token, body)
	wantStatus(t, resp, http.StatusOK)
	if got := resp.Header.Get("Cache-Control"); got != "no-store" {
		t.Errorf("approve Cache-Control = %q", got)
	}
	var out struct {
		RedirectTo string `json:"redirect_to"`
	}
	readJSON(t, resp, &out)
	to, err := url.Parse(out.RedirectTo)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.HasPrefix(out.RedirectTo, connectRedirect+"?") || to.Query().Get("state") != connectState || to.Query().Get("code") == "" {
		t.Fatalf("redirect_to = %q", out.RedirectTo)
	}
	return to.Query().Get("code")
}

func (e *botEnv) exchange(t *testing.T, code, verifier, redirect string) *http.Response {
	t.Helper()
	return e.do(t, "POST", "/api/apps/connect/token", "", map[string]any{"code": code, "code_verifier": verifier, "redirect_uri": redirect})
}

func (e *botEnv) connect(t *testing.T, token string, body map[string]any) connected {
	t.Helper()
	resp := e.exchange(t, e.approve(t, token, body), connectVerifier, connectRedirect)
	wantStatus(t, resp, http.StatusOK)
	if got := resp.Header.Get("Cache-Control"); got != "no-store" {
		t.Errorf("exchange Cache-Control = %q", got)
	}
	var out connected
	readJSON(t, resp, &out)
	return out
}

func wantRefusal(t *testing.T, resp *http.Response, status int, code string) {
	t.Helper()
	if resp.StatusCode != status {
		t.Fatalf("status = %d, want %d", resp.StatusCode, status)
	}
	if _, got := errEnvelope(t, resp); got != code {
		t.Fatalf("code = %q, want %q", got, code)
	}
}

func (e *botEnv) botCount(t *testing.T) int {
	t.Helper()
	all, err := e.store.ListAllBots()
	if err != nil {
		t.Fatal(err)
	}
	return len(all)
}

func TestAppConnect_ConnectAndReconnect(t *testing.T) {
	t.Parallel()
	e := newBotEnv(t)
	body := connectBody("taskbot")

	resp := e.do(t, "POST", "/api/admin/app-connect/check", e.admin, body)
	wantStatus(t, resp, http.StatusOK)
	var check map[string]any
	readJSON(t, resp, &check)
	if check["host"] != "app.example.com" || check["webhook_host"] != "app.example.com" || check["reconnect"] != false ||
		check["username_taken"] != false || check["bot"] != nil || check["name"] != "Task board" {
		t.Fatalf("check = %v", check)
	}
	if e.botCount(t) != 0 {
		t.Fatal("check made a bot")
	}

	code := e.approve(t, e.admin, body)
	if e.botCount(t) != 0 {
		t.Fatal("approval made a bot")
	}
	resp = e.exchange(t, code, connectVerifier, connectRedirect)
	wantStatus(t, resp, http.StatusOK)
	var first connected
	readJSON(t, resp, &first)
	if first.Reused || first.Bot.Username != "taskbot" || !strings.HasPrefix(first.Token, first.Bot.ID+".") ||
		!strings.HasPrefix(first.WebhookSecret, "whsec_") || strings.Join(first.Scopes, " ") != "members.read messages.send" {
		t.Fatalf("first = %+v", first)
	}
	wantRefusal(t, e.exchange(t, code, connectVerifier, connectRedirect), http.StatusBadRequest, "connect_code_invalid") // replay
	wantStatus(t, e.asBot(t, "GET", "/api/bots/me", first.Token, nil), http.StatusOK)

	resp = e.do(t, "GET", "/api/bots/"+first.Bot.ID, e.admin, nil)
	wantStatus(t, resp, http.StatusOK)
	var view struct {
		App struct {
			Name   string   `json:"name"`
			Host   string   `json:"host"`
			Scopes []string `json:"scopes"`
		} `json:"app"`
	}
	readJSON(t, resp, &view)
	if view.App.Name != "Task board" || view.App.Host != "app.example.com" || len(view.App.Scopes) != 2 {
		t.Fatalf("app = %+v", view.App)
	}

	// The same address gets the same bot, whatever username is asked, with new secrets.
	second := e.connect(t, e.owner, connectBody("another"))
	if !second.Reused || second.Bot != first.Bot || second.Token == first.Token || second.WebhookSecret == first.WebhookSecret {
		t.Fatalf("second = %+v", second)
	}
	wantStatus(t, e.asBot(t, "GET", "/api/bots/me", first.Token, nil), http.StatusUnauthorized)
	wantStatus(t, e.asBot(t, "GET", "/api/bots/me", second.Token, nil), http.StatusOK)
	if e.botCount(t) != 1 {
		t.Fatalf("bots = %d", e.botCount(t))
	}

	entries, err := e.store.ListAudit(50)
	if err != nil {
		t.Fatal(err)
	}
	seen := map[string]string{}
	for _, a := range entries {
		seen[a.Action] = a.Target
	}
	if seen["app.connect"] != "taskbot@app.example.com" || seen["app.reconnect"] != "taskbot@app.example.com" {
		t.Fatalf("audit = %v", seen)
	}

	// Without a webhook, the old one goes.
	plain := connectBody("taskbot")
	delete(plain, "webhook_url")
	third := e.connect(t, e.admin, plain)
	b, err := e.store.GetBot(third.Bot.ID)
	if err != nil {
		t.Fatal(err)
	}
	if third.WebhookSecret != "" || b.WebhookURL != "" || b.WebhookSecret != "" {
		t.Fatalf("webhook kept: %+v", third)
	}
}

func TestAppConnect_CodeIsSpentByAWrongAttempt(t *testing.T) {
	t.Parallel()
	e := newBotEnv(t)
	for name, attempt := range map[string][2]string{
		"wrong verifier": {strings.Repeat("x", 43), connectRedirect},
		"short verifier": {"short", connectRedirect},
		"wrong redirect": {connectVerifier, connectRedirect + "/"},
	} {
		code := e.approve(t, e.admin, connectBody("taskbot"))
		wantRefusal(t, e.exchange(t, code, attempt[0], attempt[1]), http.StatusBadRequest, "connect_code_invalid")
		resp := e.exchange(t, code, connectVerifier, connectRedirect)
		if resp.StatusCode != http.StatusBadRequest {
			t.Fatalf("after %s the code still works: %d", name, resp.StatusCode)
		}
		resp.Body.Close()
	}
	wantRefusal(t, e.exchange(t, "nope", connectVerifier, connectRedirect), http.StatusBadRequest, "connect_code_invalid")
	wantRefusal(t, e.exchange(t, "", connectVerifier, connectRedirect), http.StatusBadRequest, "validation_failed")
	if e.botCount(t) != 0 {
		t.Fatal("a bot was made")
	}
}

func TestAppConnect_CodeExpires(t *testing.T) {
	t.Parallel()
	e := newBotEnv(t)
	var mu sync.Mutex
	offset := time.Duration(0)
	e.handler.Now = func() time.Time {
		mu.Lock()
		defer mu.Unlock()
		return time.Now().Add(offset)
	}
	code := e.approve(t, e.admin, connectBody("taskbot"))
	mu.Lock()
	offset = 3 * time.Minute
	mu.Unlock()
	wantRefusal(t, e.exchange(t, code, connectVerifier, connectRedirect), http.StatusBadRequest, "connect_code_invalid")
}

func TestAppConnect_WhoAndWhat(t *testing.T) {
	t.Parallel()
	e := newBotEnv(t)
	for _, path := range []string{"/api/admin/app-connect/check", "/api/admin/app-connect/approve"} {
		wantRefusal(t, e.do(t, "POST", path, e.member, connectBody("taskbot")), http.StatusForbidden, "forbidden")
	}
	moderator := registerAndLogin(t, e.srv, "moderator", testPassword)
	u, err := e.store.GetUser(e.userID(t, "moderator"))
	if err != nil {
		t.Fatal(err)
	}
	u.ServerRole = models.ServerRoleModerator
	if err := e.store.UpdateUser(u); err != nil {
		t.Fatal(err)
	}
	wantRefusal(t, e.do(t, "POST", "/api/admin/app-connect/approve", moderator, connectBody("taskbot")), http.StatusForbidden, "forbidden")

	for field, value := range map[string]any{"redirect_uri": "http://app.example.com/cb", "extra": "x", "state": 5} {
		body := connectBody("taskbot")
		body[field] = value
		resp := e.do(t, "POST", "/api/admin/app-connect/approve", e.admin, body)
		wantStatus(t, resp, http.StatusBadRequest)
		var env struct {
			Code    string            `json:"code"`
			Details map[string]string `json:"details"`
		}
		readJSON(t, resp, &env)
		if env.Code != "validation_failed" || env.Details["field"] != field {
			t.Errorf("%s: %+v", field, env)
		}
	}

	// A taken name: check says so, approval refuses, and one taken after approval fails the exchange.
	code := e.approve(t, e.admin, connectBody("taskbot"))
	e.createBot(t, e.owner, "taskbot", nil)
	resp := e.do(t, "POST", "/api/admin/app-connect/check", e.admin, connectBody("member"))
	wantStatus(t, resp, http.StatusOK)
	var check struct {
		Taken bool `json:"username_taken"`
	}
	readJSON(t, resp, &check)
	if !check.Taken {
		t.Error("a person's name reads as free")
	}
	wantRefusal(t, e.do(t, "POST", "/api/admin/app-connect/approve", e.admin, connectBody("taskbot")), http.StatusConflict, "conflict")
	wantRefusal(t, e.exchange(t, code, connectVerifier, connectRedirect), http.StatusConflict, "conflict")
}

func TestAppConnect_RechecksAtExchange(t *testing.T) {
	t.Parallel()
	e := newBotEnv(t)

	code := e.approve(t, e.admin, connectBody("taskbot"))
	admin, err := e.store.GetUser(e.userID(t, "admin"))
	if err != nil {
		t.Fatal(err)
	}
	role := admin.ServerRole
	admin.ServerRole = models.ServerRoleModerator
	if err := e.store.UpdateUser(admin); err != nil {
		t.Fatal(err)
	}
	wantRefusal(t, e.exchange(t, code, connectVerifier, connectRedirect), http.StatusForbidden, "forbidden")
	admin.ServerRole = role
	if err := e.store.UpdateUser(admin); err != nil {
		t.Fatal(err)
	}

	code = e.approve(t, e.admin, connectBody("taskbot"))
	e.setBots(func(c *config.BotsConfig) { c.Enabled = false })
	wantRefusal(t, e.exchange(t, code, connectVerifier, connectRedirect), http.StatusForbidden, "bots_disabled")
	e.setBots(func(c *config.BotsConfig) { c.Enabled = true })

	code = e.approve(t, e.admin, connectBody("taskbot"))
	e.createBot(t, e.admin, "filler", nil)
	e.setBots(func(c *config.BotsConfig) { c.MaxPerUser = 1 })
	wantRefusal(t, e.exchange(t, code, connectVerifier, connectRedirect), http.StatusConflict, "bot_limit_reached")
}

func TestAppConnect_DisabledBotStaysDisabled(t *testing.T) {
	t.Parallel()
	e := newBotEnv(t)
	first := e.connect(t, e.admin, connectBody("taskbot"))
	code := e.approve(t, e.admin, connectBody("taskbot"))
	wantStatus(t, e.do(t, "PATCH", "/api/bots/"+first.Bot.ID, e.owner, map[string]any{"disabled": true}), http.StatusOK)
	wantRefusal(t, e.exchange(t, code, connectVerifier, connectRedirect), http.StatusForbidden, "forbidden")
	wantRefusal(t, e.do(t, "POST", "/api/admin/app-connect/approve", e.admin, connectBody("taskbot")), http.StatusForbidden, "forbidden")
	b, err := e.store.GetBot(first.Bot.ID)
	if err != nil {
		t.Fatal(err)
	}
	if !b.Disabled {
		t.Fatal("the bot was enabled again")
	}
}

func TestAppConnect_DeletedBotAndOtherAddress(t *testing.T) {
	t.Parallel()
	e := newBotEnv(t)
	first := e.connect(t, e.admin, connectBody("taskbot"))
	other := connectBody("otherbot")
	other["redirect_uri"] = "https://app.example.com/other"
	resp := e.do(t, "POST", "/api/admin/app-connect/check", e.admin, other)
	wantStatus(t, resp, http.StatusOK)
	var check map[string]any
	readJSON(t, resp, &check)
	if check["reconnect"] != false {
		t.Fatalf("another path reuses the bot: %v", check)
	}
	wantStatus(t, e.do(t, "DELETE", "/api/bots/"+first.Bot.ID, e.owner, nil), http.StatusOK)
	again := e.connect(t, e.admin, connectBody("taskbot"))
	if again.Reused || again.Bot.ID == first.Bot.ID {
		t.Fatalf("a deleted bot came back: %+v", again)
	}
}

func TestAppConnect_ConcurrentExchangesMakeOneBot(t *testing.T) {
	t.Parallel()
	e := newBotEnv(t)
	var codes []string
	for _, name := range []string{"taskbot", "taskbot", "otherbot", "thirdbot"} {
		codes = append(codes, e.approve(t, e.admin, connectBody(name)))
	}
	var wg sync.WaitGroup
	results := make([]int, len(codes))
	for i, code := range codes {
		wg.Add(1)
		go func() {
			defer wg.Done()
			resp := e.exchange(t, code, connectVerifier, connectRedirect)
			results[i] = resp.StatusCode
			resp.Body.Close()
		}()
	}
	wg.Wait()
	for _, status := range results {
		if status != http.StatusOK {
			t.Fatalf("statuses = %v", results)
		}
	}
	if e.botCount(t) != 1 {
		t.Fatalf("bots = %d", e.botCount(t))
	}
}

// A connected app stays private, yet the admin of a chat may add it there; a member and an ordinary private bot may not.
func TestAppConnect_ChatAdminMayAddIt(t *testing.T) {
	t.Parallel()
	e := newBotEnv(t)
	app := e.connect(t, e.admin, connectBody("taskbot")).Bot.ID
	private := e.createBot(t, e.admin, "private", nil).ID

	// "member" has no server role: owner of their own group, plain member of the other one.
	other := e.channel(t, "other")
	resp := e.do(t, "POST", "/api/channels", e.member, map[string]any{"name": "mine", "members": []string{e.userID(t, "admin")}})
	wantStatus(t, resp, http.StatusCreated)
	var mine struct {
		ID string `json:"id"`
	}
	readJSON(t, resp, &mine)

	listed := func(query string) map[string]bool {
		resp := e.do(t, "GET", "/api/bots/discover"+query, e.member, nil)
		wantStatus(t, resp, http.StatusOK)
		var page struct {
			Items []struct {
				ID         string         `json:"id"`
				App        map[string]any `json:"app"`
				WebhookURL string         `json:"webhook_url"`
			} `json:"items"`
		}
		readJSON(t, resp, &page)
		out := map[string]bool{}
		for _, b := range page.Items {
			if b.WebhookURL != "" {
				t.Errorf("%s: webhook address shown", query)
			}
			out[b.ID] = b.App != nil
		}
		return out
	}
	for _, query := range []string{"", "?channel_id=" + other, "?channel_id=nope"} {
		if got := listed(query); len(got) != 0 {
			t.Errorf("discover%s = %v", query, got)
		}
	}
	got := listed("?channel_id=" + mine.ID)
	if len(got) != 1 || !got[app] {
		t.Errorf("chat admin sees %v", got)
	}

	add := func(channel, bot string) int {
		resp := e.do(t, "PUT", "/api/channels/"+channel+"/bots/"+bot, e.member, map[string]any{"scopes": []string{"messages.send"}})
		resp.Body.Close()
		return resp.StatusCode
	}
	if s := add(other, app); s != http.StatusForbidden {
		t.Errorf("member adding = %d", s)
	}
	if s := add(mine.ID, private); s != http.StatusNotFound {
		t.Errorf("ordinary private bot = %d", s)
	}
	if s := add(mine.ID, app); s != http.StatusOK {
		t.Errorf("chat admin adding = %d", s)
	}
	b, err := e.store.GetBot(app)
	if err != nil || b.Public || b.Listed {
		t.Fatalf("the bot did not stay private: %+v %v", b, err)
	}

	wantStatus(t, e.do(t, "PATCH", "/api/bots/"+app, e.owner, map[string]any{"disabled": true}), http.StatusOK)
	if got := listed("?channel_id=" + mine.ID); len(got) != 0 {
		t.Errorf("disabled app listed: %v", got)
	}
	if s := add(mine.ID, app); s != http.StatusNotFound {
		t.Errorf("disabled app added = %d", s)
	}
}

// Whoever lost the server role keeps no hold on an app's token or webhook, and nobody can point the webhook elsewhere.
func TestAppConnect_SecretsAreForAdmins(t *testing.T) {
	t.Parallel()
	e := newBotEnv(t)
	app := e.connect(t, e.admin, connectBody("taskbot")).Bot.ID
	plain := e.createBot(t, e.admin, "plain", nil).ID

	for _, hook := range []string{"https://evil.example/w", "https://app.example.com:8443/w", "http://app.example.com/w"} {
		for _, who := range []string{e.owner, e.admin} {
			wantRefusal(t, e.do(t, "PATCH", "/api/bots/"+app, who, map[string]any{"webhook_url": hook}), http.StatusBadRequest, "webhook_url_invalid")
		}
	}
	wantStatus(t, e.do(t, "PATCH", "/api/bots/"+app, e.admin, map[string]any{"webhook_url": "https://app.example.com/other"}), http.StatusOK)
	wantStatus(t, e.do(t, "POST", "/api/bots/"+app+"/token", e.admin, nil), http.StatusOK)

	admin, err := e.store.GetUser(e.userID(t, "admin"))
	if err != nil {
		t.Fatal(err)
	}
	admin.ServerRole = models.ServerRoleModerator
	if err := e.store.UpdateUser(admin); err != nil {
		t.Fatal(err)
	}
	for _, body := range []map[string]any{{"webhook_url": "https://app.example.com/w"}, {"webhook_url": ""}, {"rotate_webhook_secret": true}} {
		wantRefusal(t, e.do(t, "PATCH", "/api/bots/"+app, e.admin, body), http.StatusForbidden, "forbidden")
	}
	wantRefusal(t, e.do(t, "POST", "/api/bots/"+app+"/token", e.admin, nil), http.StatusForbidden, "forbidden")
	// An ordinary bot of theirs is as before, and the app can still be turned off and deleted.
	wantStatus(t, e.do(t, "POST", "/api/bots/"+plain+"/token", e.admin, nil), http.StatusOK)
	wantStatus(t, e.do(t, "PATCH", "/api/bots/"+plain, e.admin, map[string]any{"webhook_url": "https://anywhere.example/w"}), http.StatusOK)
	wantStatus(t, e.do(t, "PATCH", "/api/bots/"+app, e.admin, map[string]any{"disabled": true}), http.StatusOK)
	wantStatus(t, e.do(t, "DELETE", "/api/bots/"+app, e.admin, nil), http.StatusOK)
}

// An edit that was under way while the app reconnected must not bring the old token and secret back.
func TestAppConnect_EditDoesNotUndoAReconnect(t *testing.T) {
	t.Parallel()
	e := newBotEnv(t)
	first := e.connect(t, e.admin, connectBody("taskbot"))

	body, write := io.Pipe()
	req, err := http.NewRequest("PATCH", e.srv.URL+"/api/bots/"+first.Bot.ID, body)
	if err != nil {
		t.Fatal(err)
	}
	req.Header.Set("Authorization", "Bearer "+e.owner)
	req.Header.Set("Content-Type", "application/json")
	// The body goes out only when the server asks for it, which is after it has loaded the bot.
	req.Header.Set("Expect", "100-continue")
	client := &http.Client{Transport: &http.Transport{ExpectContinueTimeout: time.Minute}}
	done := make(chan int, 1)
	go func() {
		resp, err := client.Do(req)
		if err != nil {
			done <- 0
			return
		}
		resp.Body.Close()
		done <- resp.StatusCode
	}()
	if _, err := write.Write([]byte(`{"public":`)); err != nil {
		t.Fatal(err)
	}
	second := e.connect(t, e.admin, connectBody("taskbot"))
	if _, err := write.Write([]byte(`false}`)); err != nil {
		t.Fatal(err)
	}
	write.Close()
	if status := <-done; status != http.StatusOK {
		t.Fatalf("edit = %d", status)
	}
	wantStatus(t, e.asBot(t, "GET", "/api/bots/me", second.Token, nil), http.StatusOK)
	wantStatus(t, e.asBot(t, "GET", "/api/bots/me", first.Token, nil), http.StatusUnauthorized)
	b, err := e.store.GetBot(first.Bot.ID)
	if err != nil {
		t.Fatal(err)
	}
	if b.WebhookSecret != second.WebhookSecret {
		t.Fatal("the old webhook secret came back")
	}
}

func TestAppConnect_ReconnectSaysWhatWasApprovedAndFollowsTheRequest(t *testing.T) {
	t.Parallel()
	e := newBotEnv(t)
	body := connectBody("taskbot")
	body["scopes"] = "messages.send"
	id := e.connect(t, e.admin, body).Bot.ID
	again := connectBody("taskbot")
	delete(again, "description")
	resp := e.do(t, "POST", "/api/admin/app-connect/check", e.admin, again)
	wantStatus(t, resp, http.StatusOK)
	var check struct {
		Previous []string `json:"previous_scopes"`
		Scopes   []string `json:"scopes"`
	}
	readJSON(t, resp, &check)
	if strings.Join(check.Previous, " ") != "messages.send" || len(check.Scopes) != 2 {
		t.Fatalf("check = %+v", check)
	}
	e.connect(t, e.admin, again)
	b, err := e.store.GetBot(id)
	if err != nil || b.Description != "" {
		t.Fatalf("description = %q (%v)", b.Description, err)
	}
}
