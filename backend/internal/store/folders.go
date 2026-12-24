package store

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"slices"

	"cove/backend/internal/crypto"
	"cove/backend/internal/db"
	"cove/backend/internal/models"
)

// foldersKey is the key that seals one user's folders (their names are private): derived from the server KEK and the
// user id, so a record copied to another user does not open.
func foldersKey(kek []byte, userID string) []byte {
	mac := hmac.New(sha256.New, kek)
	mac.Write([]byte("cove:folders:v1:" + userID))
	return mac.Sum(nil)
}

// GetFolders returns the user's chat folders without the chats they are no longer in.
func (s *Store) GetFolders(userID string, kek []byte) (models.FolderState, error) {
	rec, err := s.db.GetFolderRecord(userID)
	if err != nil {
		return models.FolderState{}, err
	}
	return s.openFolders(userID, kek, rec)
}

// PutFolders replaces the user's folders if version is still current. It returns the state stored afterwards; ok is
// false when the version was stale and nothing was written. Chat ids the user is not a member of are left out.
func (s *Store) PutFolders(userID string, kek []byte, version int64, folders []models.Folder) (state models.FolderState, ok bool, err error) {
	member, err := s.db.ActiveChannelIDs(userID)
	if err != nil {
		return state, false, err
	}
	keepMemberChats(folders, member)
	data, err := json.Marshal(folders)
	if err != nil {
		return state, false, err
	}
	sealed, err := crypto.EncryptAES256GCM(foldersKey(kek, userID), data)
	if err != nil {
		return state, false, fmt.Errorf("store: seal folders: %w", err)
	}
	rec, ok, err := s.db.PutFolderRecord(userID, version, sealed)
	if err != nil {
		return state, false, err
	}
	state, err = s.openFolders(userID, kek, rec)
	return state, ok, err
}

// openFolders unseals a record. Chats the user left, was removed from or that were deleted are dropped from the answer
// only; the next change the user saves stores the shorter list.
func (s *Store) openFolders(userID string, kek []byte, rec db.FolderRecord) (models.FolderState, error) {
	state := models.FolderState{Version: rec.Version, Folders: []models.Folder{}}
	if len(rec.Sealed) == 0 {
		return state, nil
	}
	data, err := crypto.DecryptAES256GCM(foldersKey(kek, userID), rec.Sealed)
	if err != nil {
		return state, fmt.Errorf("store: open folders: %w", err)
	}
	if err := json.Unmarshal(data, &state.Folders); err != nil {
		return state, fmt.Errorf("store: open folders: %w", err)
	}
	member, err := s.db.ActiveChannelIDs(userID)
	if err != nil {
		return state, err
	}
	keepMemberChats(state.Folders, member)
	return state, nil
}

func keepMemberChats(folders []models.Folder, member map[string]bool) {
	for i := range folders {
		ids := slices.DeleteFunc(folders[i].ChannelIDs, func(id string) bool { return !member[id] })
		if ids == nil {
			ids = []string{}
		}
		folders[i].ChannelIDs = ids
	}
}
