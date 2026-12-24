package db_test

import (
	"testing"
	"time"

	"cove/backend/internal/models"
)

func TestSweepGroups_RecordsWithNoParts(t *testing.T) {
	t.Parallel()
	d := openIdx(t)
	pos, now := 0, time.Now()
	part := func(channel, id string) *models.Message {
		return &models.Message{ID: id, ChannelID: channel, SenderID: "u1", SentAt: now, GroupID: "g1", GroupPos: &pos, GroupSize: 2}
	}
	if _, err := d.SetGroupMessage(part("c1", "m1"), 0); err != nil {
		t.Fatal(err)
	}
	if err := d.DeleteMessage("c1", "m1"); err != nil {
		t.Fatal(err)
	}
	if err := d.SweepGroups(now.Add(2 * models.GroupWindow)); err != nil {
		t.Fatal(err)
	}
	// Both records are gone when the id can be used again, in another chat and in the same one.
	if _, err := d.SetGroupMessage(part("c2", "m2"), 0); err != nil {
		t.Fatal(err)
	}
	now = now.Add(2 * models.GroupWindow)
	again := part("c1", "m3")
	again.SenderID = "u2"
	if _, err := d.SetGroupMessage(again, 0); err != nil {
		t.Fatal(err)
	}
}
