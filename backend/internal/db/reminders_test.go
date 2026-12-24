package db_test

import (
	"errors"
	"fmt"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"cove/backend/internal/db"
	"cove/backend/internal/models"
)

func rem(user, id, msg string, at time.Time) *models.Reminder {
	return &models.Reminder{ID: id, UserID: user, ChannelID: "c1", MessageID: msg, RemindAt: at, CreatedAt: at}
}

func TestReminders_OnePerMessageAndCapUnderConcurrency(t *testing.T) {
	t.Parallel()
	d := openIdx(t)
	at := time.Now().Add(time.Hour)

	// Many requests for the same message leave one reminder.
	var created atomic.Int32
	var wg sync.WaitGroup
	for i := range 12 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			_, isNew, err := d.SetReminder(rem("u1", fmt.Sprint("a", i), "m-same", at), 5)
			if err != nil {
				t.Error(err)
			}
			if isNew {
				created.Add(1)
			}
		}()
	}
	wg.Wait()
	if l, _ := d.ListReminders("u1"); len(l) != 1 || created.Load() != 1 {
		t.Fatalf("%d reminders, %d created, want 1 and 1", len(l), created.Load())
	}
	// Concurrent creates for different messages stop at the cap.
	var refused atomic.Int32
	for i := range 12 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			_, _, err := d.SetReminder(rem("u1", fmt.Sprint("b", i), fmt.Sprint("m", i), at), 5)
			switch {
			case errors.Is(err, db.ErrReminderLimit):
				refused.Add(1)
			case err != nil:
				t.Error(err)
			}
		}()
	}
	wg.Wait()
	if l, _ := d.ListReminders("u1"); len(l) != 5 || refused.Load() != 8 {
		t.Fatalf("%d reminders, %d refused, want 5 and 8", len(l), refused.Load())
	}
	// Moving one is allowed at the cap.
	if r, isNew, err := d.SetReminder(rem("u1", "z", "m-same", at.Add(time.Hour)), 5); err != nil || isNew || !r.RemindAt.Equal(at.Add(time.Hour)) || r.ID == "z" {
		t.Fatalf("move at the cap = %+v %v %v", r, isNew, err)
	}
}

func TestReminders_DeliverExactlyOnce(t *testing.T) {
	t.Parallel()
	d := openIdx(t)
	now := time.Now()
	for _, r := range []*models.Reminder{rem("u1", "r1", "m1", now.Add(time.Minute)), rem("u1", "r2", "m2", now.Add(time.Hour))} {
		if _, _, err := d.SetReminder(r, 100); err != nil {
			t.Fatal(err)
		}
	}
	if due, _ := d.DueReminders(now, 10); len(due) != 0 {
		t.Fatalf("due early: %v", due)
	}
	later := now.Add(2 * time.Minute)
	due, err := d.DueReminders(later, 10)
	if err != nil || len(due) != 1 || due[0] != [2]string{"u1", "r1"} {
		t.Fatalf("due = %v %v", due, err)
	}
	var stored atomic.Int32
	var wg sync.WaitGroup
	for i := range 8 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			msg := &models.Message{ID: fmt.Sprint("msg", i), ChannelID: "saved", SenderID: "u1", Type: models.MessageTypeReminder, SentAt: later}
			switch err := d.DeliverReminder("u1", "r1", later, msg); {
			case err == nil:
				stored.Add(1)
			case !errors.Is(err, db.ErrNotFound):
				t.Error(err)
			}
		}()
	}
	wg.Wait()
	msgs, _ := d.ListMessages("saved", "", 10)
	if stored.Load() != 1 || len(msgs) != 1 {
		t.Fatalf("delivered %d times, %d messages", stored.Load(), len(msgs))
	}
	if _, err := d.DeleteReminder("u1", "r1"); !errors.Is(err, db.ErrNotFound) {
		t.Fatalf("delete after delivery = %v", err)
	}
	if n, _ := d.CountUnreadSince("u1", "saved", now); n != 1 {
		t.Fatalf("unread = %d, want the reminder to count although u1 is its sender", n)
	}

	// Moved past now between listing and delivery: nothing is stored.
	if _, err := d.MoveReminder("u1", "r2", now.Add(3*time.Hour)); err != nil {
		t.Fatal(err)
	}
	msg := &models.Message{ID: "late", ChannelID: "saved", SenderID: "u1", Type: models.MessageTypeReminder, SentAt: later}
	if err := d.DeliverReminder("u1", "r2", now.Add(2*time.Hour), msg); !errors.Is(err, db.ErrNotFound) {
		t.Fatalf("deliver a moved reminder = %v", err)
	}
	if msgs, _ := d.ListMessages("saved", "", 10); len(msgs) != 1 {
		t.Fatal("a moved reminder was posted")
	}
}

func TestReminders_FailuresBackOffThenDropAndUserDelete(t *testing.T) {
	t.Parallel()
	d := openIdx(t)
	now := time.Now()
	if _, _, err := d.SetReminder(rem("u1", "r1", "m1", now), 100); err != nil {
		t.Fatal(err)
	}
	if _, _, err := d.SetReminder(rem("u2", "x", "m1", now), 100); err != nil {
		t.Fatal(err)
	}
	if dropped, err := d.FailReminder("u1", "r1", now, 2); err != nil || dropped {
		t.Fatalf("first failure = %v %v", dropped, err)
	}
	if due, _ := d.DueReminders(now.Add(time.Second), 10); len(due) != 1 || due[0][0] != "u2" {
		t.Fatalf("a failed reminder is still due at once: %v", due)
	}
	if due, _ := d.DueReminders(now.Add(2*time.Minute), 10); len(due) != 2 {
		t.Fatalf("not tried again: %v", due)
	}
	// Moved by its owner while the last try was failing: it must still arrive.
	if dropped, err := d.FailReminder("u1", "r1", now, 2); !errors.Is(err, db.ErrNotFound) || dropped {
		t.Fatalf("failure of a reminder that is not due = %v %v", dropped, err)
	}
	if dropped, err := d.FailReminder("u1", "r1", now.Add(2*time.Minute), 2); err != nil || !dropped {
		t.Fatalf("last failure = %v %v", dropped, err)
	}
	if err := d.DeleteUserReminders("u2"); err != nil {
		t.Fatal(err)
	}
	if due, _ := d.DueReminders(now.Add(time.Hour), 10); len(due) != 0 {
		t.Fatalf("left over: %v", due)
	}
}
