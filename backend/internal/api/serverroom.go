package api

import (
	"errors"
	"net/http"
	"time"

	"cove/backend/internal/calls"
	"cove/backend/internal/db"
	"cove/backend/internal/models"
	"cove/backend/internal/ws"
)

// The open room (docs/open-room.md): joining and leaving are the ordinary call_* events with the call id
// `server-room`; only removing someone is an API call.

// ServerRoomRemoveRequest names who to take out of the open room.
type ServerRoomRemoveRequest struct {
	UserID string `json:"user_id"`
}

// serverRoomHub is what the hub does for the open room.
type serverRoomHub interface {
	CallsAvailable() bool
	RemoveFromServerRoom(userID, reason string)
	EndServerRoom()
}

// ServerRoomAvailable reports whether the open room is switched on and this server can hold its call.
func (h *Handler) ServerRoomAvailable() bool {
	if h.Settings == nil {
		return false
	}
	on, _ := h.Settings.ServerRoom()
	hub, ok := h.Hub.(serverRoomHub)
	return on && ok && hub.CallsAvailable()
}

// applyServerRoom takes over the saved settings; switching the room off ends its call at once.
func (h *Handler) applyServerRoom(on bool, limit int) {
	if !h.Settings.SetServerRoom(on, limit) || h.Hub == nil {
		return
	}
	if hub, ok := h.Hub.(serverRoomHub); ok && !on {
		hub.EndServerRoom()
	}
	h.Hub.BroadcastCapabilities()
}

func serverRank(role string) int {
	switch role {
	case models.ServerRoleOwner:
		return 3
	case models.ServerRoleAdmin:
		return 2
	case models.ServerRoleModerator:
		return 1
	}
	return 0
}

// RemoveFromServerRoom godoc
//
//	@Summary     Remove someone from the open room
//	@Description Takes the person out of the open room's call and keeps them out for 5 minutes. Never someone of a higher server role.
//	@Description **Access:** Moderator, Admin or Owner.
//	@Tags        voice
//	@Accept      json
//	@Produce     json
//	@Security    BearerAuth
//	@Param       body body ServerRoomRemoveRequest true "Who"
//	@Success     204
//	@Failure     403 {object} ErrorResponse
//	@Failure     404 {object} ErrorResponse
//	@Router      /api/voice/server-room/remove [post]
func (h *Handler) RemoveFromServerRoom(w http.ResponseWriter, r *http.Request) {
	actor := adminActor(r)
	var body ServerRoomRemoveRequest
	if !decodeJSONLimit(w, r, &body, 1<<10, "voice.errors.invalid_json") {
		return
	}
	hub, ok := h.Hub.(serverRoomHub)
	if !ok || !h.ServerRoomAvailable() {
		writeError(w, http.StatusNotFound, "voice.errors.server_room_off")
		return
	}
	target, err := h.Store.GetUser(body.UserID)
	if errors.Is(err, db.ErrNotFound) || (err == nil && !calls.MayUseServerRoom(target)) {
		writeError(w, http.StatusNotFound, "voice.errors.user_not_found")
		return
	}
	if err != nil {
		writeInternal(w, "open room: load user", err, "voice.errors.internal")
		return
	}
	if serverRank(target.ServerRole) > serverRank(actor.ServerRole) {
		writeError(w, http.StatusForbidden, "voice.errors.higher_role")
		return
	}
	// The ban first, so they cannot come back between the two steps.
	if err := h.Store.SetServerRoomBan(target.ID, time.Now().Add(calls.ServerRoomBan)); err != nil {
		writeInternal(w, "open room: remove", err, "voice.errors.internal")
		return
	}
	hub.RemoveFromServerRoom(target.ID, ws.ServerRoomRemoved)
	h.audit(actor, "voice.server_room.remove", target.Username)
	w.WriteHeader(http.StatusNoContent)
}
