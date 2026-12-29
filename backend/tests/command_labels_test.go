package tests

import (
	"net/http"
	"testing"

	"cove/backend/internal/models"
)

func TestBotCommandLabels(t *testing.T) {
	t.Parallel()
	e := newBotEnv(t)
	b := e.createBot(t, e.admin, "helper", nil)
	ch := e.channel(t, "room")
	e.install(t, ch, b.ID)

	task := map[string]any{"name": "task", "description": "Add a task",
		"labels": map[string]any{"fa": map[string]any{"name": "کار", "description": "افزودن کار"}}}
	wantStatus(t, e.asBot(t, "PUT", "/api/bots/me/commands", b.Token, map[string]any{"commands": []map[string]any{task}}), http.StatusOK)

	type items struct {
		Items []struct {
			Name   string                         `json:"name"`
			Labels map[string]models.CommandLabel `json:"labels"`
		} `json:"items"`
		Commands []struct {
			Labels map[string]models.CommandLabel `json:"labels"`
		} `json:"commands"`
	}
	var mine, inChat, card items
	resp := e.asBot(t, "GET", "/api/bots/me/commands", b.Token, nil)
	wantStatus(t, resp, http.StatusOK)
	readJSON(t, resp, &mine)
	resp = e.do(t, "GET", "/api/channels/"+ch+"/commands", e.admin, nil)
	wantStatus(t, resp, http.StatusOK)
	readJSON(t, resp, &inChat)
	resp = e.do(t, "GET", "/api/bots/"+b.ID+"/profile", e.admin, nil)
	wantStatus(t, resp, http.StatusOK)
	readJSON(t, resp, &card)
	if len(mine.Items) != 1 || mine.Items[0].Labels["fa"].Name != "کار" || len(inChat.Items) != 1 ||
		inChat.Items[0].Labels["fa"].Description != "افزودن کار" || len(card.Commands) != 1 || card.Commands[0].Labels["fa"].Name != "کار" {
		t.Fatalf("mine = %+v, chat = %+v, card = %+v", mine, inChat, card)
	}

	// A label is not a command name in an interaction.
	resp = e.do(t, "POST", "/api/channels/"+ch+"/interactions", e.admin, map[string]any{"type": "command", "bot_id": b.ID, "command": "کار"})
	wantStatus(t, resp, http.StatusBadRequest)

	bad := []map[string]any{task, {"name": "list", "description": "x", "labels": map[string]any{"fa": map[string]any{"name": "task"}}}}
	resp = e.asBot(t, "PUT", "/api/bots/me/commands", b.Token, map[string]any{"commands": bad})
	wantStatus(t, resp, http.StatusBadRequest)
	var fail struct {
		Code string `json:"code"`
	}
	readJSON(t, resp, &fail)
	if fail.Code != "command_invalid" {
		t.Fatalf("code = %q", fail.Code)
	}
}
