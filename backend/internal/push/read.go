package push

import "cove/backend/internal/models"

// A phone that was woken for a chat shows a notification there. When the user reads the chat elsewhere, one more
// wake-up of type "read" lets it clear that notification; clients that do not know the type ignore it.

// PayloadTypeRead is the type of the wake-up that says a chat was read on another device.
const PayloadTypeRead = "read"

// maxWoken bounds the table of chats with a wake-up outstanding.
const maxWoken = 20000

func (d *Dispatcher) noteWoken(userID, channelID string) {
	d.mu.Lock()
	defer d.mu.Unlock()
	if d.woken == nil || len(d.woken) >= maxWoken {
		d.woken = make(map[string]bool)
	}
	d.woken[coalesceKey(userID, channelID)] = true
}

// ChatRead is told that the user read the chat in the session readerSessionID. It sends nothing unless this
// dispatcher woke the user's devices for the chat since the last time, so at most one per batch of wake-ups.
func (d *Dispatcher) ChatRead(userID, channelID, readerSessionID string) {
	key := coalesceKey(userID, channelID)
	d.mu.Lock()
	woken := d.woken[key]
	delete(d.woken, key)
	if st := d.coal[key]; st != nil {
		st.pending, st.count = nil, 0 // the wake-up still to come is about messages that are read now
	}
	d.mu.Unlock()
	if !woken {
		return
	}
	subs, err := d.o.Storage.ListPushSubscriptions(userID)
	if err != nil {
		return
	}
	payload := encodePayload(Payload{Type: PayloadTypeRead, ChannelID: channelID})
	for _, s := range subs {
		// UnifiedPush only: a browser has to show something for every push it gets.
		if s.Provider != models.PushProviderUnifiedPush || s.SessionID == readerSessionID || (d.o.Alive != nil && !d.o.Alive(s.SessionID)) {
			continue
		}
		d.queueSend(sendJob{sub: s, payload: payload})
	}
}
