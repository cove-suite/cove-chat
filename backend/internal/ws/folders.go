package ws

import (
	"encoding/json"

	"cove/backend/internal/models"
)

// PublishFolders sends the user's new chat folders to all their connections, on every node, as `folders_update`. The
// connection that saved them gets it too: clients ignore a version they already have.
func (h *Hub) PublishFolders(userID string, state models.FolderState) {
	raw, err := json.Marshal(state)
	if err != nil {
		return
	}
	h.sendUsers([]string{userID}, &models.WSMessage{Type: "folders_update", Payload: raw})
}
