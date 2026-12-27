package db_test

import (
	"testing"
	"time"

	"cove/backend/internal/models"
)

// Runs on Badger by default and on PostgreSQL with COVE_TEST_POSTGRES_DSN (see dbtest).
func TestRepairDeletedBotDMs(t *testing.T) {
	t.Parallel()
	d := openIdx(t)
	putUser(t, d, "ann", "ann", "")
	putUser(t, d, "bob", "bob", "")
	channel := func(id, name, kind, fed string, members []string, senders ...string) {
		t.Helper()
		if err := d.SetChannel(&models.Channel{ID: id, Name: name, Kind: kind, FedDomain: fed, CreatedAt: time.Now().UTC()}); err != nil {
			t.Fatal(err)
		}
		for _, m := range members {
			if err := d.SetUserChannel(&models.UserChannel{UserID: m, ChannelID: id, Status: models.StatusActive}); err != nil {
				t.Fatal(err)
			}
		}
		for i, s := range senders {
			if err := d.SetMessage(&models.Message{ID: id + "-" + string(rune('a'+i)), ChannelID: id, SenderID: s, SentAt: time.Now().UTC()}); err != nil {
				t.Fatal(err)
			}
		}
	}
	one := []string{"ann"}
	channel("broken", "", "", "", one, "ann", "gonebot", "gonebot")
	// The same deleted bot had a chat with a second person.
	channel("broken2", "", "", "", []string{"bob"}, "gonebot")
	channel("alone", "", "", "", one, "ann")          // a legitimate unnamed one-person group
	channel("others", "", "", "", one, "ann", "bob")  // someone who left a record behind
	channel("two", "", "", "", one, "goneA", "goneB") // several unknown senders
	channel("named", "team", "", "", one, "goneC")    // not a direct chat
	channel("saved", "", "saved", "", one, "goneD")   // not a direct chat
	channel("fed", "", "", "far.example", one, "goneE")
	channel("pair", "", "", "", []string{"ann", "bob"}, "goneF")

	n, err := d.RepairDeletedBotDMs()
	if err != nil || n != 2 {
		t.Fatalf("repair = %d, %v; want 2", n, err)
	}
	u, err := d.GetUser("gonebot")
	if err != nil || u.Username != "Deleted Account" || u.Status != "deleted" || !u.IsBot() {
		t.Fatalf("tombstone = %+v, %v", u, err)
	}
	for _, cid := range []string{"broken", "broken2"} {
		members, err := d.ListChannelMembers(cid)
		if err != nil || len(members) != 2 {
			t.Fatalf("%s has %d members (%v), want 2", cid, len(members), err)
		}
	}
	for _, cid := range []string{"alone", "others", "two", "named", "saved", "fed"} {
		if members, _ := d.ListChannelMembers(cid); len(members) != 1 {
			t.Errorf("%s was changed: %d members", cid, len(members))
		}
	}
	for _, id := range []string{"goneA", "goneB", "goneC", "goneD", "goneE", "goneF"} {
		if _, err := d.GetUser(id); err == nil {
			t.Errorf("%s got an account it should not have", id)
		}
	}
	if n, err := d.RepairDeletedBotDMs(); err != nil || n != 0 {
		t.Fatalf("second run = %d, %v; want 0", n, err)
	}
}
