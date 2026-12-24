package ws

import (
	"context"
	"encoding/json"
	"errors"
	"time"

	"cove/backend/internal/crypto"
	"cove/backend/internal/db"
	"cove/backend/internal/logger"
	"cove/backend/internal/models"
	"cove/backend/internal/store"
)

// Reminders. When one is due the server posts a `reminder` message into its owner's Saved Messages, sent in their name,
// with an encrypted body `{channel_id, message_id}`. The sender runs as a leader job like the scheduled one; storing the
// message and removing the reminder are one transaction, so it is posted exactly once even if two nodes ran it.

const (
	reminderMaxAttempts = 5
	reminderBatch       = 50
)

// PublishReminder tells all the devices of a user that one of their reminders changed, as `reminder_update`. action is
// created, updated, deleted, sent or dropped; created and updated carry the item.
func (h *Hub) PublishReminder(userID, action string, r *models.Reminder) {
	payload := map[string]any{"action": action, "id": r.ID}
	if action == "created" || action == "updated" {
		payload["item"] = map[string]any{
			"id": r.ID, "channel_id": r.ChannelID, "message_id": r.MessageID, "remind_at": r.RemindAt, "created_at": r.CreatedAt,
		}
	}
	raw, err := json.Marshal(payload)
	if err != nil {
		return
	}
	h.SendToUser(userID, &models.WSMessage{Type: "reminder_update", Payload: raw})
}

// RunReminderSender posts reminders when they are due until ctx ends. Run it on one node only (the cluster leader). A
// pass at start-up posts what came due while the server was down.
func (h *Hub) RunReminderSender(ctx context.Context, interval time.Duration) {
	t := time.NewTicker(interval)
	defer t.Stop()
	for {
		h.SendDueReminders(ctx, time.Now())
		select {
		case <-ctx.Done():
			return
		case <-t.C:
		}
	}
}

// SendDueReminders posts every reminder due at now and returns how many it posted.
func (h *Hub) SendDueReminders(ctx context.Context, now time.Time) int {
	sent := 0
	for ctx.Err() == nil {
		due, err := h.store.DueReminders(now, reminderBatch)
		if err != nil {
			logger.Warnf("reminders: list due: %v", err)
			return sent
		}
		progress := 0
		for _, d := range due {
			if ctx.Err() != nil {
				return sent
			}
			userID, id := d[0], d[1]
			posted, err := h.sendReminder(userID, id, now)
			switch {
			case errors.Is(err, db.ErrNotFound): // deleted, moved or posted by someone else meanwhile
				progress++
			case err != nil:
				logger.Warnf("reminders: send %s of %s: %v", id, userID, err)
				dropped, ferr := h.store.FailReminder(userID, id, now, reminderMaxAttempts)
				if ferr != nil {
					continue
				}
				progress++
				if dropped {
					logger.Warnf("reminders: gave up on %s of %s", id, userID)
					h.PublishReminder(userID, "dropped", &models.Reminder{ID: id})
				}
			default:
				progress++
				if posted {
					sent++
				}
			}
		}
		if len(due) < reminderBatch || progress == 0 {
			return sent
		}
	}
	return sent
}

// sendReminder posts one due reminder. posted is false when there is nobody to post it to.
func (h *Hub) sendReminder(userID, id string, now time.Time) (posted bool, err error) {
	// A deleted account gets nothing.
	u, err := h.store.GetUser(userID)
	if errors.Is(err, db.ErrNotFound) || (err == nil && u.Status == "deleted") {
		return false, h.store.DeleteUserReminders(userID)
	}
	if err != nil {
		return false, err
	}
	ch, err := h.store.GetChannel(store.SavedChannelID(userID))
	missing := errors.Is(err, db.ErrNotFound)
	if err != nil && !missing {
		return false, err
	}
	// Read after the chat: account deletion removes reminders first, so a chat it removed is not made again here.
	r, err := h.store.GetReminder(userID, id)
	if err != nil {
		return false, err
	}
	if missing {
		saved, prefs, created, err := h.store.GetOrCreateSavedChannel(userID, h.kek)
		if err != nil {
			return false, err
		}
		ch = saved
		for _, uc := range prefs {
			h.BroadcastChannelPrefs(uc)
		}
		if created {
			h.BroadcastChannelCreated(ch)
		}
	}
	key, err := h.store.DecryptChannelKey(ch, h.kek)
	if err != nil {
		return false, err
	}
	body, err := json.Marshal(map[string]string{"channel_id": r.ChannelID, "message_id": r.MessageID})
	if err != nil {
		return false, err
	}
	nonce, ciphertext, err := crypto.SealGCM(key, body)
	if err != nil {
		return false, err
	}
	msg := &models.Message{
		ID: store.NewMessageID(), ChannelID: ch.ID, SenderID: userID, Type: models.MessageTypeReminder,
		Ciphertext: ciphertext, Nonce: nonce, Compression: "none", SentAt: time.Now().UTC(),
	}
	if err := h.store.DeliverReminder(r, msg, now); err != nil {
		return false, err
	}
	h.BroadcastMessage(msg)
	h.notifyPush(msg)
	h.PublishReminder(userID, "sent", r)
	return true, nil
}
