package tests

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"errors"
	"image"
	"image/color"
	"image/png"
	"io"
	"io/fs"
	"maps"
	"mime/multipart"
	"net/http"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"cove/backend/internal/api"
	"cove/backend/internal/botpkg"
	"cove/backend/internal/config"
	"cove/backend/internal/models"
	"cove/backend/internal/plugin"
	"cove/backend/internal/store"
)

// newPluginEnv checks and compiles bot code but does not run it: these tests are about installing, and a bot still
// starting when a test ends races with closing the runtime.
func newPluginEnv(t *testing.T) *pkgEnv {
	t.Helper()
	e := newPkgEnv(t)
	e.rt.SetActive(false)
	return e
}

func shade(t *testing.T, c uint8) []byte {
	t.Helper()
	img := image.NewRGBA(image.Rect(0, 0, 32, 32))
	for x := range 32 {
		for y := range 32 {
			img.Set(x, y, color.RGBA{R: c, G: 120, B: 200, A: 255})
		}
	}
	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

func themeFile(t *testing.T, id, author string) []byte {
	t.Helper()
	tokens := map[string]string{}
	for _, k := range strings.Fields("background card popover secondary muted accent border input") {
		tokens[k] = "0 0% 10%"
	}
	for _, k := range strings.Fields("foreground card-foreground popover-foreground secondary-foreground muted-foreground accent-foreground primary destructive ring") {
		tokens[k] = "0 0% 95%"
	}
	tokens["primary-foreground"], tokens["destructive-foreground"] = "0 0% 5%", "0 0% 5%"
	raw, _ := json.Marshal(map[string]any{"format": "cove-theme", "version": 1, "id": id, "name": map[string]string{"en": "Theme " + id},
		"author": author, "base": "dark", "tokens": tokens})
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	w, _ := zw.Create("theme.json")
	_, _ = w.Write(raw)
	_ = zw.Close()
	return buf.Bytes()
}

type pluginSpec struct {
	id, version  string
	bot          []byte
	themes       map[string]string // id -> author
	stickers     []string          // file names
	stickerShade uint8
	emoji        []string
	emojiShade   uint8
}

func fullSpec(t *testing.T) pluginSpec {
	return pluginSpec{
		id: "test.plugin.all", version: "1.0.0", bot: echoPackage(t),
		themes: map[string]string{"plug-night": "A"}, stickers: []string{"one.png", "two.png"}, stickerShade: 10,
		emoji: []string{"plug_party", "plug_wave"}, emojiShade: 40,
	}
}

func (s pluginSpec) build(t *testing.T) []byte {
	t.Helper()
	files := map[string][]byte{}
	parts := []map[string]string{}
	if s.bot != nil {
		files["bot/b.covebot"] = s.bot
		parts = append(parts, map[string]string{"type": "bot", "path": "bot/b.covebot"})
	}
	for id, author := range s.themes {
		files["themes/"+id+".covetheme"] = themeFile(t, id, author)
		parts = append(parts, map[string]string{"type": "theme", "id": id, "path": "themes/" + id + ".covetheme"})
	}
	if len(s.stickers) > 0 {
		items := []map[string]string{}
		for i, f := range s.stickers {
			shadeOf := s.stickerShade + uint8(i)
			files["packs/pals/"+f] = shade(t, shadeOf)
			items = append(items, map[string]string{"file": f, "emoji": "\U0001F600"})
		}
		raw, _ := json.Marshal(map[string]any{"name": "Pals", "items": items})
		files["packs/pals/pack.json"] = raw
		parts = append(parts, map[string]string{"type": "stickers", "path": "packs/pals"})
	}
	for i, n := range s.emoji {
		files["emoji/"+n+".png"] = shade(t, s.emojiShade+uint8(i))
	}
	if len(s.emoji) > 0 {
		parts = append(parts, map[string]string{"type": "emoji", "path": "emoji"})
	}
	raw, _ := json.Marshal(map[string]any{"schema": 1, "id": s.id, "name": "Everything", "version": s.version,
		"description": "Brings one of each.", "author": "Test", "parts": parts})
	files["plugin.json"] = raw
	data, err := botpkg.Pack(files, nil)
	if err != nil {
		t.Fatal(err)
	}
	return data
}

func (e *pkgEnv) inspectPlugin(t *testing.T, token string, file []byte) api.PluginInspectResponse {
	t.Helper()
	resp := e.upload(t, "POST", "/api/admin/plugins/inspect", token, file, nil)
	wantStatus(t, resp, http.StatusOK)
	var out api.PluginInspectResponse
	readJSON(t, resp, &out)
	return out
}

func (e *pkgEnv) approval(t *testing.T, file []byte) map[string]any {
	t.Helper()
	in := e.inspectPlugin(t, e.owner, file)
	return map[string]any{"sha256": in.SHA256, "permissions": in.Permissions, "password": testPassword}
}

func (e *pkgEnv) installPlugin(t *testing.T, file []byte) {
	t.Helper()
	resp := e.upload(t, "POST", "/api/admin/plugins", e.admin, file, e.approval(t, file))
	wantStatus(t, resp, http.StatusCreated)
	resp.Body.Close()
}

func (e *pkgEnv) updatePlugin(t *testing.T, id string, file []byte) *http.Response {
	t.Helper()
	return e.upload(t, "POST", "/api/admin/plugins/"+id+"/update", e.admin, file, e.approval(t, file))
}

// serverState is everything a plugin change could leave behind.
type serverState struct {
	Plugins, Packages, Packs, Items, Emoji, Bots, Files int
}

func (e *pkgEnv) state(t *testing.T) serverState {
	t.Helper()
	var s serverState
	plugins, _ := e.store.ListPlugins()
	recs, _ := e.store.ListBotPackages()
	packs, _ := e.store.ListPacks()
	for _, p := range packs {
		if p.ID == models.CustomEmojiPackID {
			continue
		}
		s.Packs++
		items, _ := e.store.ListPackItems(p.ID)
		s.Items += len(items)
	}
	emoji, _ := e.store.ListCustomEmoji()
	for _, u := range []string{"owner", "admin"} {
		bots, _ := e.store.ListBotsByOwner(e.userID(t, u))
		s.Bots += len(bots)
	}
	_ = filepath.WalkDir(filepath.Join(e.dataDir, "uploads"), func(_ string, d fs.DirEntry, err error) error {
		if err == nil && !d.IsDir() {
			s.Files++
		}
		return nil
	})
	s.Plugins, s.Packages, s.Emoji = len(plugins), len(recs), len(emoji)
	return s
}

func (e *pkgEnv) themes(t *testing.T) []api.ServerTheme {
	t.Helper()
	resp := e.do(t, "GET", "/api/themes", e.member, nil)
	wantStatus(t, resp, http.StatusOK)
	var out api.ServerThemeList
	readJSON(t, resp, &out)
	return out.Items
}

func (e *pkgEnv) emojiNames(t *testing.T) []string {
	t.Helper()
	resp := e.do(t, "GET", "/api/emoji/custom", e.member, nil)
	wantStatus(t, resp, http.StatusOK)
	var out struct {
		Items []struct {
			Name string `json:"name"`
		} `json:"items"`
	}
	readJSON(t, resp, &out)
	names := []string{}
	for _, x := range out.Items {
		names = append(names, x.Name)
	}
	return names
}

func (e *pkgEnv) record(t *testing.T) *models.Plugin {
	t.Helper()
	p, err := e.store.GetPlugin("test.plugin.all")
	if err != nil {
		t.Fatal(err)
	}
	return p
}

func (e *pkgEnv) wantCode(t *testing.T, resp *http.Response, status int, key string) {
	t.Helper()
	body, _ := io.ReadAll(resp.Body)
	resp.Body.Close()
	if resp.StatusCode != status || !strings.Contains(string(body), key) {
		t.Fatalf("got %d %s, want %d %s", resp.StatusCode, body, status, key)
	}
}

func TestPlugins_Lifecycle(t *testing.T) {
	e := newPluginEnv(t)
	spec := fullSpec(t)
	file := spec.build(t)

	in := e.inspectPlugin(t, e.admin, file)
	if in.Contents.Bot == nil || len(in.Contents.Themes) != 1 || len(in.Contents.Stickers) != 1 || len(in.Contents.Emoji) != 2 ||
		!in.NeedsPassword || in.Signed || len(in.Conflicts) != 0 || in.Blocked != "" || in.Existing != nil {
		t.Fatalf("inspect = %+v", in)
	}
	before := e.state(t)

	// Nothing is created without the password, the reviewed digest and the exact permissions.
	ok := map[string]any{"sha256": in.SHA256, "permissions": in.Permissions, "password": testPassword}
	for name, c := range map[string]struct {
		field  string
		value  any
		status int
		key    string
	}{
		"password":    {"password", "wrong-password-here", http.StatusForbidden, "error"},
		"digest":      {"sha256", "00", http.StatusConflict, "plugins.errors.changed"},
		"permissions": {"permissions", models.BotPermissions{}, http.StatusConflict, "bot_package_permissions_not_approved"},
	} {
		appr := maps.Clone(ok)
		appr[c.field] = c.value
		resp := e.upload(t, "POST", "/api/admin/plugins", e.admin, file, appr)
		if resp.StatusCode != c.status {
			t.Fatalf("%s: %d, want %d", name, resp.StatusCode, c.status)
		}
		e.wantCode(t, resp, c.status, c.key)
	}
	if got := e.state(t); got != before {
		t.Fatalf("a refused install left %+v, was %+v", got, before)
	}

	e.installPlugin(t, file)
	rec := e.record(t)
	if rec.State != models.PluginActive || !rec.Enabled || rec.Bot == nil || len(rec.Packs) != 1 || len(rec.Emoji) != 2 {
		t.Fatalf("record = %+v", rec)
	}
	b, err := e.store.GetBot(rec.Bot.BotID)
	if err != nil || b.Disabled || b.PluginID != rec.ID {
		t.Fatalf("bot = %+v, %v", b, err)
	}
	if got := e.emojiNames(t); len(got) != 2 {
		t.Fatalf("emoji = %v", got)
	}
	themes := e.themes(t)
	if len(themes) != 1 || themes[0].ID != "plug-night" || themes[0].PluginID != rec.ID {
		t.Fatalf("themes = %+v", themes)
	}
	dl := e.do(t, "GET", "/api/themes/plug-night/"+themes[0].SHA256, e.member, nil)
	body, _ := io.ReadAll(dl.Body)
	dl.Body.Close()
	if dl.StatusCode != http.StatusOK || !bytes.Equal(body, themeFile(t, "plug-night", "A")) || dl.Header.Get("X-Content-Type-Options") != "nosniff" {
		t.Fatalf("theme download %d, %d bytes", dl.StatusCode, len(body))
	}
	e.wantCode(t, e.do(t, "GET", "/api/themes/plug-night/0000", e.member, nil), http.StatusNotFound, "plugins.errors.not_found")

	list := e.do(t, "GET", "/api/admin/plugins", e.admin, nil)
	wantStatus(t, list, http.StatusOK)
	var l api.PluginListResponse
	readJSON(t, list, &l)
	want := api.PluginParts{Bot: true, Themes: 1, Stickers: 1, Emoji: 2}
	if len(l.Items) != 1 || l.Items[0].Source != "plugin" || l.Items[0].Parts != want || !l.CanInstall {
		t.Fatalf("list = %+v", l)
	}

	// Installing twice, or another plugin that wants the same names, is refused and says which.
	e.wantCode(t, e.upload(t, "POST", "/api/admin/plugins", e.admin, file, e.approval(t, file)), http.StatusConflict, `"kind":"plugin"`)
	other := spec
	other.id, other.bot, other.themes, other.stickers = "test.plugin.other", nil, nil, nil
	of := other.build(t)
	if c := e.inspectPlugin(t, e.admin, of).Conflicts; len(c) != 2 || c[0].Kind != "emoji" || c[0].Name != "plug_party" {
		t.Fatalf("conflicts = %+v", c)
	}
	e.wantCode(t, e.upload(t, "POST", "/api/admin/plugins", e.admin, of, e.approval(t, of)), http.StatusConflict, "plugins.errors.conflict")

	// The old screens do not change what the plugin owns.
	pack := rec.Packs[0]
	for _, c := range []struct {
		method, path string
		body         any
	}{
		{"PATCH", "/api/admin/packs/" + pack.PackID, map[string]any{"enabled": false}},
		{"PATCH", "/api/admin/packs/" + pack.PackID, map[string]any{"name": "Mine now"}},
		{"DELETE", "/api/admin/packs/" + pack.PackID, nil},
		{"DELETE", "/api/admin/packs/" + pack.PackID + "/items/" + pack.Items[0].ItemID, nil},
		{"DELETE", "/api/admin/emoji/plug_wave", nil},
		{"DELETE", "/api/admin/bot-packages/" + rec.Bot.BotID, nil},
		{"PATCH", "/api/admin/bot-packages/" + rec.Bot.BotID, map[string]any{"enabled": false}},
		{"DELETE", "/api/bots/" + rec.Bot.BotID, nil},
		{"PATCH", "/api/bots/" + rec.Bot.BotID, map[string]any{"disabled": true}},
	} {
		e.wantCode(t, e.do(t, c.method, c.path, e.admin, c.body), http.StatusConflict, "plugins.errors.owned")
	}

	// A moderator may switch it off, not on.
	mod := e.seedModerator(t, e.owner)
	wantStatus(t, e.do(t, "PATCH", "/api/admin/plugins/"+rec.ID, mod, map[string]any{"enabled": false}), http.StatusOK)
	if b, _ := e.store.GetBot(rec.Bot.BotID); !b.Disabled {
		t.Fatal("the bot is still on")
	}
	if got := e.emojiNames(t); len(got) != 0 || len(e.themes(t)) != 0 || e.store.CustomEmojiExists("plug_wave") {
		t.Fatalf("switched off, but emoji %v or themes are still served", got)
	}
	if p, _ := e.store.GetPack(pack.PackID); p.Enabled {
		t.Fatal("the pack is still on")
	}
	e.wantCode(t, e.do(t, "PATCH", "/api/admin/plugins/"+rec.ID, mod, map[string]any{"enabled": true}), http.StatusForbidden, "bot_install_admin_only")
	e.wantCode(t, e.do(t, "PATCH", "/api/admin/plugins/"+rec.ID, e.admin, map[string]any{"enabled": true}), http.StatusForbidden, "error")
	wantStatus(t, e.do(t, "PATCH", "/api/admin/plugins/"+rec.ID, e.admin, map[string]any{"enabled": true, "password": testPassword}), http.StatusOK)
	if got := e.emojiNames(t); len(got) != 2 || len(e.themes(t)) != 1 {
		t.Fatalf("switched on again, emoji = %v", got)
	}

	// Removal takes everything, but a sticker that was sent stays viewable.
	wantStatus(t, e.do(t, "DELETE", "/api/admin/plugins/"+rec.ID, e.admin, nil), http.StatusOK)
	got := e.state(t)
	got.Files -= len(pack.Items)
	if got != before {
		t.Fatalf("removal left %+v, was %+v", got, before)
	}
	img := e.do(t, "GET", "/api/files/"+pack.Items[0].FileID, e.member, nil)
	img.Body.Close()
	if img.StatusCode != http.StatusOK {
		t.Fatalf("a sent sticker answers %d after removal", img.StatusCode)
	}
	e.installPlugin(t, file) // every name is free again
}

func TestPlugins_Roles(t *testing.T) {
	e := newPluginEnv(t)
	file := fullSpec(t).build(t)
	e.installPlugin(t, file)
	mod := e.seedModerator(t, e.owner)
	appr := e.approval(t, file)
	routes := []struct {
		method, path string
		upload       bool
		body         any
		// who is refused
		mod bool
	}{
		{"GET", "/api/admin/plugins", false, nil, false},
		{"POST", "/api/admin/plugins/inspect", true, nil, true},
		{"POST", "/api/admin/plugins", true, nil, true},
		{"POST", "/api/admin/plugins/test.plugin.all/update", true, nil, true},
		{"PATCH", "/api/admin/plugins/test.plugin.all", false, map[string]any{"enabled": true, "password": testPassword}, true},
		{"DELETE", "/api/admin/plugins/test.plugin.all", false, nil, true},
	}
	before := e.state(t)
	for _, r := range routes {
		call := func(token string) int {
			var resp *http.Response
			if r.upload {
				resp = e.upload(t, r.method, r.path, token, file, appr)
			} else {
				resp = e.do(t, r.method, r.path, token, r.body)
			}
			resp.Body.Close()
			return resp.StatusCode
		}
		if got := call(e.member); got != http.StatusForbidden {
			t.Errorf("member %s %s = %d", r.method, r.path, got)
		}
		if got := call(""); got != http.StatusUnauthorized {
			t.Errorf("anonymous %s %s = %d", r.method, r.path, got)
		}
		if got := call(mod); r.mod && got != http.StatusForbidden || !r.mod && got != http.StatusOK {
			t.Errorf("moderator %s %s = %d", r.method, r.path, got)
		}
	}
	for _, path := range []string{"/api/themes", "/api/themes/plug-night/00"} {
		resp := e.do(t, "GET", path, "", nil)
		resp.Body.Close()
		if resp.StatusCode != http.StatusUnauthorized {
			t.Errorf("anonymous GET %s = %d", path, resp.StatusCode)
		}
	}
	if got := e.state(t); got != before {
		t.Fatalf("refused calls changed %+v to %+v", before, got)
	}
}

func TestPlugins_BotSettingsApply(t *testing.T) {
	e := newPluginEnv(t)
	file := fullSpec(t).build(t)
	e.setBots(func(c *config.BotsConfig) { c.Uploads.CodeEnabled = false })
	if got := e.inspectPlugin(t, e.admin, file).Blocked; got != "code_disabled" {
		t.Fatalf("blocked = %q", got)
	}
	e.wantCode(t, e.upload(t, "POST", "/api/admin/plugins", e.admin, file, e.approval(t, file)), http.StatusForbidden, "bot_code_disabled")

	e.setBots(func(c *config.BotsConfig) { c.Uploads.CodeEnabled, c.Uploads.RequireSignature = true, true })
	e.wantCode(t, e.upload(t, "POST", "/api/admin/plugins/inspect", e.admin, file, nil), http.StatusBadRequest, "plugins.errors.package_unsigned")
}

// failingAt makes the n-th step of a plugin change fail with err and returns the steps seen.
func (e *pkgEnv) failingAt(n int, err error) *[]string {
	seen := []string{}
	e.handler.PluginStep = func(step string) error {
		seen = append(seen, step)
		if len(seen) == n {
			return err
		}
		return nil
	}
	return &seen
}

func TestPlugins_InstallIsAllOrNothing(t *testing.T) {
	for name, fault := range map[string]error{"error": errors.New("injected"), "crash": api.ErrPluginCrash} {
		t.Run(name, func(t *testing.T) {
			e := newPluginEnv(t)
			file := fullSpec(t).build(t)
			appr := e.approval(t, file)
			before := e.state(t)
			steps := map[string]bool{}
			for n := 1; ; n++ {
				seen := e.failingAt(n, fault)
				resp := e.upload(t, "POST", "/api/admin/plugins", e.admin, file, appr)
				resp.Body.Close()
				if len(*seen) < n {
					if resp.StatusCode != http.StatusCreated {
						t.Fatalf("install = %d", resp.StatusCode)
					}
					break
				}
				steps[(*seen)[n-1]] = true
				if resp.StatusCode != http.StatusInternalServerError {
					t.Fatalf("step %d %s: %d", n, (*seen)[n-1], resp.StatusCode)
				}
				if fault == api.ErrPluginCrash {
					if len(e.themes(t)) != 0 {
						t.Fatalf("step %d: a half installed theme is served", n)
					}
					e.handler.RecoverPlugins()
				}
				if got := e.state(t); got != before {
					t.Fatalf("step %d %s left %+v, was %+v", n, (*seen)[n-1], got, before)
				}
			}
			for _, s := range strings.Fields("record bot theme pack sticker emoji switch") {
				if !steps[s] {
					t.Errorf("no failure was injected at %s", s)
				}
			}
		})
	}
}

// snapshot is everything an update may change, in a form that can be compared.
func (e *pkgEnv) snapshot(t *testing.T) string {
	t.Helper()
	p := e.record(t)
	p.UpdatedAt = p.InstalledAt
	out := []any{p, e.state(t)}
	if p.Bot != nil {
		b, _ := e.store.GetBot(p.Bot.BotID)
		rec, _ := e.store.GetBotPackage(p.Bot.BotID)
		u, _ := e.store.GetUser(p.Bot.BotID)
		cmds, _ := e.store.ListBotCommands(p.Bot.BotID, store.GlobalScope)
		out = append(out, b, rec.Version, rec.PackageSHA256, rec.WasmPath, u.AvatarID, len(cmds))
	}
	for _, pk := range p.Packs {
		pack, _ := e.store.GetPack(pk.PackID)
		items, _ := e.store.ListPackItems(pk.PackID)
		out = append(out, pack.Name, pack.Enabled, items)
	}
	emoji, _ := e.store.ListCustomEmoji()
	raw, _ := json.Marshal(append(out, emoji))
	return string(raw)
}

func nextSpec(t *testing.T) pluginSpec {
	s := fullSpec(t)
	s.version = "1.1.0"
	s.themes = map[string]string{"plug-night": "B", "plug-day": "A"}
	s.stickers, s.stickerShade = []string{"two.png", "three.png"}, 90
	s.emoji, s.emojiShade = []string{"plug_wave", "plug_new"}, 200
	return s
}

func TestPlugins_UpdateKeepsDataAndIDs(t *testing.T) {
	e := newPluginEnv(t)
	first := fullSpec(t).build(t)
	e.installPlugin(t, first)
	old := e.record(t)
	rec, _ := e.store.GetBotPackage(old.Bot.BotID)
	installedAt := rec.InstalledAt

	e.wantCode(t, e.updatePlugin(t, old.ID, first), http.StatusConflict, "plugins.errors.not_newer")
	next := nextSpec(t).build(t)
	if x := e.inspectPlugin(t, e.admin, next).Existing; x == nil || !x.IsUpdate || x.Version != "1.0.0" {
		t.Fatalf("existing = %+v", x)
	}
	wantStatus(t, e.updatePlugin(t, old.ID, next), http.StatusOK)

	got := e.record(t)
	if got.Version != "1.1.0" || got.State != models.PluginActive || got.Undo != nil || got.Trash != nil {
		t.Fatalf("record = %+v", got)
	}
	rec, err := e.store.GetBotPackage(old.Bot.BotID)
	if err != nil || got.Bot.BotID != old.Bot.BotID || !rec.InstalledAt.Equal(installedAt) {
		t.Fatalf("the bot was replaced: %v", err)
	}
	items, _ := e.store.ListPackItems(old.Packs[0].PackID)
	if got.Packs[0].PackID != old.Packs[0].PackID || len(items) != 2 || items[0].ID != old.Packs[0].Items[1].ItemID {
		t.Fatalf("sticker ids changed: %+v", items)
	}
	wave, _ := e.store.GetCustomEmojiByName("plug_wave")
	if wave.ID != old.Emoji[1].ItemID || e.store.CustomEmojiExists("plug_party") || !e.store.CustomEmojiExists("plug_new") {
		t.Fatalf("emoji = %v", e.emojiNames(t))
	}
	if len(e.themes(t)) != 2 {
		t.Fatalf("themes = %+v", e.themes(t))
	}
	// Stickers sent before the update still show; the replaced theme and emoji files are gone.
	for _, it := range old.Packs[0].Items {
		img := e.do(t, "GET", "/api/files/"+it.FileID, e.member, nil)
		img.Body.Close()
		if img.StatusCode != http.StatusOK {
			t.Fatalf("sticker %s = %d", it.Name, img.StatusCode)
		}
	}
	img := e.do(t, "GET", "/api/files/"+old.Emoji[0].FileID, e.member, nil)
	img.Body.Close()
	if img.StatusCode != http.StatusNotFound {
		t.Fatalf("a removed emoji's file = %d", img.StatusCode)
	}
}

func TestPlugins_UpdateIsAllOrNothing(t *testing.T) {
	for name, fault := range map[string]error{"error": errors.New("injected"), "crash": api.ErrPluginCrash} {
		t.Run(name, func(t *testing.T) {
			e := newPluginEnv(t)
			e.installPlugin(t, fullSpec(t).build(t))
			spec := nextSpec(t)
			spec.bot = nil // the update also drops the bot
			next := spec.build(t)
			appr := e.approval(t, next)
			before := e.snapshot(t)
			for n := 1; ; n++ {
				seen := e.failingAt(n, fault)
				resp := e.upload(t, "POST", "/api/admin/plugins/test.plugin.all/update", e.admin, next, appr)
				resp.Body.Close()
				if len(*seen) < n {
					if resp.StatusCode != http.StatusOK {
						t.Fatalf("update = %d", resp.StatusCode)
					}
					break
				}
				if fault == api.ErrPluginCrash {
					e.handler.RecoverPlugins()
				}
				if after := e.snapshot(t); after != before {
					t.Fatalf("step %d %s did not roll back:\n%s\n%s", n, (*seen)[n-1], before, after)
				}
			}
			if p := e.record(t); p.Bot != nil {
				t.Fatalf("the dropped bot is still recorded: %+v", p.Bot)
			}
			if st := e.state(t); st.Packages != 0 || st.Bots != 0 {
				t.Fatalf("the dropped bot is still there: %+v", st)
			}
		})
	}
}

func rulesBot(t *testing.T, version, reply string) []byte {
	t.Helper()
	manifest := `{"schema":1,"id":"test.rules.plug","name":"Plug rules","version":"` + version + `","description":"Answers.","author":"Test","kind":"rules","username":"plug_rules_bot"}`
	rules := `{"kind":"commands","definition":{"commands":[{"name":"hello","description":"Say hello","reply":"` + reply + `"}]}}`
	data, err := botpkg.Pack(map[string][]byte{botpkg.FileManifest: []byte(manifest), botpkg.FileRules: []byte(rules)}, nil)
	if err != nil {
		t.Fatal(err)
	}
	return data
}

func TestPlugins_UpdateOfTheBot(t *testing.T) {
	e := newPluginEnv(t)
	spec := fullSpec(t)
	spec.bot = rulesBot(t, "1.0.0", "one")
	e.installPlugin(t, spec.build(t))
	before := e.snapshot(t)

	spec.version, spec.bot = "2.0.0", rulesBot(t, "1.1.0", "two")
	next := spec.build(t)
	appr := e.approval(t, next)
	for n := 1; ; n++ {
		seen := e.failingAt(n, errors.New("injected"))
		resp := e.upload(t, "POST", "/api/admin/plugins/test.plugin.all/update", e.admin, next, appr)
		resp.Body.Close()
		if len(*seen) < n {
			if resp.StatusCode != http.StatusOK {
				t.Fatalf("update = %d", resp.StatusCode)
			}
			break
		}
		if after := e.snapshot(t); after != before {
			t.Fatalf("step %d %s did not roll back:\n%s\n%s", n, (*seen)[n-1], before, after)
		}
	}
	rec, _ := e.store.GetBotPackage(e.record(t).Bot.BotID)
	if rec.Version != "1.1.0" {
		t.Fatalf("bot version = %s", rec.Version)
	}
}

func TestPlugins_InstallerDeletesAccount(t *testing.T) {
	e := newPluginEnv(t)
	e.installPlugin(t, fullSpec(t).build(t))
	rec := e.record(t)
	wantStatus(t, e.do(t, "DELETE", "/api/users/me", e.admin, map[string]string{"password": testPassword}), http.StatusOK)

	b, err := e.store.GetBot(rec.Bot.BotID)
	if err != nil || b.OwnerID != e.userID(t, "owner") {
		t.Fatalf("bot = %+v, %v", b, err)
	}
	if len(e.emojiNames(t)) != 2 || len(e.themes(t)) != 1 {
		t.Fatal("the plugin lost parts with its installer")
	}
	wantStatus(t, e.do(t, "DELETE", "/api/admin/plugins/"+rec.ID, e.owner, nil), http.StatusOK)
	if _, err := e.store.GetBot(rec.Bot.BotID); err == nil {
		t.Fatal("the bot survived")
	}
}

// The reader of the outer file is not the reader of uploads, so a plugin is no bot and a bot is no plugin.
func TestPlugins_OtherFilesAreRefused(t *testing.T) {
	e := newPluginEnv(t)
	bot := rulesPackage(t)
	resp := e.upload(t, "POST", "/api/admin/plugins/inspect", e.admin, bot, nil)
	e.wantCode(t, resp, http.StatusBadRequest, "plugins.errors.package_")
	resp = e.upload(t, "POST", "/api/admin/bot-packages/inspect", e.admin, fullSpec(t).build(t), nil)
	e.wantCode(t, resp, http.StatusRequestEntityTooLarge, "admin.errors.bot_package_")
	if _, err := plugin.Read(bot, plugin.Options{}); err == nil {
		t.Fatal("a .covebot read as a plugin")
	}
	var buf bytes.Buffer
	mw := multipart.NewWriter(&buf)
	_ = mw.Close()
	req, _ := http.NewRequest("POST", e.srv.URL+"/api/admin/plugins/inspect", &buf)
	req.Header.Set("Content-Type", mw.FormDataContentType())
	req.Header.Set("Authorization", "Bearer "+e.admin)
	r2, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	e.wantCode(t, r2, http.StatusBadRequest, "plugins.errors.no_file")
}

func TestPlugins_UpdateRefusedAfterFailedRecovery(t *testing.T) {
	e := newPluginEnv(t)
	spec := fullSpec(t)
	spec.bot = nil
	before := e.state(t)
	e.installPlugin(t, spec.build(t))
	sent := 0
	for _, pk := range e.record(t).Packs {
		sent += len(pk.Items)
	}

	// An update that stops at its last step, and cannot be undone.
	next := nextSpec(t).build(t)
	appr := e.approval(t, next)
	e.handler.PluginStep = func(step string) error {
		if step == "switch" {
			return api.ErrPluginCrash
		}
		return nil
	}
	resp := e.upload(t, "POST", "/api/admin/plugins/test.plugin.all/update", e.admin, next, appr)
	resp.Body.Close()
	e.handler.PluginStep = nil
	rec := e.record(t)
	rec.Undo.Previous = nil
	if err := e.store.SavePlugin(rec); err != nil {
		t.Fatal(err)
	}

	e.wantCode(t, e.upload(t, "POST", "/api/admin/plugins/test.plugin.all/update", e.admin, next, appr), http.StatusInternalServerError, "plugins.errors.failed")
	if got := e.record(t); got.State != models.PluginUpdating || got.Undo == nil {
		t.Fatalf("record = %+v", got)
	}
	// Removal takes what the update had added too.
	wantStatus(t, e.do(t, "DELETE", "/api/admin/plugins/test.plugin.all", e.admin, nil), http.StatusOK)
	got := e.state(t)
	got.Files -= sent
	if got != before {
		t.Fatalf("removal left %+v, was %+v", got, before)
	}
}

func TestPlugins_BotSettingsWaitForAnUpdate(t *testing.T) {
	e := newPluginEnv(t)
	spec := fullSpec(t)
	spec.bot = rulesBot(t, "1.0.0", "one")
	e.installPlugin(t, spec.build(t))
	botID := e.record(t).Bot.BotID
	spec.version, spec.bot = "2.0.0", rulesBot(t, "1.1.0", "two")
	next := spec.build(t)
	appr := e.approval(t, next)

	patched := make(chan int, 1)
	e.handler.PluginStep = func(step string) error {
		if step != "record" {
			return nil
		}
		req := newJSONReq(t, "PATCH", e.srv.URL+"/api/admin/bot-packages/"+botID, e.admin, jsonBody(t, map[string]any{"settings": map[string]any{}}))
		go func() {
			resp, err := http.DefaultClient.Do(req)
			if err != nil {
				patched <- 0
				return
			}
			resp.Body.Close()
			patched <- resp.StatusCode
		}()
		select {
		case code := <-patched:
			t.Errorf("the bot was changed while its plugin was updating: %d", code)
			patched <- code
		case <-time.After(500 * time.Millisecond):
		}
		return nil
	}
	resp := e.upload(t, "POST", "/api/admin/plugins/test.plugin.all/update", e.admin, next, appr)
	wantStatus(t, resp, http.StatusOK)
	resp.Body.Close()
	if code := <-patched; code != http.StatusOK {
		t.Fatalf("patch = %d", code)
	}
	if rec, _ := e.store.GetBotPackage(botID); rec.Version != "1.1.0" {
		t.Fatalf("bot version = %s", rec.Version)
	}
}
