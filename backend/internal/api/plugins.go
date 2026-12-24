package api

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"slices"
	"strings"
	"time"

	"github.com/google/uuid"

	"cove/backend/internal/apistd"
	"cove/backend/internal/botpkg"
	"cove/backend/internal/botrt"
	"cove/backend/internal/logger"
	"cove/backend/internal/marketplace"
	"cove/backend/internal/models"
	"cove/backend/internal/plugin"
	"cove/backend/internal/store"
)

// Plugins (docs/plugins.md): one .coveplugin brings a bot, themes, sticker packs and custom emoji. One change runs at
// a time, across a cluster too. A change notes what it is about to create before creating it, so a failure or a
// crash leaves nothing behind.

// ErrPluginCrash, returned by Handler.PluginStep, stops a plugin change the way a crash would: nothing is undone.
// For tests.
var ErrPluginCrash = errors.New("plugin: simulated crash")

const themeMIME = "application/vnd.cove.theme+zip"

// ---- Shapes -------------------------------------------------------------------------------------------------------- //

// PluginApproval is what the admin approved, sent with the file as the `approval` form field.
type PluginApproval struct {
	// SHA256 is the digest inspect answered, so the file reviewed is the file installed.
	SHA256 string `json:"sha256"`
	// Permissions must be exactly what the bot asks for (on update only when it asks for more than before).
	Permissions models.BotPermissions `json:"permissions"`
	Settings    map[string]any        `json:"settings"`
	// Password is needed when the plugin has code.
	Password string `json:"password,omitempty"`
	// Channels, Username and Listed are for a new bot, as for an uploaded bot.
	Channels []string `json:"channels,omitempty"`
	Username string   `json:"username,omitempty"`
	Listed   *bool    `json:"listed,omitempty"`
}

// PluginPatchRequest switches a plugin on or off.
type PluginPatchRequest struct {
	Enabled  *bool  `json:"enabled"`
	Password string `json:"password,omitempty"`
}

// PluginParts counts what one entry of the list holds.
type PluginParts struct {
	Bot      bool `json:"bot"`
	Themes   int  `json:"themes"`
	Stickers int  `json:"stickers"`
	Emoji    int  `json:"emoji"`
}

// PluginListItem is one thing installed on the server: a plugin, an uploaded bot, a marketplace bot or a sticker
// pack the admins made.
type PluginListItem struct {
	ID              string      `json:"id"`
	Source          string      `json:"source" enums:"plugin,package,marketplace,manual"`
	Name            string      `json:"name"`
	Version         string      `json:"version"`
	Author          string      `json:"author"`
	Signed          bool        `json:"signed"`
	Verified        bool        `json:"verified"`
	Enabled         bool        `json:"enabled"`
	Parts           PluginParts `json:"parts"`
	UpdateAvailable bool        `json:"update_available"`
	// NeedsPassword says switching it on asks for the password (a plugin with code).
	NeedsPassword bool `json:"needs_password"`
}

// PluginListResponse lists what is installed. CanInstall is false for moderators.
type PluginListResponse struct {
	CanInstall bool             `json:"can_install"`
	Items      []PluginListItem `json:"items"`
}

// PluginBotView is the bot inside a plugin.
type PluginBotView struct {
	ID        string              `json:"id"`
	Name      string              `json:"name"`
	Version   string              `json:"version"`
	Kind      string              `json:"kind"`
	HasCode   bool                `json:"has_code"`
	Username  string              `json:"username"`
	AvatarURL string              `json:"avatar_url,omitempty"`
	Granted   models.BotLimits    `json:"limits"`
	Commands  []BotPackageCommand `json:"commands"`
}

// PluginThemeView is a theme inside a plugin.
type PluginThemeView struct {
	ID     string            `json:"id"`
	Name   map[string]string `json:"name"`
	Author string            `json:"author,omitempty"`
	Base   string            `json:"base"`
}

// PluginPackView is a sticker pack inside a plugin.
type PluginPackView struct {
	ID          string `json:"id"`
	Name        string `json:"name"`
	Description string `json:"description,omitempty"`
	License     string `json:"license,omitempty"`
	Attribution string `json:"attribution,omitempty"`
	Items       int    `json:"items"`
}

// PluginContents is what a plugin brings.
type PluginContents struct {
	Bot      *PluginBotView    `json:"bot"`
	Themes   []PluginThemeView `json:"themes"`
	Stickers []PluginPackView  `json:"stickers"`
	Emoji    []string          `json:"emoji"`
}

// PluginConflict is a name that something else on the server already has.
type PluginConflict struct {
	Kind string `json:"kind" enums:"plugin,theme,emoji,bot"`
	Name string `json:"name"`
}

// PluginExisting says the plugin is installed already, so this file is an update.
type PluginExisting struct {
	Version        string      `json:"version"`
	IsUpdate       bool        `json:"is_update"`
	SameVersion    bool        `json:"same_version"`
	PermissionDiff botpkg.Diff `json:"permission_diff"`
	NewSettings    []string    `json:"new_settings"`
}

// PluginInspectResponse is what the admin reviews.
type PluginInspectResponse struct {
	SHA256           string                `json:"sha256"`
	ID               string                `json:"id"`
	Name             string                `json:"name"`
	Version          string                `json:"version"`
	Description      string                `json:"description"`
	Author           string                `json:"author"`
	License          string                `json:"license,omitempty"`
	Homepage         string                `json:"homepage,omitempty"`
	MinServerVersion string                `json:"min_server_version,omitempty"`
	Signed           bool                  `json:"signed"`
	Verified         bool                  `json:"verified"`
	SignaturePresent bool                  `json:"signature_present"`
	Contents         PluginContents        `json:"contents"`
	Permissions      models.BotPermissions `json:"permissions"`
	Settings         []BotPackageSetting   `json:"settings"`
	Conflicts        []PluginConflict      `json:"conflicts"`
	NeedsPassword    bool                  `json:"needs_password"`
	// Blocked says why it cannot be installed now: uploads_disabled, code_disabled, limit_reached.
	Blocked  string          `json:"blocked,omitempty"`
	Existing *PluginExisting `json:"existing,omitempty"`
}

// ServerTheme is a theme a plugin put on the server; people choose it themselves.
type ServerTheme struct {
	ID         string            `json:"id"`
	SHA256     string            `json:"sha256"`
	Name       map[string]string `json:"name"`
	Author     string            `json:"author,omitempty"`
	Base       string            `json:"base"`
	Size       int64             `json:"size"`
	PluginID   string            `json:"plugin_id"`
	PluginName string            `json:"plugin_name"`
}

// ServerThemeList lists the server's themes.
type ServerThemeList struct {
	Items []ServerTheme `json:"items"`
}

// ---- Helpers ------------------------------------------------------------------------------------------------------- //

func pluginError(status int, key string, details map[string]string) refusal {
	code := apistd.CodeConflict
	switch status {
	case http.StatusBadRequest:
		code = apistd.CodeValidationFailed
	case http.StatusForbidden:
		code = apistd.CodeForbidden
	case http.StatusNotFound:
		code = apistd.CodeNotFound
	case http.StatusRequestEntityTooLarge:
		code = apistd.CodePayloadTooLarge
	}
	return func(w http.ResponseWriter) { apistd.WriteError(w, status, code, key, details) }
}

// ownedByPlugin answers 409 and returns true when a plugin owns what the caller wants to change.
func ownedByPlugin(w http.ResponseWriter, pluginID string) bool {
	if pluginID == "" {
		return false
	}
	pluginError(http.StatusConflict, "plugins.errors.owned", map[string]string{"plugin_id": pluginID})(w)
	return true
}

// withPluginLock runs fn while no other plugin change runs, on this server or another of the cluster.
func (h *Handler) withPluginLock(ctx context.Context, fn func() refusal) refusal {
	h.pluginMu.Lock()
	defer h.pluginMu.Unlock()
	if h.cluster == nil {
		return fn()
	}
	var out refusal
	if err := h.cluster.WithLock(ctx, "plugins", func() error { out = fn(); return nil }); err != nil {
		return refuseInternal("plugins: lock", err, "plugins.errors.failed")
	}
	return out
}

// RecoverPlugins finishes or undoes plugin changes a stopped server left half done. Call it once at start-up.
func (h *Handler) RecoverPlugins() {
	if refuse := h.withPluginLock(context.Background(), func() refusal { h.recoverPlugins(); return nil }); refuse != nil {
		logger.Warnf("plugins: could not check for unfinished changes")
	}
}

func (h *Handler) recoverPlugins() {
	list, err := h.Store.ListPlugins()
	if err != nil {
		logger.Warnf("plugins: list: %v", err)
		return
	}
	for _, p := range list {
		switch {
		case p.State == models.PluginInstalling:
			err = h.removePluginParts(p, false)
		case p.State == models.PluginRemoving:
			err = h.removePluginParts(p, true)
		case p.State == models.PluginUpdating:
			err = h.rollbackPluginUpdate(p)
		case p.Trash != nil:
			err = h.emptyPluginTrash(p)
		default:
			continue
		}
		if err != nil {
			logger.Warnf("plugins: could not clean up %s (%s): %v", p.ID, p.State, err)
		}
	}
}

func (h *Handler) pluginStep(name string) error {
	if h.PluginStep == nil {
		return nil
	}
	return h.PluginStep(name)
}

// dropBlob removes a stored file by its id, with its file record if it has one.
func (h *Handler) dropBlob(id string) {
	if id == "" || h.Storage == nil {
		return
	}
	if _, err := h.Store.DeleteFileRecord(id); err != nil {
		logger.Warnf("plugins: delete file record: %v", err)
	}
	_ = h.Storage.Delete(id)
}

// dropPluginBot removes the plugin's bot with its sub-bots, code and avatar.
func (h *Handler) dropPluginBot(pb *models.PluginBot) error {
	if pb == nil {
		return nil
	}
	b, err := h.Store.GetBot(pb.BotID)
	switch {
	case err == nil:
		rec, _ := h.Store.GetBotPackage(b.ID)
		if h.BotRT != nil {
			h.BotRT.Invalidate(b.ID)
		}
		if err := h.removeBotTree(nil, b); err != nil {
			return err
		}
		if rec != nil {
			_ = h.deleteBlob(rec.WasmPath)
			h.dropBlob(rec.AvatarFileID)
		}
	case !errors.Is(err, store.ErrBotNotFound):
		return err
	}
	_ = h.deleteBlob(pb.WasmBlob)
	h.dropBlob(pb.AvatarBlob)
	return nil
}

// removePluginParts deletes everything a plugin added, then its record. keepStickers leaves the sticker images, so
// stickers already sent stay viewable.
func (h *Handler) removePluginParts(p *models.Plugin, keepStickers bool) error {
	if err := h.dropPluginBot(p.Bot); err != nil {
		return err
	}
	// An update that was never undone made things the record does not list yet.
	if u := p.Undo; u != nil {
		if err := h.dropPluginBot(u.NewBot); err != nil {
			return err
		}
		for _, id := range u.NewPacks {
			if _, err := h.Store.DeletePack(id); err != nil && !errors.Is(err, store.ErrPackNotFound) {
				return err
			}
		}
		for _, id := range u.NewEmoji {
			if err := h.deleteEmojiItem(id); err != nil {
				return err
			}
		}
		for _, id := range u.NewBlobs {
			h.dropBlob(id)
		}
	}
	for _, t := range p.Themes {
		h.dropBlob(t.Blob)
	}
	for _, pk := range p.Packs {
		if _, err := h.Store.DeletePack(pk.PackID); err != nil && !errors.Is(err, store.ErrPackNotFound) {
			return err
		}
		if !keepStickers {
			for _, it := range pk.Items {
				h.dropBlob(it.FileID)
			}
		}
	}
	for _, e := range p.Emoji {
		if err := h.deleteEmojiItem(e.ItemID); err != nil {
			return err
		}
		h.dropBlob(e.FileID)
	}
	if t := p.Trash; t != nil {
		for _, id := range t.Blobs {
			h.dropBlob(id)
		}
		if err := h.dropPluginBot(t.Bot); err != nil {
			return err
		}
	}
	return h.Store.DeletePlugin(p.ID)
}

func (h *Handler) deleteEmojiItem(itemID string) error {
	_, err := h.Store.DeletePackItem(models.CustomEmojiPackID, itemID)
	if errors.Is(err, store.ErrItemNotFound) || errors.Is(err, store.ErrPackNotFound) {
		return nil
	}
	return err
}

func (h *Handler) emptyPluginTrash(p *models.Plugin) error {
	if t := p.Trash; t != nil {
		if err := h.dropPluginBot(t.Bot); err != nil {
			return err
		}
		for _, id := range t.Blobs {
			h.dropBlob(id)
		}
		p.Trash = nil
	}
	return h.Store.SavePlugin(p)
}

// switchPlugin turns a plugin's bot, packs and emoji on or off. Themes are only listed while the plugin is on.
func (h *Handler) switchPlugin(p *models.Plugin, on bool) error {
	if p.Bot != nil {
		b, err := h.Store.GetBot(p.Bot.BotID)
		switch {
		case errors.Is(err, store.ErrBotNotFound):
		case err != nil:
			return err
		default:
			b.Disabled = !on
			if err := h.Store.SaveBot(b); err != nil {
				return err
			}
			rec, err := h.Store.GetBotPackage(b.ID)
			if err != nil {
				return err
			}
			if on {
				rec.DisabledReason = ""
				if err := h.Store.SaveBotPackage(rec); err != nil {
					return err
				}
			} else if h.Bots != nil {
				h.Bots.DisconnectBot(b.ID)
			}
		}
	}
	for _, pk := range p.Packs {
		if _, err := h.Store.UpdatePack(pk.PackID, func(x *models.Pack) error {
			x.Enabled = on
			if !on {
				x.Default = false
			}
			return nil
		}); err != nil && !errors.Is(err, store.ErrPackNotFound) {
			return err
		}
	}
	for _, e := range p.Emoji {
		it, err := h.Store.GetPackItem(models.CustomEmojiPackID, e.ItemID)
		if errors.Is(err, store.ErrItemNotFound) {
			continue
		}
		if err != nil {
			return err
		}
		it.Hidden = !on
		if err := h.Store.PutPackItem(it); err != nil {
			return err
		}
	}
	return nil
}

func (h *Handler) wakePluginBot(p *models.Plugin) {
	if p.Bot == nil {
		return
	}
	b, err := h.Store.GetBot(p.Bot.BotID)
	if err != nil {
		return
	}
	if rec, err := h.Store.GetBotPackage(b.ID); err == nil {
		h.wakePackageBot(rec, b)
	}
}

// handOverPluginBots gives the plugin bots of an account that is being deleted to the server owner, so deleting the
// account does not take part of a plugin with it.
func (h *Handler) handOverPluginBots(userID string) {
	owner, err := h.Store.OwnerID()
	if err != nil || owner == "" || owner == userID {
		return
	}
	bots, err := h.Store.ListBotsByOwner(userID)
	if err != nil {
		logger.Warnf("plugins: list bots of %s: %v", userID, err)
		return
	}
	var ids []string
	for _, b := range bots {
		if b.PluginID != "" {
			ids = append(ids, b.ID)
		}
	}
	if err := h.Store.TransferBots(ids, owner); err != nil {
		logger.Warnf("plugins: hand over bots of %s: %v", userID, err)
	}
}

// ---- Reading ------------------------------------------------------------------------------------------------------- //

// readPlugin reads the multipart upload and runs every check on the file, its bot included.
func (h *Handler) readPlugin(w http.ResponseWriter, r *http.Request, appr *PluginApproval) (*plugin.Package, refusal) {
	tooLarge := pluginError(http.StatusRequestEntityTooLarge, "plugins.errors.package_"+plugin.CodeTooLarge, nil)
	invalid := pluginError(http.StatusBadRequest, "plugins.errors.package_"+plugin.CodeBadZip, nil)
	r.Body = http.MaxBytesReader(w, r.Body, plugin.MaxPackedBytes+(1<<20))
	if err := r.ParseMultipartForm(4 << 20); err != nil {
		var tooBig *http.MaxBytesError
		if errors.As(err, &tooBig) {
			return nil, tooLarge
		}
		return nil, invalid
	}
	defer func() { _ = r.MultipartForm.RemoveAll() }()
	f, _, err := r.FormFile("file")
	if err != nil {
		return nil, pluginError(http.StatusBadRequest, "plugins.errors.no_file", nil)
	}
	defer func() { _ = f.Close() }()
	data, err := io.ReadAll(io.LimitReader(f, plugin.MaxPackedBytes+1))
	if err != nil {
		return nil, invalid
	}
	if len(data) > plugin.MaxPackedBytes {
		return nil, tooLarge
	}
	if appr != nil {
		if err := json.Unmarshal([]byte(r.FormValue("approval")), appr); err != nil {
			return nil, pluginError(http.StatusBadRequest, "apiErrors.invalid_json", nil)
		}
	}

	pol := h.uploadPolicy()
	opt := plugin.Options{RequireSignature: pol.RequireSignature, Bot: botpkg.Options{Limits: botpkg.DefaultLimits(pol.MaxPackageMB)}}
	if strings.TrimSpace(pol.PublicKey) != "" {
		key, err := marketplace.ParsePublicKey(pol.PublicKey)
		if err != nil {
			return nil, pluginError(http.StatusConflict, "admin.errors.bot_package_bad_public_key", nil)
		}
		opt.PublicKey, opt.Bot.PublicKey = key, key
	}
	pkg, err := plugin.Read(data, opt)
	if err != nil {
		var pe *plugin.Error
		if errors.As(err, &pe) {
			status := http.StatusBadRequest
			if pe.Code == plugin.CodeTooLarge {
				status = http.StatusRequestEntityTooLarge
			}
			return nil, pluginError(status, "plugins.errors.package_"+pe.Code, map[string]string{"detail": pe.Detail})
		}
		return nil, func(w http.ResponseWriter) { pkgFailure(w, err) } // the bot's own reader
	}
	if m := pkg.Manifest; m.Cove != "" && !h.IsDev && marketplace.CompareVersions(h.serverVersion(), m.Cove) < 0 {
		return nil, pluginError(http.StatusConflict, "plugins.errors.server_too_old", map[string]string{"min_server_version": m.Cove})
	}
	if pkg.Bot != nil {
		if refuse := h.checkBotRunnable(r.Context(), pkg.Bot); refuse != nil {
			return nil, refuse
		}
	}
	return pkg, nil
}

// botBlock says why the server's bot settings stop this plugin's bot; "" when they do not.
func (h *Handler) botBlock(m *botpkg.Manifest) string {
	cfg := h.botSettings()
	switch {
	case !cfg.Enabled || !cfg.Uploads.Enabled:
		return "uploads_disabled"
	case m != nil && m.HasCode() && !cfg.Uploads.CodeEnabled:
		return "code_disabled"
	}
	return ""
}

func botBlockRefusal(block string) refusal {
	switch block {
	case "uploads_disabled":
		return pluginError(http.StatusForbidden, "admin.errors.bot_uploads_disabled", nil)
	case "code_disabled":
		return pluginError(http.StatusForbidden, "admin.errors.bot_code_disabled", nil)
	}
	return nil
}

// pluginConflicts lists names the plugin wants that something else on the server has.
func (h *Handler) pluginConflicts(pkg *plugin.Package) ([]PluginConflict, error) {
	id := pkg.Manifest.ID
	out := []PluginConflict{}
	list, err := h.Store.ListPlugins()
	if err != nil {
		return nil, err
	}
	taken := map[string]bool{}
	for _, p := range list {
		if p.ID == id {
			continue
		}
		for _, t := range p.Themes {
			taken[t.ID] = true
		}
	}
	for _, t := range pkg.Themes {
		if taken[t.ID] {
			out = append(out, PluginConflict{"theme", t.ID})
		}
	}
	for _, e := range pkg.Emoji {
		it, err := h.Store.GetCustomEmojiByName(e.Name)
		switch {
		case errors.Is(err, store.ErrItemNotFound):
		case err != nil:
			return nil, err
		case it.PluginID != id:
			out = append(out, PluginConflict{"emoji", e.Name})
		}
	}
	if pkg.Bot != nil {
		recs, err := h.Store.ListBotPackages()
		if err != nil {
			return nil, err
		}
		for _, rec := range recs {
			if rec.PackageID != pkg.Bot.Manifest.ID {
				continue
			}
			if b, err := h.Store.GetBot(rec.BotID); err == nil && b.PluginID != id {
				out = append(out, PluginConflict{"bot", rec.PackageID})
			}
		}
	}
	return out, nil
}

func conflictRefusal(list []PluginConflict) refusal {
	raw, _ := json.Marshal(list)
	return pluginError(http.StatusConflict, "plugins.errors.conflict", map[string]string{"kind": list[0].Kind, "name": list[0].Name, "conflicts": string(raw)})
}

// ---- Images and records -------------------------------------------------------------------------------------------- //

// newImage is an image of the new file: unchanged (data nil, ids of the installed one) or ready to store.
type newImage struct {
	rec     models.PluginImage
	emoji   string
	data    []byte
	mime    string
	w, h    int
	moving  bool
	changed bool
}

// prepareImages re-encodes every image that is new or differs from the installed one, and picks the ids.
func (h *Handler) prepareImages(ctx context.Context, images []plugin.Image, old []models.PluginImage, custom bool) ([]newImage, refusal) {
	lim := stickerLimits
	if custom {
		lim = emojiLimits
	}
	out := make([]newImage, 0, len(images))
	for _, img := range images {
		sum := sha256.Sum256(img.Data)
		n := newImage{rec: models.PluginImage{Name: img.Name, SHA256: hex.EncodeToString(sum[:])}, emoji: img.Emoji}
		i := slices.IndexFunc(old, func(o models.PluginImage) bool { return o.Name == img.Name })
		if i >= 0 {
			n.rec.ItemID, n.rec.FileID = old[i].ItemID, old[i].FileID
		} else {
			n.rec.ItemID = uuid.New().String()
		}
		if i < 0 || old[i].SHA256 != n.rec.SHA256 {
			data, info, err := h.encodeImage(ctx, img.Data, lim)
			switch {
			case errors.Is(err, errImagesBusy):
				return nil, pluginError(http.StatusServiceUnavailable, "plugins.errors.busy", nil)
			case err != nil:
				return nil, pluginError(http.StatusBadRequest, "plugins.errors.package_"+plugin.CodeImageInvalid, map[string]string{"detail": img.Name})
			}
			n.data, n.mime, n.w, n.h, n.changed = data, info.MIME, info.Width, info.Height, true
			n.moving = info.Animated
			n.rec.FileID = uuid.New().String()
		}
		out = append(out, n)
	}
	return out, nil
}

func (h *Handler) storeImage(actor *models.User, n newImage) error {
	path, size, err := h.Storage.Save(n.rec.FileID, strings.NewReader(string(n.data)))
	if err != nil {
		return err
	}
	return h.Store.RegisterFileWithID(n.rec.FileID, actor.ID, n.mime, path, size)
}

// item is the pack item of an image; old is the installed item, kept as it is when the image did not change.
func (n newImage) item(packID, pluginID string, old *models.PackItem) *models.PackItem {
	it := &models.PackItem{ID: n.rec.ItemID, PackID: packID, PluginID: pluginID, CreatedAt: time.Now().UTC()}
	if old != nil {
		c := *old
		it = &c
	}
	it.FileID, it.Emoji = n.rec.FileID, n.emoji
	if n.changed {
		it.MIME, it.SizeBytes, it.Width, it.Height, it.Animated = n.mime, int64(len(n.data)), n.w, n.h, n.moving
	}
	return it
}

func pluginRecord(pkg *plugin.Package) *models.Plugin {
	m := pkg.Manifest
	p := &models.Plugin{
		ID: m.ID, Manifest: pkg.ManifestRaw, Name: m.Name, Version: m.Version, Description: m.Description,
		Author: m.Author, License: m.License, Homepage: m.Homepage, SHA256: pkg.SHA256, Signed: pkg.Signed, Official: pkg.Official,
	}
	for _, t := range pkg.Themes {
		p.Themes = append(p.Themes, models.PluginTheme{ID: t.ID, Name: t.Name, Author: t.Author, Base: t.Base, SHA256: t.SHA256, Size: int64(len(t.Data)), Blob: uuid.New().String()})
	}
	return p
}

func records(images []newImage) []models.PluginImage {
	out := make([]models.PluginImage, len(images))
	for i, n := range images {
		out[i] = n.rec
	}
	return out
}

// ---- Install ------------------------------------------------------------------------------------------------------- //

func (h *Handler) installPlugin(ctx context.Context, actor *models.User, pkg *plugin.Package, appr PluginApproval) (refuse refusal) {
	m := pkg.Manifest
	if _, err := h.Store.GetPlugin(m.ID); err == nil {
		return conflictRefusal([]PluginConflict{{"plugin", m.ID}})
	} else if !errors.Is(err, store.ErrPluginNotFound) {
		return refuseInternal("plugins: load "+m.ID, err, "plugins.errors.failed")
	}
	if conflicts, err := h.pluginConflicts(pkg); err != nil {
		return refuseInternal("plugins: conflicts", err, "plugins.errors.failed")
	} else if len(conflicts) > 0 {
		return conflictRefusal(conflicts)
	}
	rec := pluginRecord(pkg)
	rec.State, rec.InstalledBy, rec.InstalledAt = models.PluginInstalling, actor.ID, time.Now().UTC()

	var plan *botPlan
	if pkg.Bot != nil {
		if r := botBlockRefusal(h.botBlock(pkg.Bot.Manifest)); r != nil {
			return r
		}
		if plan, refuse = h.planBotInstall(ctx, pkg.Bot, BotPackageApproval{
			PackageSHA256: pkg.Bot.SHA256, Permissions: appr.Permissions, Settings: appr.Settings,
			Channels: appr.Channels, Username: appr.Username, Listed: appr.Listed,
		}); refuse != nil {
			return refuse
		}
		rec.Bot = &models.PluginBot{BotID: uuid.New().String(), WasmBlob: uuid.New().String(), AvatarBlob: uuid.New().String()}
	}
	packImages := make([][]newImage, len(pkg.Packs))
	for i, pk := range pkg.Packs {
		if packImages[i], refuse = h.prepareImages(ctx, pk.Items, nil, false); refuse != nil {
			return refuse
		}
		rec.Packs = append(rec.Packs, models.PluginPack{Key: pk.Key, PackID: uuid.New().String(), Items: records(packImages[i])})
	}
	emoji, refuse := h.prepareImages(ctx, pkg.Emoji, nil, true)
	if refuse != nil {
		return refuse
	}
	rec.Emoji = records(emoji)

	// Everything checked. Note what is about to exist, then create it.
	if err := h.Store.SavePlugin(rec); err != nil {
		return refuseInternal("plugins: save "+m.ID, err, "plugins.errors.failed")
	}
	done, crashed := false, false
	defer func() {
		if !done && !crashed {
			if err := h.removePluginParts(rec, false); err != nil {
				logger.Warnf("plugins: undo install of %s: %v", m.ID, err)
			}
		}
	}()
	failed := func(err error) refusal {
		crashed = errors.Is(err, ErrPluginCrash)
		if errors.Is(err, store.ErrEmojiNameTaken) {
			return conflictRefusal([]PluginConflict{{"emoji", ""}})
		}
		return refuseInternal("plugins: install "+m.ID, err, "plugins.errors.failed")
	}
	if err := h.pluginStep("record"); err != nil {
		return failed(err)
	}

	var bot *models.Bot
	var botRec *models.BotPackage
	if pkg.Bot != nil {
		if _, bot, botRec, refuse = h.createPackageBot(actor, pkg.Bot, plan, botIDs{bot: rec.Bot.BotID, wasm: rec.Bot.WasmBlob, avatar: rec.Bot.AvatarBlob, plugin: m.ID}); refuse != nil {
			return refuse
		}
		if err := h.pluginStep("bot"); err != nil {
			return failed(err)
		}
	}
	for i, t := range pkg.Themes {
		if _, err := h.saveBlobAs(rec.Themes[i].Blob, t.Data); err != nil {
			return failed(err)
		}
		if err := h.pluginStep("theme"); err != nil {
			return failed(err)
		}
	}
	for i, pk := range pkg.Packs {
		id := rec.Packs[i].PackID
		if _, err := h.Store.CreatePack(&models.Pack{
			ID: id, Kind: models.PackKindSticker, Scope: models.PackScopeServer, PluginID: m.ID,
			Name: pk.Name, Description: pk.Description, License: pk.License, Attribution: pk.Attribution,
		}, store.PackLimits{}); err != nil {
			return failed(err)
		}
		if err := h.pluginStep("pack"); err != nil {
			return failed(err)
		}
		for _, n := range packImages[i] {
			if err := h.storeImage(actor, n); err != nil {
				return failed(err)
			}
			if _, err := h.Store.AddPackItem(n.item(id, m.ID, nil), store.PackLimits{}); err != nil {
				return failed(err)
			}
			if err := h.pluginStep("sticker"); err != nil {
				return failed(err)
			}
		}
	}
	if len(emoji) > 0 {
		if _, err := h.Store.EnsureCustomEmojiPack(); err != nil {
			return failed(err)
		}
	}
	for _, n := range emoji {
		if err := h.storeImage(actor, n); err != nil {
			return failed(err)
		}
		it := n.item(models.CustomEmojiPackID, m.ID, nil)
		it.Name, it.Hidden = n.rec.Name, true
		if _, err := h.Store.AddPackItem(it, store.PackLimits{}); err != nil {
			return failed(err)
		}
		if err := h.pluginStep("emoji"); err != nil {
			return failed(err)
		}
	}
	if err := h.switchPlugin(rec, true); err != nil {
		return failed(err)
	}
	if err := h.pluginStep("switch"); err != nil {
		return failed(err)
	}
	rec.State, rec.Enabled = models.PluginActive, true
	if err := h.Store.SavePlugin(rec); err != nil {
		return failed(err)
	}
	done = true

	if bot != nil {
		h.addPackageBotToChats(actor, bot, botRec, plan.channels)
		h.syncPackageVerified(bot.ID, pkg.Official || pkg.Bot.Official)
	}
	h.wakePluginBot(rec)
	h.audit(actor, "plugin.install", m.ID+"@"+m.Version)
	return nil
}

// ---- Update -------------------------------------------------------------------------------------------------------- //

// snapshotPlugin keeps what an update is about to change.
func (h *Handler) snapshotPlugin(old *models.Plugin) (*models.PluginUndo, error) {
	prev := *old
	prev.Undo, prev.Trash = nil, nil
	undo := &models.PluginUndo{Previous: &prev}
	if old.Bot != nil {
		b, err := h.Store.GetBot(old.Bot.BotID)
		switch {
		case errors.Is(err, store.ErrBotNotFound):
		case err != nil:
			return nil, err
		default:
			rec, err := h.Store.GetBotPackage(b.ID)
			if err != nil {
				return nil, err
			}
			u, err := h.Store.GetUser(b.ID)
			if err != nil {
				return nil, err
			}
			cmds, err := h.Store.ListBotCommands(b.ID, store.GlobalScope)
			if err != nil {
				return nil, err
			}
			st := &models.PluginBotState{Bot: *b, Package: *rec, Commands: cmds, AvatarID: u.AvatarID}
			if in, err := h.Store.GetMarketplaceInstall(b.ID); err == nil {
				st.Rules = in
			}
			undo.Bot = st
		}
	}
	for _, pk := range old.Packs {
		pack, err := h.Store.GetPack(pk.PackID)
		if errors.Is(err, store.ErrPackNotFound) {
			continue
		}
		if err != nil {
			return nil, err
		}
		items, err := h.Store.ListPackItems(pk.PackID)
		if err != nil {
			return nil, err
		}
		undo.Packs = append(undo.Packs, models.PluginPackState{Pack: *pack, Items: items})
	}
	for _, e := range old.Emoji {
		it, err := h.Store.GetPackItem(models.CustomEmojiPackID, e.ItemID)
		if errors.Is(err, store.ErrItemNotFound) {
			continue
		}
		if err != nil {
			return nil, err
		}
		undo.Emoji = append(undo.Emoji, it)
	}
	return undo, nil
}

func (h *Handler) rollbackPluginUpdate(p *models.Plugin) error {
	u := p.Undo
	if u == nil || u.Previous == nil {
		return errors.New("plugins: an unfinished update has nothing to go back to")
	}
	if err := h.dropPluginBot(u.NewBot); err != nil {
		return err
	}
	if st := u.Bot; st != nil {
		if err := h.Store.SaveBot(&st.Bot); err != nil {
			return err
		}
		if err := h.Store.SaveBotPackage(&st.Package); err != nil {
			return err
		}
		if st.Rules != nil {
			if err := h.Store.SaveMarketplaceInstall(st.Rules); err != nil {
				return err
			}
		}
		if err := h.Store.ReplaceBotCommands(st.Bot.ID, store.GlobalScope, st.Commands); err != nil {
			return err
		}
		user, err := h.Store.GetUser(st.Bot.ID)
		if err != nil {
			return err
		}
		user.AvatarID = st.AvatarID
		if err := h.Store.UpdateUser(user); err != nil {
			return err
		}
	}
	for _, id := range u.NewPacks {
		if _, err := h.Store.DeletePack(id); err != nil && !errors.Is(err, store.ErrPackNotFound) {
			return err
		}
	}
	for _, s := range u.Packs {
		if err := h.Store.ReplacePack(&s.Pack, s.Items); err != nil {
			return err
		}
	}
	for _, id := range u.NewEmoji {
		if err := h.deleteEmojiItem(id); err != nil {
			return err
		}
	}
	for _, it := range u.Emoji {
		if err := h.Store.PutPackItem(it); err != nil {
			return err
		}
	}
	for _, id := range u.NewBlobs {
		h.dropBlob(id)
	}
	if err := h.Store.SavePlugin(u.Previous); err != nil {
		return err
	}
	h.wakePluginBot(u.Previous)
	return nil
}

func (h *Handler) updatePlugin(ctx context.Context, actor *models.User, id string, pkg *plugin.Package, appr PluginApproval) (refuse refusal) {
	old, err := h.Store.GetPlugin(id)
	if errors.Is(err, store.ErrPluginNotFound) {
		return pluginError(http.StatusNotFound, "plugins.errors.not_found", nil)
	}
	if err != nil {
		return refuseInternal("plugins: load "+id, err, "plugins.errors.failed")
	}
	// A change that could not be finished or undone keeps what it needs for that in the record.
	if old.State != models.PluginActive {
		return refuseInternal("plugins: load "+id, errors.New("not ready"), "plugins.errors.failed")
	}
	m := pkg.Manifest
	switch {
	case m.ID != old.ID:
		return pluginError(http.StatusConflict, "plugins.errors.other_plugin", nil)
	case marketplace.CompareVersions(m.Version, old.Version) <= 0:
		return pluginError(http.StatusConflict, "plugins.errors.not_newer", nil)
	}
	if conflicts, err := h.pluginConflicts(pkg); err != nil {
		return refuseInternal("plugins: conflicts", err, "plugins.errors.failed")
	} else if len(conflicts) > 0 {
		return conflictRefusal(conflicts)
	}
	undo, err := h.snapshotPlugin(old)
	if err != nil {
		return refuseInternal("plugins: read "+id, err, "plugins.errors.failed")
	}
	next := pluginRecord(pkg)
	next.State, next.Enabled, next.InstalledBy, next.InstalledAt = models.PluginActive, old.Enabled, old.InstalledBy, old.InstalledAt
	trash := &models.PluginTrash{}

	// The bot: added, changed, unchanged or gone.
	var newPlan, updatePlan *botPlan
	var ids botIDs
	if pkg.Bot != nil {
		bm := pkg.Bot.Manifest
		ids = botIDs{wasm: uuid.New().String(), avatar: uuid.New().String(), plugin: m.ID}
		if undo.Bot == nil {
			if r := botBlockRefusal(h.botBlock(bm)); r != nil {
				return r
			}
			if newPlan, refuse = h.planBotInstall(ctx, pkg.Bot, BotPackageApproval{
				PackageSHA256: pkg.Bot.SHA256, Permissions: appr.Permissions, Settings: appr.Settings,
				Channels: appr.Channels, Username: appr.Username, Listed: appr.Listed,
			}); refuse != nil {
				return refuse
			}
			ids.bot = uuid.New().String()
			undo.NewBot = &models.PluginBot{BotID: ids.bot, WasmBlob: ids.wasm, AvatarBlob: ids.avatar}
			next.Bot = undo.NewBot
		} else {
			cur := &undo.Bot.Package
			next.Bot = &models.PluginBot{BotID: cur.BotID, WasmBlob: old.Bot.WasmBlob, AvatarBlob: old.Bot.AvatarBlob}
			switch {
			case bm.ID != cur.PackageID:
				return pluginError(http.StatusConflict, "plugins.errors.bot_changed", nil)
			case bm.Kind != cur.Kind:
				return pluginError(http.StatusConflict, "admin.errors.bot_package_kind_changed", nil)
			case marketplace.CompareVersions(bm.Version, cur.Version) < 0:
				return pluginError(http.StatusConflict, "admin.errors.bot_package_not_newer", nil)
			}
			if pkg.Bot.SHA256 != cur.PackageSHA256 || len(appr.Settings) > 0 {
				if r := botBlockRefusal(h.botBlock(bm)); r != nil {
					return r
				}
				perm := bm.PermissionsOf()
				if diff := botpkg.DiffPermissions(cur.Approved, perm); !diff.Empty() && !samePermissions(appr.Permissions, perm) {
					raw, _ := json.Marshal(diff)
					return pluginError(http.StatusConflict, "plugins.errors.permissions_changed", map[string]string{"diff": string(raw), "sha256": pkg.SHA256})
				}
				planFrom := *cur
				if updatePlan, refuse = h.planBotUpdate(ctx, &planFrom, pkg.Bot, appr.Settings); refuse != nil {
					return refuse
				}
				undo.NewBlobs = append(undo.NewBlobs, ids.wasm, ids.avatar)
			}
		}
	} else if old.Bot != nil {
		trash.Bot = old.Bot
	}

	// Themes: an unchanged file stays where it is.
	newThemes := map[int][]byte{}
	for i := range next.Themes {
		t := &next.Themes[i]
		j := slices.IndexFunc(old.Themes, func(o models.PluginTheme) bool { return o.ID == t.ID && o.SHA256 == t.SHA256 })
		if j >= 0 {
			t.Blob = old.Themes[j].Blob
			continue
		}
		newThemes[i] = pkg.Themes[i].Data
		undo.NewBlobs = append(undo.NewBlobs, t.Blob)
	}
	for _, o := range old.Themes {
		if !slices.ContainsFunc(next.Themes, func(t models.PluginTheme) bool { return t.Blob == o.Blob }) {
			trash.Blobs = append(trash.Blobs, o.Blob)
		}
	}
	// Sticker packs: same folder, same pack; same file name, same sticker.
	packImages := make([][]newImage, len(pkg.Packs))
	for i, pk := range pkg.Packs {
		pp := models.PluginPack{Key: pk.Key, PackID: uuid.New().String()}
		var had []models.PluginImage
		j := slices.IndexFunc(old.Packs, func(o models.PluginPack) bool { return o.Key == pk.Key })
		if j >= 0 {
			pp.PackID, had = old.Packs[j].PackID, old.Packs[j].Items
		} else {
			undo.NewPacks = append(undo.NewPacks, pp.PackID)
		}
		if packImages[i], refuse = h.prepareImages(ctx, pk.Items, had, false); refuse != nil {
			return refuse
		}
		for _, n := range packImages[i] {
			if n.changed {
				undo.NewBlobs = append(undo.NewBlobs, n.rec.FileID)
			}
		}
		pp.Items = records(packImages[i])
		next.Packs = append(next.Packs, pp)
	}
	emoji, refuse := h.prepareImages(ctx, pkg.Emoji, old.Emoji, true)
	if refuse != nil {
		return refuse
	}
	next.Emoji = records(emoji)
	for _, n := range emoji {
		if n.changed {
			undo.NewBlobs = append(undo.NewBlobs, n.rec.FileID)
		}
		if !slices.ContainsFunc(old.Emoji, func(o models.PluginImage) bool { return o.ItemID == n.rec.ItemID }) {
			undo.NewEmoji = append(undo.NewEmoji, n.rec.ItemID)
		}
	}
	for _, o := range old.Emoji {
		if !slices.ContainsFunc(next.Emoji, func(x models.PluginImage) bool { return x.FileID == o.FileID }) {
			trash.Blobs = append(trash.Blobs, o.FileID)
		}
	}

	cur := *old
	cur.State, cur.Undo = models.PluginUpdating, undo
	if err := h.Store.SavePlugin(&cur); err != nil {
		return refuseInternal("plugins: save "+id, err, "plugins.errors.failed")
	}
	done, crashed := false, false
	defer func() {
		if !done && !crashed {
			if err := h.rollbackPluginUpdate(&cur); err != nil {
				logger.Warnf("plugins: undo update of %s: %v", id, err)
			}
		}
	}()
	failed := func(err error) refusal {
		crashed = errors.Is(err, ErrPluginCrash)
		if errors.Is(err, store.ErrEmojiNameTaken) {
			return conflictRefusal([]PluginConflict{{"emoji", ""}})
		}
		return refuseInternal("plugins: update "+id, err, "plugins.errors.failed")
	}
	if err := h.pluginStep("record"); err != nil {
		return failed(err)
	}

	var added *models.Bot
	var addedRec *models.BotPackage
	switch {
	case newPlan != nil:
		if _, added, addedRec, refuse = h.createPackageBot(actor, pkg.Bot, newPlan, ids); refuse != nil {
			return refuse
		}
		if err := h.pluginStep("bot"); err != nil {
			return failed(err)
		}
	case updatePlan != nil:
		b, err := h.Store.GetBot(next.Bot.BotID)
		if err != nil {
			return failed(err)
		}
		u, err := h.Store.GetUser(b.ID)
		if err != nil {
			return failed(err)
		}
		rec, err := h.Store.GetBotPackage(b.ID)
		if err != nil {
			return failed(err)
		}
		oldWasm, oldAvatar := rec.WasmPath, rec.AvatarFileID
		if refuse := h.applyBotUpdate(actor, b, u, rec, pkg.Bot, updatePlan, ids); refuse != nil {
			return refuse
		}
		if rec.WasmPath != oldWasm {
			trash.Blobs, next.Bot.WasmBlob = append(trash.Blobs, oldWasm), ids.wasm
		}
		if rec.AvatarFileID != oldAvatar {
			trash.Blobs, next.Bot.AvatarBlob = append(trash.Blobs, oldAvatar), ids.avatar
		}
		if err := h.pluginStep("bot"); err != nil {
			return failed(err)
		}
	}
	for i, data := range newThemes {
		if _, err := h.saveBlobAs(next.Themes[i].Blob, data); err != nil {
			return failed(err)
		}
		if err := h.pluginStep("theme"); err != nil {
			return failed(err)
		}
	}
	for _, o := range old.Packs {
		if !slices.ContainsFunc(next.Packs, func(p models.PluginPack) bool { return p.PackID == o.PackID }) {
			if _, err := h.Store.DeletePack(o.PackID); err != nil && !errors.Is(err, store.ErrPackNotFound) {
				return failed(err)
			}
			if err := h.pluginStep("pack"); err != nil {
				return failed(err)
			}
		}
	}
	for i, pk := range pkg.Packs {
		pp := next.Packs[i]
		var pack models.Pack
		var had []*models.PackItem
		if j := slices.IndexFunc(undo.Packs, func(s models.PluginPackState) bool { return s.Pack.ID == pp.PackID }); j >= 0 {
			pack, had = undo.Packs[j].Pack, undo.Packs[j].Items
			pack.Version++
		} else {
			created, err := h.Store.CreatePack(&models.Pack{ID: pp.PackID, Kind: models.PackKindSticker, Scope: models.PackScopeServer, PluginID: id, Enabled: old.Enabled}, store.PackLimits{})
			if err != nil {
				return failed(err)
			}
			pack = *created
		}
		pack.Name, pack.Description, pack.License, pack.Attribution = pk.Name, pk.Description, pk.License, pk.Attribution
		pack.UpdatedAt = time.Now().UTC()
		items := make([]*models.PackItem, 0, len(packImages[i]))
		for order, n := range packImages[i] {
			if n.changed {
				if err := h.storeImage(actor, n); err != nil {
					return failed(err)
				}
				if err := h.pluginStep("sticker"); err != nil {
					return failed(err)
				}
			}
			var prev *models.PackItem
			if k := slices.IndexFunc(had, func(x *models.PackItem) bool { return x.ID == n.rec.ItemID }); k >= 0 {
				prev = had[k]
			}
			it := n.item(pp.PackID, id, prev)
			it.Order = order
			items = append(items, it)
		}
		if err := h.Store.ReplacePack(&pack, items); err != nil {
			return failed(err)
		}
		if err := h.pluginStep("pack"); err != nil {
			return failed(err)
		}
	}
	for _, o := range old.Emoji {
		if !slices.ContainsFunc(next.Emoji, func(x models.PluginImage) bool { return x.ItemID == o.ItemID }) {
			if err := h.deleteEmojiItem(o.ItemID); err != nil {
				return failed(err)
			}
			if err := h.pluginStep("emoji"); err != nil {
				return failed(err)
			}
		}
	}
	if len(emoji) > 0 {
		if _, err := h.Store.EnsureCustomEmojiPack(); err != nil {
			return failed(err)
		}
	}
	for _, n := range emoji {
		if !n.changed {
			continue
		}
		if err := h.storeImage(actor, n); err != nil {
			return failed(err)
		}
		var prev *models.PackItem
		if k := slices.IndexFunc(undo.Emoji, func(x *models.PackItem) bool { return x.ID == n.rec.ItemID }); k >= 0 {
			prev = undo.Emoji[k]
		}
		it := n.item(models.CustomEmojiPackID, id, prev)
		it.Name, it.Hidden = n.rec.Name, !old.Enabled
		if prev != nil {
			err = h.Store.PutPackItem(it)
		} else {
			_, err = h.Store.AddPackItem(it, store.PackLimits{})
		}
		if err != nil {
			return failed(err)
		}
		if err := h.pluginStep("emoji"); err != nil {
			return failed(err)
		}
	}
	if added != nil && old.Enabled {
		if err := h.switchPlugin(&models.Plugin{Bot: next.Bot}, true); err != nil {
			return failed(err)
		}
	}
	next.Trash = trash
	if err := h.pluginStep("switch"); err != nil {
		return failed(err)
	}
	if err := h.Store.SavePlugin(next); err != nil {
		return failed(err)
	}
	done = true

	if added != nil {
		h.addPackageBotToChats(actor, added, addedRec, newPlan.channels)
	}
	if err := h.emptyPluginTrash(next); err != nil {
		logger.Warnf("plugins: clean up after update of %s: %v", id, err)
	}
	if next.Bot != nil {
		h.syncPackageVerified(next.Bot.BotID, pkg.Official || pkg.Bot.Official)
	}
	h.wakePluginBot(next)
	h.audit(actor, "plugin.update", id+" "+old.Version+"->"+m.Version)
	return nil
}

// ---- Handlers ------------------------------------------------------------------------------------------------------ //

// AdminListPlugins godoc
//
//	@Summary     Everything installed on the server
//	@Description Plugins, uploaded bots, marketplace bots and server sticker packs made by admins, on one list.
//	@Description **Access:** Server Moderator.
//	@Tags        plugins
//	@Produce     json
//	@Security    BearerAuth
//	@Success     200 {object} PluginListResponse
//	@Router      /api/admin/plugins [get]
func (h *Handler) AdminListPlugins(w http.ResponseWriter, r *http.Request) {
	out := PluginListResponse{CanInstall: mayInstall(adminActor(r)), Items: []PluginListItem{}}
	plugins, err := h.Store.ListPlugins()
	if err != nil {
		writeInternal(w, "plugins: list", err, "plugins.errors.failed")
		return
	}
	owned := map[string]bool{}
	for _, p := range plugins {
		item := PluginListItem{
			ID: p.ID, Source: "plugin", Name: p.Name, Version: p.Version, Author: p.Author, Signed: p.Signed,
			Verified: p.Official, Enabled: p.Enabled,
			Parts: PluginParts{Bot: p.Bot != nil, Themes: len(p.Themes), Stickers: len(p.Packs), Emoji: len(p.Emoji)},
		}
		if p.Bot != nil {
			owned[p.Bot.BotID] = true
			if rec, err := h.Store.GetBotPackage(p.Bot.BotID); err == nil {
				item.NeedsPassword = rec.HasCode()
			}
		}
		if p.State == models.PluginActive || p.State == models.PluginUpdating {
			out.Items = append(out.Items, item)
		}
	}
	verified := func(botID string) bool {
		u, err := h.Store.GetUser(botID)
		return err == nil && u.IsVerifiedBot()
	}
	recs, err := h.Store.ListBotPackages()
	if err != nil {
		writeInternal(w, "plugins: list bots", err, "plugins.errors.failed")
		return
	}
	for _, rec := range recs {
		b, err := h.Store.GetBot(rec.BotID)
		if err != nil || b.PluginID != "" || owned[b.ID] {
			continue
		}
		out.Items = append(out.Items, PluginListItem{
			ID: b.ID, Source: "package", Name: rec.Name, Version: rec.Version, Author: rec.Author, Signed: rec.Signed,
			Verified: verified(b.ID), Enabled: !b.Disabled, Parts: PluginParts{Bot: true}, NeedsPassword: rec.HasCode(),
		})
	}
	installs, err := h.installedList()
	if err != nil {
		writeInternal(w, "plugins: list marketplace bots", err, "plugins.errors.failed")
		return
	}
	var res *marketplace.Result
	if h.marketEnabled() && len(installs) > 0 {
		x := h.marketResult(r.Context(), false)
		res = &x
	}
	for _, in := range installs {
		view, ok := h.installedView(in, res)
		b, err := h.Store.GetBot(in.BotID)
		if !ok || err != nil {
			continue
		}
		out.Items = append(out.Items, PluginListItem{
			ID: in.BotID, Source: "marketplace", Name: view.Name, Version: view.Version, Verified: verified(in.BotID),
			Enabled: !b.Disabled, Parts: PluginParts{Bot: true}, UpdateAvailable: view.UpdateAvailable,
		})
	}
	stored, err := h.Store.ListPacks()
	if err != nil {
		writeInternal(w, "plugins: list packs", err, "plugins.errors.failed")
		return
	}
	for _, p := range stored {
		if p.Scope == models.PackScopeServer && p.Kind == models.PackKindSticker && p.PluginID == "" {
			out.Items = append(out.Items, PluginListItem{ID: p.ID, Source: "manual", Name: p.Name, Enabled: p.Enabled, Parts: PluginParts{Stickers: 1}})
		}
	}
	writeJSON(w, http.StatusOK, out)
}

// AdminInspectPlugin godoc
//
//	@Summary     Check a .coveplugin file
//	@Description Multipart `file`. Checks everything and says what it brings, what it asks for and which names are
//	@Description taken. Nothing is stored.
//	@Description **Access:** Server Admin.
//	@Tags        plugins
//	@Accept      mpfd
//	@Produce     json
//	@Security    BearerAuth
//	@Param       file formData file true "The .coveplugin file"
//	@Success     200 {object} PluginInspectResponse
//	@Router      /api/admin/plugins/inspect [post]
func (h *Handler) AdminInspectPlugin(w http.ResponseWriter, r *http.Request) {
	pkg, refuse := h.readPlugin(w, r, nil)
	if refuse != nil {
		refuse(w)
		return
	}
	m := pkg.Manifest
	out := PluginInspectResponse{
		SHA256: pkg.SHA256, ID: m.ID, Name: m.Name, Version: m.Version, Description: m.Description, Author: m.Author,
		License: m.License, Homepage: m.Homepage, MinServerVersion: m.Cove, Signed: pkg.Signed, Verified: pkg.Official,
		SignaturePresent: pkg.SignaturePresent, Settings: []BotPackageSetting{},
		Permissions: models.BotPermissions{Events: []string{}, Actions: []string{}, NetworkAllow: []string{}},
		Contents:    PluginContents{Themes: []PluginThemeView{}, Stickers: []PluginPackView{}, Emoji: []string{}},
	}
	for _, t := range pkg.Themes {
		out.Contents.Themes = append(out.Contents.Themes, PluginThemeView{ID: t.ID, Name: t.Name, Author: t.Author, Base: t.Base})
	}
	for _, p := range pkg.Packs {
		out.Contents.Stickers = append(out.Contents.Stickers, PluginPackView{ID: p.Key, Name: p.Name, Description: p.Description, License: p.License, Attribution: p.Attribution, Items: len(p.Items)})
	}
	for _, e := range pkg.Emoji {
		out.Contents.Emoji = append(out.Contents.Emoji, e.Name)
	}
	conflicts, err := h.pluginConflicts(pkg)
	if err != nil {
		writeInternal(w, "plugins: conflicts", err, "plugins.errors.failed")
		return
	}
	out.Conflicts = conflicts
	old, err := h.Store.GetPlugin(m.ID)
	if err != nil && !errors.Is(err, store.ErrPluginNotFound) {
		writeInternal(w, "plugins: load "+m.ID, err, "plugins.errors.failed")
		return
	}
	if old != nil {
		cmp := marketplace.CompareVersions(m.Version, old.Version)
		out.Existing = &PluginExisting{
			Version: old.Version, IsUpdate: cmp > 0, SameVersion: cmp == 0, NewSettings: []string{},
			PermissionDiff: botpkg.DiffPermissions(models.BotPermissions{}, models.BotPermissions{}),
		}
	}
	if bp := pkg.Bot; bp != nil {
		bm := bp.Manifest
		perm := bm.PermissionsOf()
		bot := &PluginBotView{
			ID: bm.ID, Name: bm.Name, Version: bm.Version, Kind: bm.Kind, HasCode: bm.HasCode(), Username: suggestedUsername(bm),
			AvatarURL: dataURI(bp.Avatar), Commands: manifestCommands(bm, bp.Rules),
		}
		if bm.HasCode() {
			bot.Granted = botrt.Grant(bm.Limits, perm, h.uploadPolicy())
		}
		out.Contents.Bot, out.Permissions, out.NeedsPassword = bot, perm, bm.HasCode()
		out.Settings = packageSettings(bm, bp.Rules, nil)
		out.Blocked = h.botBlock(bm)
		var cur *models.BotPackage
		if old != nil && old.Bot != nil {
			cur, _ = h.Store.GetBotPackage(old.Bot.BotID)
		}
		if old != nil {
			approved := models.BotPermissions{}
			if cur != nil {
				approved = cur.Approved
				if prev, _, err := parseStored(cur); err == nil {
					out.Existing.NewSettings = newSettingKeys(prev, bm, bp.Rules)
				}
			}
			out.Existing.PermissionDiff = botpkg.DiffPermissions(approved, perm)
		}
		if out.Blocked == "" && cur == nil {
			if recs, err := h.Store.ListBotPackages(); err == nil && len(recs) >= h.uploadPolicy().MaxInstalled {
				out.Blocked = "limit_reached"
			}
		}
	}
	writeJSON(w, http.StatusOK, out)
}

// changePlugin reads an install or update, checks the password a plugin with code needs, and runs it.
func (h *Handler) changePlugin(w http.ResponseWriter, r *http.Request, status int, run func(context.Context, *models.User, *plugin.Package, PluginApproval) (string, refusal)) {
	actor := adminActor(r)
	var appr PluginApproval
	pkg, refuse := h.readPlugin(w, r, &appr)
	if refuse != nil {
		refuse(w)
		return
	}
	if pkg.Bot != nil && pkg.Bot.Manifest.HasCode() && !h.confirmPassword(w, actor, appr.Password) {
		return
	}
	if appr.SHA256 != pkg.SHA256 {
		pluginError(http.StatusConflict, "plugins.errors.changed", nil)(w)
		return
	}
	var id string
	// A change, once started, is not cut short by the caller going away.
	ctx := context.WithoutCancel(r.Context())
	if refuse := h.withPluginLock(ctx, func() refusal {
		h.recoverPlugins()
		var refuse refusal
		id, refuse = run(ctx, actor, pkg, appr)
		return refuse
	}); refuse != nil {
		refuse(w)
		return
	}
	h.writePlugin(w, status, id)
}

func (h *Handler) writePlugin(w http.ResponseWriter, status int, id string) {
	p, err := h.Store.GetPlugin(id)
	if err != nil {
		writeInternal(w, "plugins: load "+id, err, "plugins.errors.failed")
		return
	}
	item := PluginListItem{
		ID: p.ID, Source: "plugin", Name: p.Name, Version: p.Version, Author: p.Author, Signed: p.Signed, Verified: p.Official,
		Enabled: p.Enabled, Parts: PluginParts{Bot: p.Bot != nil, Themes: len(p.Themes), Stickers: len(p.Packs), Emoji: len(p.Emoji)},
	}
	if p.Bot != nil {
		if rec, err := h.Store.GetBotPackage(p.Bot.BotID); err == nil {
			item.NeedsPassword = rec.HasCode()
		}
	}
	writeJSON(w, status, item)
}

// AdminInstallPlugin godoc
//
//	@Summary     Install a plugin
//	@Description Multipart `file` and `approval` (JSON: sha256, permissions, settings, password, channels, username,
//	@Description listed). Everything or nothing.
//	@Description **Access:** Server Admin (a plugin with code also needs the password).
//	@Tags        plugins
//	@Accept      mpfd
//	@Produce     json
//	@Security    BearerAuth
//	@Param       file     formData file   true "The .coveplugin file"
//	@Param       approval formData string true "Approval JSON"
//	@Success     201 {object} PluginListItem
//	@Router      /api/admin/plugins [post]
func (h *Handler) AdminInstallPlugin(w http.ResponseWriter, r *http.Request) {
	h.changePlugin(w, r, http.StatusCreated, func(ctx context.Context, actor *models.User, pkg *plugin.Package, appr PluginApproval) (string, refusal) {
		return pkg.Manifest.ID, h.installPlugin(ctx, actor, pkg, appr)
	})
}

// AdminUpdatePlugin godoc
//
//	@Summary     Update a plugin to a newer version
//	@Description As install, for a newer version of the same plugin. New permissions must be accepted. Bot data and
//	@Description sticker ids stay.
//	@Description **Access:** Server Admin (a plugin with code also needs the password).
//	@Tags        plugins
//	@Accept      mpfd
//	@Produce     json
//	@Security    BearerAuth
//	@Param       id       path     string true "Plugin ID"
//	@Param       file     formData file   true "The .coveplugin file"
//	@Param       approval formData string true "Approval JSON"
//	@Success     200 {object} PluginListItem
//	@Router      /api/admin/plugins/{id}/update [post]
func (h *Handler) AdminUpdatePlugin(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	h.changePlugin(w, r, http.StatusOK, func(ctx context.Context, actor *models.User, pkg *plugin.Package, appr PluginApproval) (string, refusal) {
		return id, h.updatePlugin(ctx, actor, id, pkg, appr)
	})
}

// AdminPatchPlugin godoc
//
//	@Summary     Switch a plugin on or off
//	@Description **Access:** Server Moderator to switch off; Server Admin to switch on (with the password for code).
//	@Tags        plugins
//	@Accept      json
//	@Produce     json
//	@Security    BearerAuth
//	@Param       id   path string             true "Plugin ID"
//	@Param       body body PluginPatchRequest true "Switch"
//	@Success     200 {object} PluginListItem
//	@Router      /api/admin/plugins/{id} [patch]
func (h *Handler) AdminPatchPlugin(w http.ResponseWriter, r *http.Request) {
	actor, id := adminActor(r), r.PathValue("id")
	var body PluginPatchRequest
	if !decodeJSON(w, r, &body, "apiErrors.invalid_json") {
		return
	}
	if body.Enabled == nil {
		pluginError(http.StatusBadRequest, "apiErrors.invalid_json", nil)(w)
		return
	}
	on := *body.Enabled
	if on && !mayInstall(actor) {
		pluginError(http.StatusForbidden, "admin.errors.bot_install_admin_only", nil)(w)
		return
	}
	if refuse := h.withPluginLock(context.WithoutCancel(r.Context()), func() refusal {
		h.recoverPlugins()
		p, err := h.Store.GetPlugin(id)
		if errors.Is(err, store.ErrPluginNotFound) {
			return pluginError(http.StatusNotFound, "plugins.errors.not_found", nil)
		}
		if err != nil || p.State != models.PluginActive {
			return refuseInternal("plugins: load "+id, errors.Join(err, errors.New("not ready")), "plugins.errors.failed")
		}
		if on && p.Bot != nil {
			if rec, err := h.Store.GetBotPackage(p.Bot.BotID); err == nil {
				m, _, err := parseStored(rec)
				if err != nil {
					return refuseInternal("plugins: read bot of "+id, err, "plugins.errors.failed")
				}
				if r := botBlockRefusal(h.botBlock(m)); r != nil {
					return r
				}
				if rec.HasCode() {
					if status, key := h.checkStepUp(actor, body.Password); status != 0 {
						return func(w http.ResponseWriter) { writeError(w, status, key) }
					}
				}
			}
		}
		if err := h.switchPlugin(p, on); err != nil {
			return refuseInternal("plugins: switch "+id, err, "plugins.errors.failed")
		}
		p.Enabled = on
		if err := h.Store.SavePlugin(p); err != nil {
			return refuseInternal("plugins: save "+id, err, "plugins.errors.failed")
		}
		h.wakePluginBot(p)
		action := "plugin.enable"
		if !on {
			action = "plugin.disable"
		}
		h.audit(actor, action, id)
		return nil
	}); refuse != nil {
		refuse(w)
		return
	}
	h.writePlugin(w, http.StatusOK, id)
}

// AdminDeletePlugin godoc
//
//	@Summary     Remove a plugin
//	@Description Removes everything it added. Stickers already sent stay viewable.
//	@Description **Access:** Server Admin.
//	@Tags        plugins
//	@Produce     json
//	@Security    BearerAuth
//	@Param       id path string true "Plugin ID"
//	@Success     200 {object} StatusResponse
//	@Router      /api/admin/plugins/{id} [delete]
func (h *Handler) AdminDeletePlugin(w http.ResponseWriter, r *http.Request) {
	actor, id := adminActor(r), r.PathValue("id")
	if refuse := h.withPluginLock(context.WithoutCancel(r.Context()), func() refusal {
		h.recoverPlugins()
		p, err := h.Store.GetPlugin(id)
		if errors.Is(err, store.ErrPluginNotFound) {
			return pluginError(http.StatusNotFound, "plugins.errors.not_found", nil)
		}
		if err != nil {
			return refuseInternal("plugins: load "+id, err, "plugins.errors.failed")
		}
		p.State = models.PluginRemoving
		if err := h.Store.SavePlugin(p); err != nil {
			return refuseInternal("plugins: save "+id, err, "plugins.errors.failed")
		}
		if err := h.removePluginParts(p, true); err != nil {
			return refuseInternal("plugins: remove "+id, err, "plugins.errors.failed")
		}
		h.audit(actor, "plugin.remove", id+"@"+p.Version)
		return nil
	}); refuse != nil {
		refuse(w)
		return
	}
	writeJSON(w, http.StatusOK, StatusResponse{Status: "success"})
}

// ---- Themes -------------------------------------------------------------------------------------------------------- //

// ListServerThemes godoc
//
//	@Summary     Themes of this server
//	@Description Themes that plugins added. None is applied by itself.
//	@Description **Access:** Authenticated.
//	@Tags        themes
//	@Produce     json
//	@Security    BearerAuth
//	@Success     200 {object} ServerThemeList
//	@Router      /api/themes [get]
func (h *Handler) ListServerThemes(w http.ResponseWriter, r *http.Request) {
	plugins, err := h.Store.ListPlugins()
	if err != nil {
		writeInternal(w, "themes: list", err, "plugins.errors.failed")
		return
	}
	out := ServerThemeList{Items: []ServerTheme{}}
	for _, p := range plugins {
		if !p.Enabled || (p.State != models.PluginActive && p.State != models.PluginUpdating) {
			continue
		}
		for _, t := range p.Themes {
			out.Items = append(out.Items, ServerTheme{ID: t.ID, SHA256: t.SHA256, Name: t.Name, Author: t.Author, Base: t.Base, Size: t.Size, PluginID: p.ID, PluginName: p.Name})
		}
	}
	writeJSONETag(w, r, out)
}

// GetServerTheme godoc
//
//	@Summary     Download a server theme
//	@Description The .covetheme file. The client checks it like any theme file.
//	@Description **Access:** Authenticated.
//	@Tags        themes
//	@Produce     application/octet-stream
//	@Security    BearerAuth
//	@Param       id     path string true "Theme ID"
//	@Param       sha256 path string true "Digest of the file"
//	@Success     200 {file} file
//	@Router      /api/themes/{id}/{sha256} [get]
func (h *Handler) GetServerTheme(w http.ResponseWriter, r *http.Request) {
	plugins, err := h.Store.ListPlugins()
	if err != nil {
		writeInternal(w, "themes: list", err, "plugins.errors.failed")
		return
	}
	id, sum := r.PathValue("id"), r.PathValue("sha256")
	for _, p := range plugins {
		if !p.Enabled || (p.State != models.PluginActive && p.State != models.PluginUpdating) {
			continue
		}
		for _, t := range p.Themes {
			if t.ID != id || t.SHA256 != sum {
				continue
			}
			f, _, err := h.Storage.OpenSeeker(t.Blob)
			if err != nil {
				pluginError(http.StatusNotFound, "plugins.errors.not_found", nil)(w)
				return
			}
			defer func() { _ = f.Close() }()
			w.Header().Set("Content-Disposition", `attachment; filename="theme.covetheme"`)
			serveImmutable(w, r, f, themeMIME, "theme-"+t.SHA256)
			return
		}
	}
	pluginError(http.StatusNotFound, "plugins.errors.not_found", nil)(w)
}
