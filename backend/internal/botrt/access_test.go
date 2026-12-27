package botrt

import (
	"context"
	"encoding/json"
	"path/filepath"
	"slices"
	"testing"

	"cove/backend/internal/botpkg"
	"cove/backend/internal/bots"
	"cove/backend/internal/config"
	"cove/backend/internal/models"
)

func TestOverrideLimits(t *testing.T) {
	pol := config.DefaultBotUploads()
	base := models.BotLimits{CallMS: 1000, MemoryMB: 32, CallsPerMinute: 60, CPUSecPerMinute: 10, HTTPPerMinute: 10}
	got := Override(base, &models.BotLimitOverride{CallMS: 2000, MemoryMB: 16, CallsPerMinute: 1_000_000, StorageKB: 64}, models.BotPermissions{}, pol)
	want := base
	want.CallMS, want.MemoryMB, want.CallsPerMinute = 2000, 16, pol.MaxCallsPerMinute
	if got != want { // storage is not granted to a bot that never asked
		t.Fatalf("got %+v want %+v", got, want)
	}
	if got := Override(base, &models.BotLimitOverride{StorageKB: 64}, models.BotPermissions{StorageKB: 32}, pol); got.StorageKB != 64 {
		t.Fatalf("storage = %d", got.StorageKB)
	}
	if got := Override(base, nil, models.BotPermissions{}, pol); got != base {
		t.Fatalf("no override changed the limits: %+v", got)
	}
}

func TestTranslator_RestrictedCommandsDoNotReachTheBot(t *testing.T) {
	m := &botpkg.Manifest{Commands: []botpkg.Command{{Name: "secret", Access: "bot_admins"}, {Name: "mod", Access: "chat_admins"}}}
	msg := func(text, chatRole, botRole string) json.RawMessage {
		raw, _ := json.Marshal(bots.MessageDTO{ChannelID: "c", Type: "text", Content: text, Author: bots.Author{ID: "u", ChatRole: chatRole, BotRole: botRole}})
		return raw
	}
	// With and without the commands event: never a command, never a plain message instead.
	for _, events := range [][]string{{"commands", "messages"}, {"messages"}} {
		tr := newTranslator("b", "bot", models.BotPermissions{Events: events}, m)
		for _, c := range []struct {
			text, chat, bot string
			ok              bool
		}{
			{"/secret x", "owner", "", false}, {"  !SECRET\nx", "admin", "", false}, {"/secret", "member", "owner", true},
			{"/mod", "member", "", false}, {"/mod", "admin", "", true}, {"/mod", "member", "admin", true},
			{"/secretly", "member", "", true},
		} {
			if _, ok := tr.translate(bots.EventMessageCreate, msg(c.text, c.chat, c.bot)); ok != c.ok {
				t.Errorf("events %v, %q chat=%s bot=%s: delivered=%v", events, c.text, c.chat, c.bot, ok)
			}
		}
	}
}

// get_member must only be imported by bots that call GetMember: a module importing it does not load on older servers.
func TestSDK_ImportsGetMemberOnlyWhenUsed(t *testing.T) {
	imports := func(wasm []byte) []string {
		info, err := CheckModule(context.Background(), testCache, wasm)
		if err != nil {
			t.Fatal(err)
		}
		return info.Imports
	}
	if !slices.Contains(imports(guest(t)), "cove_v1.get_member") {
		t.Fatal("the guest calls GetMember but does not import get_member")
	}
	dir, _ := filepath.Abs("../../../examples/bots/echo")
	echo, err := botpkg.BuildWasm(context.Background(), dir)
	if err != nil {
		t.Fatal(err)
	}
	got := imports(echo)
	if slices.Contains(got, "cove_v1.get_member") || !slices.Contains(got, "cove_v1.send_message") {
		t.Fatalf("echo imports %v", got)
	}
}
