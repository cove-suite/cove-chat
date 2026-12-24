package api

import (
	"errors"
	"net/http"

	"cove/backend/internal/auth"
	"cove/backend/internal/db"
	"cove/backend/internal/logger"
	"cove/backend/internal/models"
)

// What a member may see of a chat's history, shared by the message list, the single message and reminders.

// visibleHistory leaves out what the member cleared from their own history.
func visibleHistory(uc *models.UserChannel, msgs []*models.Message) []*models.Message {
	if uc == nil || uc.ClearedAt.IsZero() {
		return msgs
	}
	out := make([]*models.Message, 0, len(msgs))
	for _, m := range msgs {
		if m.SentAt.After(uc.ClearedAt) {
			out = append(out, m)
		}
	}
	return out
}

// attachMessageState adds what is kept beside a message. It is metadata: a failure must not take the history with it.
func (h *Handler) attachMessageState(channelID, userID string, msgs []*models.Message) {
	if err := h.Store.AttachReactions(channelID, userID, msgs); err != nil {
		logger.Warnf("api: reactions of channel %s: %v", channelID, err)
	}
	if err := h.Store.AttachPolls(channelID, userID, msgs); err != nil {
		logger.Warnf("api: polls of channel %s: %v", channelID, err)
	}
	if err := h.Store.AttachLive(channelID, msgs); err != nil {
		logger.Warnf("api: live locations of channel %s: %v", channelID, err)
	}
	if err := h.Store.AttachSOS(channelID, msgs); err != nil {
		logger.Warnf("api: SOS of channel %s: %v", channelID, err)
	}
}

// visibleMessage returns one message the user may see. Everything else is db.ErrNotFound: no such chat or message, not
// a member, or cleared.
func (h *Handler) visibleMessage(userID, channelID, messageID string) (*models.Message, error) {
	if _, err := h.Store.GetChannel(channelID); err != nil {
		return nil, err
	}
	uc, err := h.Store.GetUserChannel(userID, channelID)
	if err != nil {
		return nil, err
	}
	if uc.Status != models.StatusActive {
		return nil, db.ErrNotFound
	}
	msg, err := h.Store.GetMessage(channelID, messageID)
	if err != nil {
		return nil, err
	}
	if msg.ChannelID != channelID || msg.ID != messageID || len(visibleHistory(uc, []*models.Message{msg})) == 0 {
		return nil, db.ErrNotFound
	}
	return msg, nil
}

func messageFailure(w http.ResponseWriter, op string, err error) {
	if errors.Is(err, db.ErrNotFound) {
		writeError(w, http.StatusNotFound, "apiErrors.message_not_found")
		return
	}
	writeInternal(w, op, err, "apiErrors.messages_load_failed")
}

// GetMessage godoc
//
//	@Summary     One message of a channel
//	@Description One message in exactly the shape of an item of `GET /api/channels/{id}/messages`, with the same access rules.
//	@Description Anything the list would not show the caller (no such message or chat, not a member, cleared history) answers the
//	@Description same 404 `apiErrors.message_not_found`.
//	@Description **Access:** Channel Member.
//	@Tags        messages
//	@Produce     json
//	@Security    BearerAuth
//	@Param       id  path string true "Channel ID"
//	@Param       mid path string true "Message ID"
//	@Success     200 {object} models.Message
//	@Failure     401 {object} ErrorResponse
//	@Failure     404 {object} ErrorResponse
//	@Failure     429 {object} ErrorResponse
//	@Failure     500 {object} ErrorResponse
//	@Router      /api/channels/{id}/messages/{mid} [get]
func (h *Handler) GetMessage(w http.ResponseWriter, r *http.Request) {
	session := auth.SessionFromContext(r.Context())
	channelID := r.PathValue("id")
	msg, err := h.visibleMessage(session.UserID, channelID, r.PathValue("mid"))
	if err != nil {
		messageFailure(w, "get message of channel "+channelID, err)
		return
	}
	h.attachMessageState(channelID, session.UserID, []*models.Message{msg})
	writeJSON(w, http.StatusOK, msg)
}
