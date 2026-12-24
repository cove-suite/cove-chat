package api

import (
	"errors"
	"net/http"
	"time"

	"cove/backend/internal/apistd"
	"cove/backend/internal/auth"
	"cove/backend/internal/db"
	"cove/backend/internal/logger"
	"cove/backend/internal/models"
	"cove/backend/internal/store"
)

// Reminders: "remind me about this message". Only the owner sees them; they are posted into their Saved Messages when
// due (internal/ws/reminders.go). Changes are announced to the owner's devices as `reminder_update`.

// reminderHub is what the WebSocket hub offers the reminder endpoints. Optional, like folderHub.
type reminderHub interface {
	PublishReminder(userID, action string, r *models.Reminder)
}

// ReminderResponse is one waiting reminder. The message itself is read with GET /api/channels/{id}/messages/{mid}.
type ReminderResponse struct {
	ID        string    `json:"id"`
	ChannelID string    `json:"channel_id"`
	MessageID string    `json:"message_id"`
	RemindAt  time.Time `json:"remind_at"`
	CreatedAt time.Time `json:"created_at"`
}

// ReminderListResponse lists waiting reminders, soonest first.
type ReminderListResponse struct {
	Items []ReminderResponse `json:"items"`
}

// CreateReminderRequest sets a reminder about one message.
type CreateReminderRequest struct {
	ChannelID string `json:"channel_id"`
	MessageID string `json:"message_id"`
	// RemindAt is RFC 3339, between 1 minute and 365 days from now.
	RemindAt time.Time `json:"remind_at"`
}

// UpdateReminderRequest moves a reminder.
type UpdateReminderRequest struct {
	RemindAt time.Time `json:"remind_at"`
}

func toReminderResponse(r *models.Reminder) ReminderResponse {
	return ReminderResponse{ID: r.ID, ChannelID: r.ChannelID, MessageID: r.MessageID, RemindAt: r.RemindAt, CreatedAt: r.CreatedAt}
}

func (h *Handler) publishReminder(userID, action string, r *models.Reminder) {
	if rh, ok := h.Hub.(reminderHub); ok {
		rh.PublishReminder(userID, action, r)
	}
}

func writeReminderTimeInvalid(w http.ResponseWriter) {
	writeErrorCode(w, http.StatusBadRequest, apistd.CodeReminderTimeInvalid, "apiErrors.reminder_time_invalid")
}

// reminderFailure answers the error of a store call on a reminder.
func reminderFailure(w http.ResponseWriter, op string, err error) {
	if errors.Is(err, db.ErrNotFound) {
		writeError(w, http.StatusNotFound, "apiErrors.reminder_not_found")
		return
	}
	writeInternal(w, op, err, "apiErrors.reminder_failed")
}

// CreateReminder godoc
//
//	@Summary     Set a reminder about a message
//	@Description At `remind_at` (RFC 3339, from 1 minute to 365 days ahead, else 400 `reminder_time_invalid`) the server posts a
//	@Description `reminder` message into the caller's Saved Messages (created if they have none yet) with the encrypted body
//	@Description `{channel_id, message_id}`. The caller must see the message: otherwise 404, the same whether it does not exist
//	@Description or may not be seen. One reminder waits per message: setting it again moves it (200). At most 100 wait per user
//	@Description (409 `reminder_limit_reached`). The caller's devices get `reminder_update`.
//	@Description **Access:** Authenticated, member of the chat.
//	@Tags        messages
//	@Accept      json
//	@Produce     json
//	@Security    BearerAuth
//	@Param       body body CreateReminderRequest true "Message and time"
//	@Success     200 {object} ReminderResponse "an existing reminder moved"
//	@Success     201 {object} ReminderResponse
//	@Failure     400 {object} ErrorResponse
//	@Failure     401 {object} ErrorResponse
//	@Failure     404 {object} ErrorResponse
//	@Failure     409 {object} ErrorResponse
//	@Failure     429 {object} ErrorResponse
//	@Failure     500 {object} ErrorResponse
//	@Router      /api/me/reminders [post]
func (h *Handler) CreateReminder(w http.ResponseWriter, r *http.Request) {
	session := auth.SessionFromContext(r.Context())
	var req CreateReminderRequest
	if !decodeJSON(w, r, &req, "apiErrors.invalid_json") {
		return
	}
	if req.ChannelID == "" || req.MessageID == "" {
		writeError(w, http.StatusBadRequest, "apiErrors.reminder_invalid")
		return
	}
	if !validSendAt(req.RemindAt, time.Now()) {
		writeReminderTimeInvalid(w)
		return
	}
	if _, err := h.visibleMessage(session.UserID, req.ChannelID, req.MessageID); err != nil {
		messageFailure(w, "reminder in "+req.ChannelID, err)
		return
	}
	rem, created, err := h.Store.SetReminder(&models.Reminder{
		UserID: session.UserID, ChannelID: req.ChannelID, MessageID: req.MessageID, RemindAt: req.RemindAt,
	})
	switch {
	case errors.Is(err, store.ErrReminderLimit):
		writeErrorCode(w, http.StatusConflict, apistd.CodeReminderLimitReached, "apiErrors.reminder_limit_reached")
		return
	case err != nil:
		writeInternal(w, "set reminder of "+session.UserID, err, "apiErrors.reminder_failed")
		return
	}
	// The list of reminders lives in Saved Messages, so the chat has to be there. Delivery makes it too if this fails.
	if _, _, err := h.ensureSavedChannel(session.UserID); err != nil {
		logger.Warnf("api: saved messages for a reminder of %s: %v", session.UserID, err)
	}
	status, action := http.StatusOK, "updated"
	if created {
		status, action = http.StatusCreated, "created"
	}
	h.publishReminder(session.UserID, action, rem)
	writeJSON(w, status, toReminderResponse(rem))
}

// ListReminders godoc
//
//	@Summary     List your waiting reminders
//	@Description The caller's reminders that have not been posted yet, soonest first (at most 100, so not paged).
//	@Description **Access:** Authenticated.
//	@Tags        messages
//	@Produce     json
//	@Security    BearerAuth
//	@Success     200 {object} ReminderListResponse
//	@Failure     401 {object} ErrorResponse
//	@Failure     429 {object} ErrorResponse
//	@Failure     500 {object} ErrorResponse
//	@Router      /api/me/reminders [get]
func (h *Handler) ListReminders(w http.ResponseWriter, r *http.Request) {
	session := auth.SessionFromContext(r.Context())
	list, err := h.Store.ListReminders(session.UserID)
	if err != nil {
		writeInternal(w, "list reminders of "+session.UserID, err, "apiErrors.reminder_failed")
		return
	}
	items := make([]ReminderResponse, 0, len(list))
	for _, rem := range list {
		items = append(items, toReminderResponse(rem))
	}
	writeJSON(w, http.StatusOK, ReminderListResponse{Items: items})
}

// UpdateReminder godoc
//
//	@Summary     Move a reminder
//	@Description Sets a new `remind_at` (same window as when setting it). 404 when it is gone or already posted.
//	@Description **Access:** Owner.
//	@Tags        messages
//	@Accept      json
//	@Produce     json
//	@Security    BearerAuth
//	@Param       id   path string                true "Reminder ID"
//	@Param       body body UpdateReminderRequest true "New time"
//	@Success     200 {object} ReminderResponse
//	@Failure     400 {object} ErrorResponse
//	@Failure     401 {object} ErrorResponse
//	@Failure     404 {object} ErrorResponse
//	@Failure     429 {object} ErrorResponse
//	@Failure     500 {object} ErrorResponse
//	@Router      /api/me/reminders/{id} [patch]
func (h *Handler) UpdateReminder(w http.ResponseWriter, r *http.Request) {
	session := auth.SessionFromContext(r.Context())
	var req UpdateReminderRequest
	if !decodeJSON(w, r, &req, "apiErrors.invalid_json") {
		return
	}
	if !validSendAt(req.RemindAt, time.Now()) {
		writeReminderTimeInvalid(w)
		return
	}
	rem, err := h.Store.MoveReminder(session.UserID, r.PathValue("id"), req.RemindAt)
	if err != nil {
		reminderFailure(w, "move reminder of "+session.UserID, err)
		return
	}
	h.publishReminder(session.UserID, "updated", rem)
	writeJSON(w, http.StatusOK, toReminderResponse(rem))
}

// DeleteReminder godoc
//
//	@Summary     Remove a reminder
//	@Description Cancels a waiting reminder, whatever chat it is about (even one the caller has left). 404 when it is gone or
//	@Description already posted.
//	@Description **Access:** Owner.
//	@Tags        messages
//	@Produce     json
//	@Security    BearerAuth
//	@Param       id path string true "Reminder ID"
//	@Success     200 {object} StatusResponse
//	@Failure     401 {object} ErrorResponse
//	@Failure     404 {object} ErrorResponse
//	@Failure     429 {object} ErrorResponse
//	@Failure     500 {object} ErrorResponse
//	@Router      /api/me/reminders/{id} [delete]
func (h *Handler) DeleteReminder(w http.ResponseWriter, r *http.Request) {
	session := auth.SessionFromContext(r.Context())
	rem, err := h.Store.DeleteReminder(session.UserID, r.PathValue("id"))
	if err != nil {
		reminderFailure(w, "delete reminder of "+session.UserID, err)
		return
	}
	h.publishReminder(session.UserID, "deleted", rem)
	writeJSON(w, http.StatusOK, StatusResponse{Status: "success"})
}
