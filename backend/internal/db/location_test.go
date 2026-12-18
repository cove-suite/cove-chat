package db_test

import (
	"errors"
	"testing"
	"time"

	"cove/backend/internal/db"
	"cove/backend/internal/models"
)

func putLocation(t *testing.T, d *db.DB, channelID, id, sender string) {
	t.Helper()
	m := &models.Message{ID: id, ChannelID: channelID, SenderID: sender, Type: models.MessageTypeLocation, SentAt: time.Now().UTC()}
	if err := d.SetMessage(m); err != nil {
		t.Fatal(err)
	}
}

func TestLive_UpdatesAreRateLimitedPerMessageAndSenderOnly(t *testing.T) {
	t.Parallel()
	d := openIdx(t)
	putLocation(t, d, "c1", "m1", "alice")
	now := time.Now().UTC()
	if err := d.StartLiveLocation("c1", "m1", 41, 29, 10, now.Add(time.Hour), now); err != nil {
		t.Fatal(err)
	}

	// The first update may follow the message at once; later ones need 5 seconds between them.
	r, err := d.UpdateLiveLocation("c1", "m1", "alice", 41.1, 29.1, 8, now.Add(time.Second))
	if err != nil || !r.Accepted || r.State.Lat != 41.1 {
		t.Fatalf("first update = %+v %v", r, err)
	}
	if r, err = d.UpdateLiveLocation("c1", "m1", "alice", 41.2, 29.2, 8, now.Add(3*time.Second)); err != nil || r.Accepted {
		t.Fatalf("update after 2 s was accepted: %+v %v", r, err)
	}
	if r.State.Lat != 41.1 {
		t.Fatalf("a dropped update changed the position: %+v", r.State)
	}
	if r, err = d.UpdateLiveLocation("c1", "m1", "alice", 41.3, 29.3, 8, now.Add(6*time.Second+time.Millisecond)); err != nil || !r.Accepted || r.State.Lat != 41.3 {
		t.Fatalf("update after 5 s = %+v %v", r, err)
	}
	// A message of another channel or another sender is refused.
	if _, err := d.UpdateLiveLocation("c1", "m1", "mallory", 1, 1, 0, now.Add(time.Minute)); !errors.Is(err, db.ErrLiveForbidden) {
		t.Fatalf("someone else's update: %v", err)
	}
	if _, err := d.UpdateLiveLocation("c1", "nope", "alice", 1, 1, 0, now); !errors.Is(err, db.ErrNotFound) {
		t.Fatalf("missing message: %v", err)
	}
	putLocation(t, d, "c1", "plain", "alice")
	if _, err := d.UpdateLiveLocation("c1", "plain", "alice", 1, 1, 0, now); !errors.Is(err, db.ErrNotLive) {
		t.Fatalf("a place that is not live took an update: %v", err)
	}
}

func TestLive_StopEndsAndLaterUpdatesAreRefused(t *testing.T) {
	t.Parallel()
	d := openIdx(t)
	putLocation(t, d, "c1", "m1", "alice")
	now := time.Now().UTC()
	_ = d.StartLiveLocation("c1", "m1", 41, 29, 0, now.Add(time.Hour), now)

	if _, err := d.StopLiveLocation("c1", "m1", "mallory", now); !errors.Is(err, db.ErrLiveForbidden) {
		t.Fatalf("stop by someone else: %v", err)
	}
	r, err := d.StopLiveLocation("c1", "m1", "alice", now.Add(time.Minute))
	if err != nil || !r.Changed || !r.State.Ended {
		t.Fatalf("stop = %+v %v", r, err)
	}
	if r, err = d.StopLiveLocation("c1", "m1", "alice", now.Add(2*time.Minute)); err != nil || r.Changed {
		t.Fatalf("second stop = %+v %v", r, err)
	}
	if _, err := d.UpdateLiveLocation("c1", "m1", "alice", 1, 1, 0, now.Add(3*time.Minute)); !errors.Is(err, db.ErrLiveEnded) {
		t.Fatalf("update after stop: %v", err)
	}
	st, err := d.GetLiveState("c1", "m1", now.Add(3*time.Minute))
	if err != nil || !st.Ended || st.Lat != 41 {
		t.Fatalf("state = %+v %v", st, err)
	}
}

func TestLive_ExpiryIsComputedAndSweptOnce(t *testing.T) {
	t.Parallel()
	d := openIdx(t)
	now := time.Now().UTC()
	putLocation(t, d, "c1", "m1", "alice")
	putLocation(t, d, "c1", "m2", "alice")
	_ = d.StartLiveLocation("c1", "m1", 1, 2, 0, now.Add(time.Minute), now)
	_ = d.StartLiveLocation("c1", "m2", 3, 4, 0, now.Add(time.Hour), now)

	// Before the end time nothing is swept; after it, the expired share is reported exactly once.
	if got, err := d.SweepLiveLocations(now.Add(30*time.Second), 10); err != nil || len(got) != 0 {
		t.Fatalf("early sweep = %+v %v", got, err)
	}
	later := now.Add(2 * time.Minute)
	if st, _ := d.GetLiveState("c1", "m1", later); st == nil || !st.Ended {
		t.Fatalf("an unswept expired share does not read as ended: %+v", st)
	}
	got, err := d.SweepLiveLocations(later, 10)
	if err != nil || len(got) != 1 || got[0].MessageID != "m1" || !got[0].State.Ended {
		t.Fatalf("sweep = %+v %v", got, err)
	}
	if got, _ := d.SweepLiveLocations(later, 10); len(got) != 0 {
		t.Fatalf("the same share was swept twice: %+v", got)
	}
	if st, _ := d.GetLiveState("c1", "m2", later); st.Ended {
		t.Fatalf("a running share ended: %+v", st)
	}
	// Deleting the message removes its record and index entry.
	if err := d.DeleteMessage("c1", "m2"); err != nil {
		t.Fatal(err)
	}
	if _, err := d.GetLiveState("c1", "m2", later); err == nil {
		t.Fatal("the state of a deleted message is still there")
	}
	if got, err := d.SweepLiveLocations(now.Add(3*time.Hour), 10); err != nil || len(got) != 0 {
		t.Fatalf("sweep after delete = %+v %v", got, err)
	}
}

func TestLive_AttachFillsOnlyLocationMessages(t *testing.T) {
	t.Parallel()
	d := openIdx(t)
	now := time.Now().UTC()
	putLocation(t, d, "c1", "m1", "alice")
	putLocation(t, d, "c1", "m2", "alice") // a plain place: no record
	_ = d.StartLiveLocation("c1", "m1", 5, 6, 7, now.Add(time.Hour), now)
	a, _ := d.GetMessage("c1", "m1")
	b, _ := d.GetMessage("c1", "m2")
	if err := d.AttachLive("c1", []*models.Message{a, b}, now); err != nil {
		t.Fatal(err)
	}
	if a.LiveState == nil || a.LiveState.Lat != 5 || a.LiveState.Acc != 7 || a.LiveState.Ended || b.LiveState != nil {
		t.Fatalf("a = %+v b = %+v", a.LiveState, b.LiveState)
	}
}
