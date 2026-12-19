package tests

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"

	"cove/backend/internal/bots"
	"cove/backend/internal/models"
	"cove/backend/internal/store"
)

func TestBotLocation_RestSendStoresAPlaceAndTheBotReadsItBack(t *testing.T) {
	t.Parallel()
	e := newBotEnv(t)
	ch := e.channel(t, "room")
	b := e.createBot(t, e.admin, "mapbot", nil)
	e.install(t, ch, b.ID, models.ScopeMessagesSend, models.ScopeMessagesRead)
	base := "/api/bots/me/channels/" + ch + "/messages"

	resp := e.asBot(t, "POST", base, b.Token, map[string]any{"location": map[string]any{"lat": 41.0082, "lng": 28.9784, "name": "Galata Tower", "address": "Istanbul"}})
	wantStatus(t, resp, http.StatusCreated)
	var made struct{ ID string }
	readJSON(t, resp, &made)
	m, err := e.store.GetMessage(ch, made.ID)
	if err != nil || m.Type != models.MessageTypeLocation || m.SenderID != b.ID {
		t.Fatalf("stored = %+v %v", m, err)
	}
	plain, _ := bots.Open(e.store, e.handler.KEK, m)
	var body store.LocationBody
	if err := json.Unmarshal([]byte(plain), &body); err != nil || body.V != 1 || *body.Lat != 41.0082 || body.Name != "Galata Tower" || body.Live != nil {
		t.Fatalf("body = %s", plain)
	}

	// A person's place reaches the bot as a location object, never as text.
	user := e.userID(t, "member")
	nonce, ct, _ := bots.Seal(e.store, e.handler.KEK, ch, []byte(`{"v":1,"lat":40.5,"lng":29.5,"acc":20,"name":"Cafe","live":{"until":"2099-01-01T00:00:00Z"}}`))
	um := &models.Message{ID: store.NewMessageID(), ChannelID: ch, SenderID: user, Type: models.MessageTypeLocation, Ciphertext: ct, Nonce: nonce, Compression: "none"}
	if err := e.store.SaveMessage(um); err != nil {
		t.Fatal(err)
	}
	resp = e.asBot(t, "GET", base+"?limit=2", b.Token, nil)
	var page struct {
		Items []struct {
			ID       string
			Type     string
			Content  string
			Location *struct {
				Lat, Lng, Acc float64
				Name          string
				Live          bool
			}
		}
	}
	readJSON(t, resp, &page)
	if len(page.Items) != 2 {
		t.Fatalf("history = %+v", page)
	}
	for _, it := range page.Items {
		if it.Type != "location" || it.Content != "" || it.Location == nil {
			t.Fatalf("item = %+v", it)
		}
		if it.ID == um.ID && (it.Location.Lat != 40.5 || it.Location.Acc != 20 || it.Location.Name != "Cafe" || !it.Location.Live) {
			t.Fatalf("the person's location = %+v", it.Location)
		}
	}
}

func TestBotLocation_RestValidation(t *testing.T) {
	t.Parallel()
	e := newBotEnv(t)
	ch := e.channel(t, "room")
	b := e.createBot(t, e.admin, "badmapbot", nil)
	e.install(t, ch, b.ID, models.ScopeMessagesSend)
	base := "/api/bots/me/channels/" + ch + "/messages"
	post := func(body map[string]any) *http.Response { return e.asBot(t, "POST", base, b.Token, body) }

	good := map[string]any{"lat": 1, "lng": 2}
	for name, body := range map[string]map[string]any{
		"text and location":    {"text": "here", "location": good},
		"buttons and location": {"location": good, "buttons": [][]map[string]any{{{"label": "x", "custom_id": "x"}}}},
		"format and location":  {"location": good, "format": "plain"},
		"latitude":             {"location": map[string]any{"lat": 91, "lng": 0}},
		"longitude":            {"location": map[string]any{"lat": 0, "lng": -181}},
		"name":                 {"location": map[string]any{"lat": 0, "lng": 0, "name": strings.Repeat("a", 201)}},
		"address":              {"location": map[string]any{"lat": 0, "lng": 0, "address": strings.Repeat("a", 301)}},
		"neither":              {},
	} {
		if resp := post(body); resp.StatusCode != http.StatusBadRequest {
			t.Errorf("%s = %d, want 400", name, resp.StatusCode)
		}
	}
	wantStatus(t, post(map[string]any{"location": good}), http.StatusCreated)
	// A bot cannot send a live location: the field does not exist for it.
	resp := post(map[string]any{"location": map[string]any{"lat": 1, "lng": 2, "live": map[string]any{"until": "2099-01-01T00:00:00Z"}}})
	wantStatus(t, resp, http.StatusCreated)
	var made struct{ ID string }
	readJSON(t, resp, &made)
	m, _ := e.store.GetMessage(ch, made.ID)
	if plain, _ := bots.Open(e.store, e.handler.KEK, m); strings.Contains(plain, "live") {
		t.Fatalf("a bot made a live location: %s", plain)
	}
}

func TestBotLocation_RequestButtons(t *testing.T) {
	t.Parallel()
	e := newBotEnv(t)
	ch := e.channel(t, "room")
	b := e.createBot(t, e.admin, "askbot", nil)
	e.install(t, ch, b.ID, models.ScopeMessagesSend)
	msgs := "/api/bots/me/channels/" + ch + "/messages"
	kb := "/api/bots/me/channels/" + ch + "/keyboard"
	rows := func(btn map[string]any) [][]map[string]any { return [][]map[string]any{{btn}} }

	// A request button has a label and a known request, and nothing else.
	wantStatus(t, e.asBot(t, "POST", msgs, b.Token, map[string]any{"text": "Where are you?", "buttons": rows(map[string]any{"label": "Share location", "request": "location"})}), http.StatusCreated)
	for name, btn := range map[string]map[string]any{
		"unknown request": {"label": "x", "request": "teleport"},
		"with custom id":  {"label": "x", "request": "location", "custom_id": "a"},
		"with url":        {"label": "x", "request": "location", "url": "https://example.com"},
		"without label":   {"request": "location"},
		"blank label":     {"label": "  ", "request": "location"},
		"contact_withurl": {"label": "x", "request": "contact", "url": "https://example.com"},
	} {
		if resp := e.asBot(t, "POST", msgs, b.Token, map[string]any{"text": "?", "buttons": rows(btn)}); resp.StatusCode != http.StatusBadRequest {
			t.Errorf("message button %s = %d, want 400", name, resp.StatusCode)
		}
		if resp := e.asBot(t, "PUT", kb, b.Token, map[string]any{"rows": rows(btn)}); resp.StatusCode != http.StatusBadRequest {
			t.Errorf("keyboard button %s = %d, want 400", name, resp.StatusCode)
		}
	}
	wantStatus(t, e.asBot(t, "PUT", kb, b.Token, map[string]any{"rows": rows(map[string]any{"label": "Share location", "request": "location"})}), http.StatusOK)

	// The button comes back to clients with its request.
	resp := e.do(t, "GET", "/api/channels/"+ch+"/keyboards", e.member, nil)
	var list struct {
		Items []struct {
			Rows [][]struct {
				Label   string
				Request string
			}
		}
	}
	readJSON(t, resp, &list)
	if len(list.Items) != 1 || list.Items[0].Rows[0][0].Request != "location" {
		t.Fatalf("keyboards = %+v", list)
	}
}
