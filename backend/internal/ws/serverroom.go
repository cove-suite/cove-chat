package ws

import (
	"encoding/json"
	"slices"

	"cove/backend/internal/calls"
	"cove/backend/internal/models"
)

// The open room is not a channel, so its state goes to everyone as `voice_state`, with the people in it by name. An
// older client ignores the event; `voice_update` stays what channel calls use.

const (
	msgVoiceState = "voice_state"
	msgCallEnded  = "call_ended"
)

// Reasons of the call_ended sent to someone the server takes out of the open room.
const (
	ServerRoomRemoved = "removed"
	ServerRoomOff     = "server_room_off"
)

type roomPerson struct {
	UserID   string `json:"user_id"`
	Username string `json:"username"`
	AvatarID string `json:"avatar_id"`
}

// CallsAvailable reports whether this server can hold calls.
func (h *Hub) CallsAvailable() bool { return h.rtc != nil }

func (h *Hub) serverRoomMessage(userIDs []string) *models.WSMessage {
	people := []roomPerson{}
	for _, id := range slices.Sorted(slices.Values(userIDs)) {
		if u, err := h.store.GetUser(id); err == nil {
			people = append(people, roomPerson{UserID: u.ID, Username: u.Username, AvatarID: u.AvatarID})
		}
	}
	payload, _ := json.Marshal(map[string]any{"channel_id": calls.ServerRoomID, "users": people})
	return &models.WSMessage{Type: msgVoiceState, Payload: payload}
}

// deliverEveryone queues an open room event on every socket of this node, in the order of the dispatcher.
func (h *Hub) deliverEveryone(e *envelope) {
	h.mu.RLock()
	defer h.mu.RUnlock()
	for _, clients := range h.clients {
		for _, c := range clients {
			c.deliver(e)
		}
	}
}

func (h *Hub) serverRoomPeople() []string {
	if h.rtc == nil {
		return nil
	}
	return h.rtc.ActiveRooms()[calls.ServerRoomID]
}

// replayServerRoom shows a new connection who is in the open room, when somebody is.
func (h *Hub) replayServerRoom(userID string, people []string) {
	if u, err := h.store.GetUser(userID); err == nil && calls.MayUseServerRoom(u) {
		h.sendUsers([]string{userID}, h.serverRoomMessage(people))
	}
}

// RemoveFromServerRoom takes the user out of the open room, on whichever node it runs, and tells them why.
func (h *Hub) RemoveFromServerRoom(userID, reason string) {
	if h.rtc == nil {
		return
	}
	if slices.Contains(h.serverRoomPeople(), userID) {
		payload, _ := json.Marshal(map[string]string{"channel_id": calls.ServerRoomID, "reason": reason})
		h.sendUsers([]string{userID}, &models.WSMessage{Type: msgCallEnded, Payload: payload})
	}
	// Also when they are not listed: a join under way is not yet.
	h.rtc.RemoveUserFromChannel(userID, calls.ServerRoomID)
}

// EndServerRoom ends the open room's call for everyone in it.
func (h *Hub) EndServerRoom() {
	if h.rtc != nil {
		h.rtc.EndChannel(calls.ServerRoomID, ServerRoomOff)
	}
}
