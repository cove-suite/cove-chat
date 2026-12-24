package ws

import (
	"testing"
	"time"
)

// A receipt soon after the last read_state is held back, to go out with the state of that later moment.
func TestShareOwnRead_Coalesced(t *testing.T) {
	t.Parallel()
	k := readKey{typingKey{"u1", "c1"}, true}
	h := &Hub{readSlots: map[readKey]*readSlot{k: {last: time.Now()}}}
	h.shareOwnRead(&Client{UserID: "u1"}, "c1")
	h.readMu.Lock()
	held := h.readSlots[k].pending != nil
	h.readMu.Unlock()
	h.stopReadUpdates()
	if !held {
		t.Fatal("sent at once")
	}
}
