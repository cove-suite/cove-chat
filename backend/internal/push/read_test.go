package push

import (
	"testing"
	"time"

	"cove/backend/internal/models"
)

func TestReadIsPushedOnceToOtherUnifiedPushDevicesThatWereWoken(t *testing.T) {
	t.Parallel()
	r := newRig(t, time.Minute)
	r.st.addMember("c1", "alice")
	r.st.addMember("c1", "bob")
	for _, s := range []string{"phone", "reader", "browser"} {
		r.st.addSub("bob", s, "https://push.example/"+s, false)
	}
	r.st.mu.Lock()
	for _, s := range r.st.subs {
		if s.SessionID == "browser" {
			s.Provider = models.PushProviderWebPush
		}
	}
	r.st.mu.Unlock()

	r.d.ChatRead("bob", "c1", "reader")
	r.d.Wait()
	if n := len(r.sender.snapshot()); n != 0 {
		t.Fatalf("%d pushes for a chat nobody was woken for", n)
	}
	r.d.MessageCreated(msg("m1", "c1", "alice"))
	r.d.Wait()
	before := len(r.sender.snapshot())
	r.d.ChatRead("bob", "c1", "reader")
	r.d.ChatRead("bob", "c1", "reader")
	r.d.Wait()
	got := r.sender.snapshot()[before:]
	if len(got) != 1 || got[0].endpoint != "https://push.example/phone" || got[0].payload != (Payload{Type: PayloadTypeRead, ChannelID: "c1"}) {
		t.Fatalf("read pushes = %+v", got)
	}
}
