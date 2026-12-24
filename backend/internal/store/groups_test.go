package store

import (
	"testing"
	"time"

	"cove/backend/internal/crypto"
	"cove/backend/internal/db/dbtest"
	"cove/backend/internal/models"
)

func TestDeleteUser_GroupAndOpenRoomRecords(t *testing.T) {
	t.Parallel()
	d := dbtest.Open(t, t.TempDir(), crypto.DeriveKEK("groups-test"))
	t.Cleanup(func() { _ = d.Close() })
	s := New(d)
	u, err := s.CreateUser("grouped", "a long enough password", "local.test")
	if err != nil {
		t.Fatal(err)
	}
	pos := 0
	part := func(channel, id string) *models.Message {
		return &models.Message{ID: id, ChannelID: channel, SenderID: u.ID, SentAt: time.Now(), GroupID: "g1", GroupPos: &pos, GroupSize: 2}
	}
	if _, err := s.SaveGroupMessage(nil, nil, part("c1", "m1")); err != nil {
		t.Fatal(err)
	}
	if err := s.SetServerRoomBan(u.ID, time.Now().Add(time.Hour)); err != nil {
		t.Fatal(err)
	}
	if err := s.DeleteUser(u.ID); err != nil {
		t.Fatal(err)
	}
	if banned, err := s.ServerRoomBanned(u.ID, time.Now()); err != nil || banned {
		t.Errorf("the open room record is still there (%v)", err)
	}
	// The sender's record would refuse the id in another chat.
	if _, err := s.SaveGroupMessage(nil, nil, part("c2", "m2")); err != nil {
		t.Errorf("the group record of the sender is still there: %v", err)
	}
}
