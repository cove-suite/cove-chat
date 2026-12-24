package store

import (
	"time"

	"cove/backend/internal/db"
	"cove/backend/internal/models"
)

// ErrReminderLimit means the user already has the most reminders allowed.
var ErrReminderLimit = db.ErrReminderLimit

// SetReminder stores a reminder, assigning its id and creation time; one already waiting for the same message is moved
// instead (created false).
func (s *Store) SetReminder(r *models.Reminder) (*models.Reminder, bool, error) {
	r.ID = NewMessageID()
	r.CreatedAt = time.Now().UTC()
	r.RemindAt = r.RemindAt.UTC()
	return s.db.SetReminder(r, models.MaxRemindersPerUser)
}

// ListReminders returns the user's waiting reminders, soonest first.
func (s *Store) ListReminders(userID string) ([]*models.Reminder, error) {
	return s.db.ListReminders(userID)
}

// GetReminder returns one of the user's reminders.
func (s *Store) GetReminder(userID, id string) (*models.Reminder, error) {
	return s.db.GetReminder(userID, id)
}

// MoveReminder sets a new time on a waiting reminder.
func (s *Store) MoveReminder(userID, id string, at time.Time) (*models.Reminder, error) {
	return s.db.MoveReminder(userID, id, at.UTC())
}

// DeleteReminder cancels a waiting reminder and returns it.
func (s *Store) DeleteReminder(userID, id string) (*models.Reminder, error) {
	return s.db.DeleteReminder(userID, id)
}

// DeliverReminder stores the reminder's message and removes the reminder at once (see db.DeliverReminder).
func (s *Store) DeliverReminder(r *models.Reminder, msg *models.Message, now time.Time) error {
	if err := s.db.DeliverReminder(r.UserID, r.ID, now, msg); err != nil {
		return err
	}
	s.messagesSaved.Add(1)
	s.unarchiveOnMessage(msg)
	return nil
}

// FailReminder counts a failed delivery (see db.FailReminder).
func (s *Store) FailReminder(userID, id string, now time.Time, maxAttempts int) (bool, error) {
	return s.db.FailReminder(userID, id, now, maxAttempts)
}

// DueReminders lists up to limit reminders due at now as (user id, id) pairs.
func (s *Store) DueReminders(now time.Time, limit int) ([][2]string, error) {
	return s.db.DueReminders(now, limit)
}

// DeleteUserReminders removes all the reminders of a user.
func (s *Store) DeleteUserReminders(userID string) error { return s.db.DeleteUserReminders(userID) }
