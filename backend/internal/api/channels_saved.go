package api

import (
	"net/http"

	"cove/backend/internal/auth"
	"cove/backend/internal/models"
)

// apiErrSavedRestricted answers every request that would add people to, share, or delete a Saved Messages chat.
const apiErrSavedRestricted = "apiErrors.saved_channel_restricted"

// GetOrCreateSavedChannel godoc
//
//	@Summary     Get or create your Saved Messages chat
//	@Description Returns the caller's private "Saved Messages" chat, creating it on first use: a channel of kind `saved`
//	@Description with its own channel key, the caller as its only member, pinned to the top of their list. Calling it again
//	@Description (also concurrently, from several devices) returns the same chat with **200**; the call that creates it
//	@Description answers **201**. The chat has no invite link, never appears in explore, cannot be joined, invited to,
//	@Description shared with another server, given to a bot or deleted (it can be cleared with `POST /api/channels/{id}/clear`),
//	@Description and its title is localized by the client. Messages are saved into it with the ordinary message endpoints.
//	@Description **Access:** Authenticated.
//	@Tags        channels
//	@Produce     json
//	@Security    BearerAuth
//	@Success     200 {object} ChannelResponse "the existing Saved Messages chat"
//	@Success     201 {object} ChannelResponse "created by this call"
//	@Failure     401 {object} ErrorResponse
//	@Failure     429 {object} ErrorResponse
//	@Failure     500 {object} ErrorResponse
//	@Router      /api/me/saved [post]
func (h *Handler) GetOrCreateSavedChannel(w http.ResponseWriter, r *http.Request) {
	session := auth.SessionFromContext(r.Context())
	ch, created, err := h.ensureSavedChannel(session.UserID)
	if err != nil {
		writeInternal(w, "saved channel", err, "apiErrors.channel_create_failed")
		return
	}
	status := http.StatusOK
	if created {
		status = http.StatusCreated
	}
	writeJSON(w, status, h.toChannelResponse(ch, session.UserID))
}

// ensureSavedChannel is GetOrCreateSavedChannel that also tells the user's devices what it changed.
func (h *Handler) ensureSavedChannel(userID string) (*models.Channel, bool, error) {
	ch, prefs, created, err := h.Store.GetOrCreateSavedChannel(userID, h.KEK)
	if err != nil {
		return nil, false, err
	}
	// Placing the new chat at the top moved the user's other pinned chats down: their devices get the new order.
	for _, uc := range prefs {
		h.publishPrefs(uc)
	}
	// The user's other devices learn of the new chat the way they learn of any channel.
	if created && h.Hub != nil {
		h.Hub.BroadcastChannelCreated(ch)
	}
	return ch, created, nil
}
