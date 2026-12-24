package api

import (
	"net/http"
	"slices"
	"strings"
	"unicode/utf8"

	"github.com/google/uuid"

	"cove/backend/internal/apistd"
	"cove/backend/internal/auth"
	"cove/backend/internal/models"
)

// Chat folders: one ordered list per user, replaced as a whole with a version check. They are private to the account:
// the list is sealed at rest, never sent to another server, and announced as `folders_update` to the user's own
// connections only.

// folderHub is what the WebSocket hub offers the folder endpoints. Optional, like draftHub.
type folderHub interface {
	PublishFolders(userID string, state models.FolderState)
}

// PutFoldersRequest replaces all of the caller's folders.
type PutFoldersRequest struct {
	// Version is the one the change was made from, as last read.
	Version int64           `json:"version"`
	Folders []models.Folder `json:"folders"`
}

// FoldersConflictResponse answers a stale write: the error and the current state.
type FoldersConflictResponse struct {
	apistd.Envelope
	Version int64           `json:"version"`
	Folders []models.Folder `json:"folders"`
}

// GetFolders godoc
//
//	@Summary     Your chat folders
//	@Description The caller's folders in order, and the version a change has to name (0 before the first save). Chats the
//	@Description caller is no longer a member of are left out. **Access:** Authenticated.
//	@Tags        channels
//	@Produce     json
//	@Security    BearerAuth
//	@Success     200 {object} models.FolderState
//	@Failure     401 {object} ErrorResponse
//	@Failure     429 {object} ErrorResponse
//	@Failure     500 {object} ErrorResponse
//	@Router      /api/me/folders [get]
func (h *Handler) GetFolders(w http.ResponseWriter, r *http.Request) {
	session := auth.SessionFromContext(r.Context())
	state, err := h.Store.GetFolders(session.UserID, h.KEK)
	if err != nil {
		writeInternal(w, "get folders of "+session.UserID, err, "apiErrors.folders_failed")
		return
	}
	writeJSON(w, http.StatusOK, state)
}

// PutFolders godoc
//
//	@Summary     Replace your chat folders
//	@Description Replaces the whole ordered list: at most 20 folders of 200 chats each, a name of 1 to 24 characters after
//	@Description trimming, and an icon from the fixed list. A folder without an id gets one. Chat ids the caller is not a
//	@Description member of are ignored. A stale `version` answers 409 with the current `version` and `folders`; merge the
//	@Description change again and retry. The caller's connections get `folders_update`. **Access:** Authenticated.
//	@Tags        channels
//	@Accept      json
//	@Produce     json
//	@Security    BearerAuth
//	@Param       body body PutFoldersRequest true "Version and folders"
//	@Success     200 {object} models.FolderState
//	@Failure     400 {object} ErrorResponse
//	@Failure     401 {object} ErrorResponse
//	@Failure     409 {object} FoldersConflictResponse
//	@Failure     413 {object} ErrorResponse
//	@Failure     429 {object} ErrorResponse
//	@Failure     500 {object} ErrorResponse
//	@Router      /api/me/folders [put]
func (h *Handler) PutFolders(w http.ResponseWriter, r *http.Request) {
	session := auth.SessionFromContext(r.Context())
	var body PutFoldersRequest
	if !decodeJSON(w, r, &body, "apiErrors.invalid_json") {
		return
	}
	if !cleanFolders(body.Folders) {
		writeError(w, http.StatusBadRequest, "apiErrors.folders_invalid")
		return
	}
	state, ok, err := h.Store.PutFolders(session.UserID, h.KEK, body.Version, body.Folders)
	if err != nil {
		writeInternal(w, "put folders of "+session.UserID, err, "apiErrors.folders_failed")
		return
	}
	if !ok {
		writeJSON(w, http.StatusConflict, FoldersConflictResponse{
			Envelope: apistd.Envelope{Error: "apiErrors.folders_conflict", Code: apistd.CodeForStatus(http.StatusConflict)},
			Version:  state.Version,
			Folders:  state.Folders,
		})
		return
	}
	if fh, ok := h.Hub.(folderHub); ok {
		fh.PublishFolders(session.UserID, state)
	}
	writeJSON(w, http.StatusOK, state)
}

// cleanFolders trims the names, fills in missing ids and drops repeated chats, and reports whether the list is within
// the limits. A missing list is refused, so a malformed request cannot remove every folder.
func cleanFolders(folders []models.Folder) bool {
	if folders == nil || len(folders) > models.MaxFolders {
		return false
	}
	seen := make(map[string]bool, len(folders))
	for i := range folders {
		f := &folders[i]
		if f.ID == "" {
			f.ID = uuid.NewString()
		}
		f.Name = strings.TrimSpace(f.Name)
		n := utf8.RuneCountInString(f.Name)
		if len(f.ID) > models.MaxFolderIDBytes || seen[f.ID] || n < 1 || n > models.MaxFolderNameRune || !slices.Contains(models.FolderIcons, f.Icon) {
			return false
		}
		seen[f.ID] = true
		f.ChannelIDs = uniqueStrings(f.ChannelIDs)
		if len(f.ChannelIDs) > models.MaxFolderChats {
			return false
		}
	}
	return true
}
