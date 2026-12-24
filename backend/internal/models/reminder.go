package models

import "time"

// MaxRemindersPerUser is how many reminders one user can have waiting. The time window is the one of scheduled
// messages (MinScheduleDelay, MaxScheduleAhead).
const MaxRemindersPerUser = 100

// Reminder asks the server to post a note about a message into its owner's Saved Messages at RemindAt. It holds only
// where the message is, never its text. Only the owner can see, move or delete it, and it never leaves this server.
type Reminder struct {
	ID        string    `json:"id"`
	UserID    string    `json:"user_id"`
	ChannelID string    `json:"channel_id"`
	MessageID string    `json:"message_id"`
	RemindAt  time.Time `json:"remind_at"`
	CreatedAt time.Time `json:"created_at"`
	// Attempts and RetryAt belong to the sender: how often delivery failed and when it is tried again.
	Attempts int       `json:"attempts,omitempty"`
	RetryAt  time.Time `json:"retry_at,omitzero"`
}

// DueAt is when the sender should next try the reminder.
func (r *Reminder) DueAt() time.Time {
	if r.RetryAt.After(r.RemindAt) {
		return r.RetryAt
	}
	return r.RemindAt
}
