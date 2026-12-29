package tests

import (
	"net/http"
	"testing"

	"cove/backend/internal/marketplace"
)

func TestMarketplace_AnAppIsListedButNotInstalled(t *testing.T) {
	t.Parallel()
	m := newMPEnv(t)
	m.catMu.Lock()
	m.catalog.Bots = append(m.catalog.Bots, marketplace.Entry{
		ID: "org.example.board", Name: "Board", Username: "board", Short: "A task board", Author: "Example",
		Version: "1.0.0", Category: "productivity", Avatar: "board.png", Kind: marketplace.KindApp,
		Definition: marketplace.Definition{ConnectPath: "/cove/connect"},
	})
	m.catMu.Unlock()

	var list struct {
		Items []struct {
			ID          string     `json:"id"`
			Kind        string     `json:"kind"`
			ConnectPath string     `json:"connect_path"`
			Installs    []struct{} `json:"installs"`
		} `json:"items"`
	}
	r := m.do(t, "GET", "/api/admin/marketplace", m.admin, nil)
	wantStatus(t, r, http.StatusOK)
	readJSON(t, r, &list)
	found := false
	for _, it := range list.Items {
		if it.ID != "org.example.board" {
			if it.ConnectPath != "" {
				t.Errorf("%s has a connect path", it.ID)
			}
			continue
		}
		found = true
		if it.Kind != marketplace.KindApp || it.ConnectPath != "/cove/connect" || it.Installs == nil || len(it.Installs) != 0 {
			t.Fatalf("app = %+v", it)
		}
	}
	if !found {
		t.Fatal("the app is not listed")
	}

	resp := m.do(t, "POST", "/api/admin/marketplace/install", m.admin, map[string]any{"id": "org.example.board"})
	wantStatus(t, resp, http.StatusBadRequest)
	var fail struct {
		Error string `json:"error"`
		Code  string `json:"code"`
	}
	readJSON(t, resp, &fail)
	if fail.Error != "admin.errors.marketplace_connect_only" || fail.Code != "validation_failed" {
		t.Fatalf("refusal = %+v", fail)
	}
	if got := m.installed(t); len(got) != 0 {
		t.Fatalf("installed = %+v", got)
	}
}
