package models

import (
	"encoding/json"
	"time"
)

// States of a plugin record. Anything but active means a change did not finish and is undone or completed by the
// next start or the next plugin change.
const (
	PluginInstalling = "installing"
	PluginActive     = "active"
	PluginUpdating   = "updating"
	PluginRemoving   = "removing"
)

// Plugin is an installed .coveplugin, kept under plg:{id}: its manifest and everything it added.
type Plugin struct {
	ID          string          `json:"id"`
	State       string          `json:"state"`
	Manifest    json.RawMessage `json:"manifest"`
	Name        string          `json:"name"`
	Version     string          `json:"version"`
	Description string          `json:"description"`
	Author      string          `json:"author"`
	License     string          `json:"license,omitempty"`
	Homepage    string          `json:"homepage,omitempty"`
	SHA256      string          `json:"sha256"`
	Signed      bool            `json:"signed"`
	Official    bool            `json:"official"`
	Enabled     bool            `json:"enabled"`
	InstalledBy string          `json:"installed_by"`
	InstalledAt time.Time       `json:"installed_at"`
	UpdatedAt   time.Time       `json:"updated_at"`

	Bot    *PluginBot    `json:"bot,omitempty"`
	Themes []PluginTheme `json:"themes,omitempty"`
	Packs  []PluginPack  `json:"packs,omitempty"`
	Emoji  []PluginImage `json:"emoji,omitempty"`

	// Undo is what an unfinished update goes back to.
	Undo *PluginUndo `json:"undo,omitempty"`
	// Trash is what a finished update no longer needs and has not deleted yet.
	Trash *PluginTrash `json:"trash,omitempty"`
}

// PluginBot is the plugin's bot account with the ids of the files it was given.
type PluginBot struct {
	BotID      string `json:"bot_id"`
	WasmBlob   string `json:"wasm_blob,omitempty"`
	AvatarBlob string `json:"avatar_blob,omitempty"`
}

// PluginTheme is a theme the plugin serves.
type PluginTheme struct {
	ID     string            `json:"id"`
	Name   map[string]string `json:"name"`
	Author string            `json:"author,omitempty"`
	Base   string            `json:"base"`
	SHA256 string            `json:"sha256"`
	Size   int64             `json:"size"`
	Blob   string            `json:"blob"`
}

// PluginPack is a sticker pack the plugin made. Key is its folder name in the plugin.
type PluginPack struct {
	Key    string        `json:"key"`
	PackID string        `json:"pack_id"`
	Items  []PluginImage `json:"items"`
}

// PluginImage is a sticker (Name is its file name) or a custom emoji (Name is the shortcode). SHA256 is that of the
// file in the plugin, so an update only stores the images that changed.
type PluginImage struct {
	Name   string `json:"name"`
	ItemID string `json:"item_id"`
	FileID string `json:"file_id"`
	SHA256 string `json:"sha256"`
}

// PluginBotState is a bot as it was before an update.
type PluginBotState struct {
	Bot      Bot                 `json:"bot"`
	Package  BotPackage          `json:"package"`
	Rules    *MarketplaceInstall `json:"rules,omitempty"`
	Commands []*BotCommand       `json:"commands"`
	AvatarID string              `json:"avatar_id"`
}

// PluginPackState is a pack as it was before an update.
type PluginPackState struct {
	Pack  Pack        `json:"pack"`
	Items []*PackItem `json:"items"`
}

// PluginUndo is the state before an update and everything the update may have created.
type PluginUndo struct {
	Previous *Plugin           `json:"previous"`
	Bot      *PluginBotState   `json:"bot,omitempty"`
	Packs    []PluginPackState `json:"packs,omitempty"`
	Emoji    []*PackItem       `json:"emoji,omitempty"`

	NewBot   *PluginBot `json:"new_bot,omitempty"`
	NewBlobs []string   `json:"new_blobs,omitempty"`
	NewPacks []string   `json:"new_packs,omitempty"`
	NewEmoji []string   `json:"new_emoji,omitempty"`
}

// PluginTrash is what to delete once an update is saved.
type PluginTrash struct {
	Blobs []string   `json:"blobs,omitempty"`
	Bot   *PluginBot `json:"bot,omitempty"`
}
