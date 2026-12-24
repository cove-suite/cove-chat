package db

import (
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"

	"cove/backend/internal/db/engine"
	"cove/backend/internal/models"
)

// Reminders (see models.Reminder) are stored as
//
//	rm:{user_id}                        all the user's waiting reminders (JSON list)
//	rmd:{due unix ms, 20 digits}:{id}   the due index: value is the user id
//
// One record per user makes the cap and "one per message" part of a single read-modify-write, so concurrent requests
// (also on several nodes) cannot get around them. Delivery stores the message and removes the reminder in ONE
// transaction: it happens exactly once, and a move or delete racing it either wins or finds the reminder gone.

const (
	prefixReminders   = "rm:"
	prefixReminderDue = "rmd:"
)

// ErrReminderLimit means the user already has the most reminders allowed.
var ErrReminderLimit = errors.New("db: too many reminders")

func reminderDueKey(r *models.Reminder) string {
	return fmt.Sprintf("%s%020d:%s", prefixReminderDue, r.DueAt().UTC().UnixMilli(), r.ID)
}

func readReminders(txn engine.Reader, userID string) ([]*models.Reminder, error) {
	val, err := txn.Get([]byte(prefixReminders + userID))
	if errors.Is(err, engine.ErrNotFound) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	var list []*models.Reminder
	return list, json.Unmarshal(val, &list)
}

func writeReminders(txn engine.Txn, userID string, list []*models.Reminder) error {
	key := []byte(prefixReminders + userID)
	if len(list) == 0 {
		return txn.Delete(key)
	}
	data, err := json.Marshal(list)
	if err != nil {
		return err
	}
	return txn.Set(key, data)
}

// changeReminder runs fn on one of the user's reminders in a transaction, then stores it and moves its due entry. With
// remove it is deleted instead. A missing reminder is ErrNotFound; an error of fn changes nothing.
func (d *DB) changeReminder(userID, id string, remove bool, fn func(txn engine.Txn, r *models.Reminder) error) (*models.Reminder, error) {
	var out *models.Reminder
	err := d.eng.Update(func(txn engine.Txn) error {
		list, err := readReminders(txn, userID)
		if err != nil {
			return err
		}
		i := slices.IndexFunc(list, func(r *models.Reminder) bool { return r.ID == id })
		if i < 0 {
			return ErrNotFound
		}
		r := list[i]
		if err := txn.Delete([]byte(reminderDueKey(r))); err != nil {
			return err
		}
		if fn != nil {
			if err := fn(txn, r); err != nil {
				return err
			}
		}
		if remove {
			list = slices.Delete(list, i, i+1)
		} else if err := txn.Set([]byte(reminderDueKey(r)), []byte(userID)); err != nil {
			return err
		}
		out = r
		return writeReminders(txn, userID, list)
	})
	if err != nil {
		return nil, err
	}
	return out, nil
}

// SetReminder stores r, or, when the user already has one for that message, moves that one to r.RemindAt and keeps its
// id. created is false for a move. A new one past limit is ErrReminderLimit.
func (d *DB) SetReminder(r *models.Reminder, limit int) (out *models.Reminder, created bool, err error) {
	err = d.eng.Update(func(txn engine.Txn) error {
		list, err := readReminders(txn, r.UserID)
		if err != nil {
			return err
		}
		i := slices.IndexFunc(list, func(x *models.Reminder) bool { return x.ChannelID == r.ChannelID && x.MessageID == r.MessageID })
		if created = i < 0; created {
			if len(list) >= limit {
				return ErrReminderLimit
			}
			n := *r
			out = &n
			list = append(list, out)
		} else {
			out = list[i]
			if err := txn.Delete([]byte(reminderDueKey(out))); err != nil {
				return err
			}
			out.RemindAt, out.Attempts, out.RetryAt = r.RemindAt, 0, time.Time{}
		}
		if err := txn.Set([]byte(reminderDueKey(out)), []byte(r.UserID)); err != nil {
			return err
		}
		return writeReminders(txn, r.UserID, list)
	})
	if err != nil {
		return nil, false, err
	}
	return out, created, nil
}

// ListReminders returns the user's waiting reminders, soonest first.
func (d *DB) ListReminders(userID string) ([]*models.Reminder, error) {
	list, err := readReminders(d.eng, userID)
	if err != nil {
		return nil, err
	}
	slices.SortFunc(list, func(a, b *models.Reminder) int {
		if c := a.RemindAt.Compare(b.RemindAt); c != 0 {
			return c
		}
		return strings.Compare(a.ID, b.ID)
	})
	return list, nil
}

// GetReminder returns one of the user's reminders, or ErrNotFound.
func (d *DB) GetReminder(userID, id string) (*models.Reminder, error) {
	list, err := readReminders(d.eng, userID)
	if err != nil {
		return nil, err
	}
	if i := slices.IndexFunc(list, func(r *models.Reminder) bool { return r.ID == id }); i >= 0 {
		return list[i], nil
	}
	return nil, ErrNotFound
}

// MoveReminder sets a new time on a waiting reminder.
func (d *DB) MoveReminder(userID, id string, at time.Time) (*models.Reminder, error) {
	return d.changeReminder(userID, id, false, func(_ engine.Txn, r *models.Reminder) error {
		r.RemindAt, r.Attempts, r.RetryAt = at, 0, time.Time{}
		return nil
	})
}

// DeleteReminder removes a waiting reminder and returns it.
func (d *DB) DeleteReminder(userID, id string) (*models.Reminder, error) {
	return d.changeReminder(userID, id, true, nil)
}

// DeliverReminder stores msg and removes the reminder it is for, in one transaction. A reminder that is gone (already
// delivered, deleted) or was moved past now is ErrNotFound and nothing is stored.
func (d *DB) DeliverReminder(userID, id string, now time.Time, msg *models.Message) error {
	data, err := json.Marshal(msg)
	if err != nil {
		return err
	}
	_, err = d.changeReminder(userID, id, true, func(txn engine.Txn, r *models.Reminder) error {
		if r.DueAt().After(now) {
			return ErrNotFound
		}
		return txn.Set([]byte(messageKey(msg.ChannelID, msg.ID)), data)
	})
	return err
}

// FailReminder counts a failed delivery and puts the next try off a little longer each time. After maxAttempts the
// reminder is removed and dropped is true.
func (d *DB) FailReminder(userID, id string, now time.Time, maxAttempts int) (dropped bool, err error) {
	r, err := d.GetReminder(userID, id)
	if err != nil {
		return false, err
	}
	if r.Attempts+1 >= maxAttempts {
		_, err = d.changeReminder(userID, id, true, func(_ engine.Txn, r *models.Reminder) error {
			if r.DueAt().After(now) { // moved by its owner meanwhile: that one still has to arrive
				return ErrNotFound
			}
			return nil
		})
		return err == nil, err
	}
	_, err = d.changeReminder(userID, id, false, func(_ engine.Txn, r *models.Reminder) error {
		r.Attempts++
		r.RetryAt = now.UTC().Add(time.Duration(r.Attempts) * time.Minute)
		return nil
	})
	return false, err
}

// DueReminders lists up to limit reminders due at now (oldest first) as (user id, reminder id) pairs. Index entries
// whose reminder is gone are removed on the way.
func (d *DB) DueReminders(now time.Time, limit int) ([][2]string, error) {
	type due struct{ key, user, id string }
	var found []due
	end := fmt.Sprintf("%s%020d;", prefixReminderDue, now.UTC().UnixMilli()) // ';' sorts right after ':'
	err := d.eng.Scan([]byte(prefixReminderDue), engine.ScanOpts{Limit: limit}, func(k, v []byte) error {
		if string(k) >= end {
			return engine.ErrStopScan
		}
		found = append(found, due{key: string(k), user: string(v), id: string(k[len(prefixReminderDue)+21:])})
		return nil
	})
	if err != nil {
		return nil, err
	}
	var out [][2]string
	for _, f := range found {
		r, err := d.GetReminder(f.user, f.id)
		switch {
		case errors.Is(err, ErrNotFound):
			_ = d.eng.Delete([]byte(f.key))
		case err != nil:
			return nil, err
		case reminderDueKey(r) == f.key:
			out = append(out, [2]string{f.user, f.id})
		}
	}
	return out, nil
}

// DeleteUserReminders removes every reminder of a user (an account being deleted).
func (d *DB) DeleteUserReminders(userID string) error {
	return d.eng.Update(func(txn engine.Txn) error {
		list, err := readReminders(txn, userID)
		if err != nil {
			return err
		}
		for _, r := range list {
			if err := txn.Delete([]byte(reminderDueKey(r))); err != nil {
				return err
			}
		}
		return writeReminders(txn, userID, nil)
	})
}
