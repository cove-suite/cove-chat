package email

import (
	"errors"
	"net/textproto"
	"testing"
	"time"

	"cove/backend/internal/db/dbtest"
	"cove/backend/internal/models"
	"cove/backend/internal/store"
)

func TestEmail_RefusedRcpt(t *testing.T) {
	t.Parallel()
	for _, c := range []struct {
		code      int
		msg       string
		recipient bool
		server    bool
	}{
		{550, "5.1.1 <a@example.com>: Recipient address rejected: User unknown", true, false},
		{550, "No such user here", true, false},
		{553, "mailbox name not allowed", false, true},
		{550, "relaying denied", false, true},
		{550, "5.7.1 Service unavailable", false, true},
		{554, "5.7.1 Client host blocked", false, true},
		{554, "Relay access denied", false, true},
		{530, "Authentication required", false, true},
		{550, "5.1.8 Sender address rejected: Domain not found", false, true},
		{421, "closing", false, true},
		{451, "try later", false, false},
		{452, "4.2.2 mailbox full", false, false},
	} {
		err := refusedRcpt(&textproto.Error{Code: c.code, Msg: c.msg})
		if errors.Is(err, ErrRecipient) != c.recipient || errors.Is(err, ErrServer) != c.server || !errors.Is(err, ErrRefused) {
			t.Errorf("%d %s: %v", c.code, c.msg, err)
		}
	}
}

// With nothing due the messages are not read again, until a read marker or a choice changes or the wait has passed.
func TestEmail_LooksAgainOnlyWhenItCanMatter(t *testing.T) {
	t.Parallel()
	kek := make([]byte, 32)
	st := store.New(dbtest.Open(t, t.TempDir(), kek))
	alice, err := st.CreateUser("alice", "correct-horse-battery", "")
	if err != nil {
		t.Fatal(err)
	}
	bob, err := st.CreateUser("bob", "correct-horse-battery", "")
	if err != nil {
		t.Fatal(err)
	}
	ch, err := st.CreateChannel("", alice.ID, true, []string{alice.ID, bob.ID}, kek)
	if err != nil {
		t.Fatal(err)
	}
	if err := st.PutEmailRecord(&models.EmailRecord{UserID: bob.ID, Confirmed: true, Enabled: true, WaitMinutes: 60}); err != nil {
		t.Fatal(err)
	}
	s := &Service{Store: st}
	start := time.Now().UTC().Add(time.Minute)
	due := func(after time.Duration) bool {
		_, _, _, ok := s.due(bob.ID, start.Add(after))
		return ok
	}

	if due(0) || !s.waiting[bob.ID].until.Equal(start.Add(time.Hour)) {
		t.Fatalf("nothing unread: %v", s.waiting[bob.ID].until)
	}
	sent := start.Add(time.Second)
	if err := st.SaveMessage(&models.Message{ID: "m1", ChannelID: ch.ID, SenderID: alice.ID,
		Type: models.MessageTypeText, Ciphertext: []byte("x"), SentAt: sent}); err != nil {
		t.Fatal(err)
	}
	if due(30*time.Minute) || !s.waiting[bob.ID].until.Equal(start.Add(time.Hour)) {
		t.Fatal("read the messages again before anything could be due")
	}
	if due(time.Hour) || !s.waiting[bob.ID].until.Equal(sent.Add(time.Hour)) {
		t.Fatalf("waiting for the message: %v", s.waiting[bob.ID].until)
	}
	// A shorter wait counts at once.
	if _, err := st.UpdateEmailRecord(bob.ID, func(r *models.EmailRecord) error { r.WaitMinutes = 15; return nil }); err != nil {
		t.Fatal(err)
	}
	if !due(20 * time.Minute) {
		t.Fatal("missed the changed wait")
	}
}
