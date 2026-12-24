package models

// Limits of a user's chat folders.
const (
	MaxFolders        = 20
	MaxFolderChats    = 200
	MaxFolderNameRune = 24
	MaxFolderIDBytes  = 64
)

// FolderIcons are the icons a folder can have.
var FolderIcons = []string{"folder", "home", "laptop", "star", "users", "bot", "music", "plane", "dumbbell"}

// Folder is one of a user's chat folders. It is private to the account and never sent to another server.
type Folder struct {
	ID         string   `json:"id"`
	Name       string   `json:"name"`
	Icon       string   `json:"icon" enums:"folder,home,laptop,star,users,bot,music,plane,dumbbell"`
	ChannelIDs []string `json:"channel_ids"`
}

// FolderState is the user's whole ordered list of folders and the version a change has to name.
type FolderState struct {
	Version int64    `json:"version"`
	Folders []Folder `json:"folders"`
}
