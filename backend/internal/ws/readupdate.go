package ws

import (
	"encoding/json"
	"time"

	"cove/backend/internal/models"
)

// "Seen" receipts. When a `read_receipt` advances a member's last_read_at in a direct message or a small group
// (models.MaxSeenMembers or fewer active members, this server only), the other members' sockets get a `read_update`
// {channel_id, user_id, last_read_at}. It is ephemeral like typing: nothing is replayed, clients get the state on
// load from GET /api/channels/{id}/members.
//
// Rules the server holds, whatever a client does:
//   - a reader who switched "Send read receipts" off shares nothing, and one who switched it off sees nothing;
//   - members with a block against the reader (either direction) are left out;
//   - events are coalesced: at most one per user per channel per readUpdateInterval, and the latest read wins.
const (
	readUpdateInterval = 2 * time.Second
	// readPruneAbove bounds the coalescing table: above it, idle entries are removed.
	readPruneAbove = 4096
)

// readKey names one stream of read events: read_update, or (own) the reader's read_state.
type readKey struct {
	typingKey
	own bool
}

// readSlot is the coalescing state of one stream.
type readSlot struct {
	last    time.Time   // when an event was last sent
	pending func()      // sends the latest read that arrived inside the interval
	timer   *time.Timer // flushes pending when the interval ends
}

// shareRead is called after a read receipt moved the user's last_read_at to `at`.
func (h *Hub) shareRead(userID, channelID string, at time.Time) {
	h.coalesceRead(readKey{typingKey: typingKey{userID, channelID}}, func() { h.sendReadUpdate(userID, channelID, at) })
}

// coalesceRead runs send now when the stream's last event is older than the interval, and otherwise holds it (latest
// wins) until the interval has passed.
func (h *Hub) coalesceRead(k readKey, send func()) {
	now := time.Now()
	h.readMu.Lock()
	if h.readClosed {
		h.readMu.Unlock()
		return
	}
	if h.readSlots == nil {
		h.readSlots = make(map[readKey]*readSlot)
	}
	slot := h.readSlots[k]
	if slot == nil {
		if len(h.readSlots) >= readPruneAbove {
			for key, s := range h.readSlots {
				if s.timer == nil && now.Sub(s.last) > readUpdateInterval {
					delete(h.readSlots, key)
				}
			}
		}
		slot = &readSlot{}
		h.readSlots[k] = slot
	}
	if slot.timer == nil && now.Sub(slot.last) >= readUpdateInterval {
		slot.last = now
		h.readMu.Unlock()
		send()
		return
	}
	slot.pending = send
	if slot.timer == nil {
		h.background.Add(1)
		slot.timer = time.AfterFunc(readUpdateInterval-now.Sub(slot.last), func() {
			defer h.background.Done()
			h.flushRead(k)
		})
	}
	h.readMu.Unlock()
}

// flushRead sends the event that was held back for the key.
func (h *Hub) flushRead(k readKey) {
	h.readMu.Lock()
	slot := h.readSlots[k]
	if slot == nil || h.readClosed {
		h.readMu.Unlock()
		return
	}
	slot.timer = nil
	send := slot.pending
	slot.pending = nil
	slot.last = time.Now()
	h.readMu.Unlock()
	if send != nil {
		send()
	}
}

// stopReadUpdates cancels the held-back updates; the hub is closing and the store is about to go.
func (h *Hub) stopReadUpdates() {
	h.readMu.Lock()
	h.readClosed = true
	for _, s := range h.readSlots {
		if s.timer != nil && s.timer.Stop() {
			h.background.Done()
		}
		s.timer, s.pending = nil, nil
	}
	h.readMu.Unlock()
}

// sendReadUpdate delivers the update to this node's sockets and announces it to the other nodes.
func (h *Hub) sendReadUpdate(userID, channelID string, at time.Time) {
	if u, err := h.store.GetUser(userID); err != nil || u.ReadReceiptsOff {
		return
	}
	payload, _ := json.Marshal(map[string]any{"channel_id": channelID, "user_id": userID, "last_read_at": at.UTC()})
	msg := &models.WSMessage{Type: "read_update", Payload: payload}
	h.fanoutReadUpdate(channelID, userID, msg)
	h.publish(hubOp{Op: opReadUpdate, Channel: channelID, Sender: userID, Msg: msg})
}

// fanoutReadUpdate delivers a read_update to this node's sockets of the chat's other active members, leaving out the
// reader, everyone who blocked the reader or whom the reader blocked, and everyone who turned read receipts off. Chats without "Seen" receipts
// get nothing. The store is never read under the hub lock; delivery looks the sockets up again while holding it.
func (h *Hub) fanoutReadUpdate(channelID, readerID string, msg *models.WSMessage) {
	members, ok := h.store.SeenAudience(channelID)
	if !ok {
		return
	}
	var online []string
	h.mu.RLock()
	for _, m := range members {
		if m.UserID != readerID && m.Status == models.StatusActive && len(h.clients[m.UserID]) > 0 {
			online = append(online, m.UserID)
		}
	}
	h.mu.RUnlock()

	recipients := online[:0]
	for _, uid := range online {
		if h.store.IsBlocked(uid, readerID) || h.store.IsBlocked(readerID, uid) {
			continue
		}
		if u, err := h.store.GetUser(uid); err != nil || u.ReadReceiptsOff {
			continue
		}
		recipients = append(recipients, uid)
	}
	h.deliverTyping(recipients, &envelope{channelID: channelID, senderID: readerID, msg: msg})
}
