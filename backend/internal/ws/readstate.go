package ws

import (
	"encoding/json"
	"slices"

	"cove/backend/internal/logger"
	"cove/backend/internal/models"
)

// "Read on another device". When a read receipt moves a member past something unread, their own other sockets, on
// every node, get a `read_state` {channel_id, last_read_at, unread_count, unread_mentions}. Nobody else ever does, so
// it is sent whatever the "Send read receipts" setting says. Phones woken by push get a `read` wake-up as well.

// pushReader is the part of the push dispatcher that hears about reads; *push.Dispatcher implements it.
type pushReader interface {
	ChatRead(userID, channelID, readerSessionID string)
}

// hasOtherSession reports whether anyone needs to hear of the reader's receipt: another socket of theirs on any node,
// or a phone of theirs that push may have woken.
func (h *Hub) hasOtherSession(reader *Client) bool {
	h.mu.RLock()
	here := len(h.clients[reader.UserID])
	h.mu.RUnlock()
	if here > 1 || h.onlineElsewhere(reader.UserID) {
		return true
	}
	if _, ok := h.push.(pushReader); !ok {
		return false
	}
	subs, err := h.store.ListPushSubscriptions(reader.UserID)
	return err == nil && slices.ContainsFunc(subs, func(s *models.PushSubscription) bool {
		return s.Provider == models.PushProviderUnifiedPush && s.SessionID != reader.SessionID
	})
}

// hasUnread reports whether a receipt would move the member. It looks at the newest message only, so it costs the same
// however much is unread.
func (h *Hub) hasUnread(userID, channelID string) bool {
	uc, err := h.store.GetUserChannel(userID, channelID)
	if err != nil {
		return false
	}
	if uc.UnreadMentions > 0 {
		return true
	}
	newest, err := h.store.ListMessages(channelID, "", 1)
	return err == nil && len(newest) > 0 && newest[0].SentAt.After(uc.LastReadAt)
}

// shareOwnRead tells the reader's other sockets and push devices what they have read now, coalesced like shareRead.
func (h *Hub) shareOwnRead(reader *Client, channelID string) {
	h.coalesceRead(readKey{typingKey{reader.UserID, channelID}, true}, func() { h.sendOwnRead(reader, channelID) })
}

// sendOwnRead reads the state when it sends it, so a held-back event is never stale.
func (h *Hub) sendOwnRead(reader *Client, channelID string) {
	uc, err := h.store.GetUserChannel(reader.UserID, channelID)
	if err != nil {
		return
	}
	unread, err := h.store.CountUnreadSince(reader.UserID, channelID, uc.LastReadAt)
	if err != nil {
		logger.Warnf("ws: unread count of %s after a read: %v", channelID, err)
		return
	}
	payload, _ := json.Marshal(map[string]any{
		"channel_id": channelID, "last_read_at": uc.LastReadAt, "unread_count": unread, "unread_mentions": uc.UnreadMentions,
	})
	msg := &models.WSMessage{Type: "read_state", Payload: payload}
	h.mu.RLock()
	for _, c := range h.clients[reader.UserID] {
		if c != reader {
			c.deliver(&envelope{msg: msg})
		}
	}
	h.mu.RUnlock()
	h.publish(hubOp{Op: opReadState, Channel: channelID, Users: []string{reader.UserID}, ID: reader.SessionID, Msg: msg})
	h.pushRead(reader.UserID, channelID, reader.SessionID)
}

// pushRead lets this node's dispatcher clear the notification it woke a phone for. Each node knows its own wake-ups.
func (h *Hub) pushRead(userID, channelID, readerSessionID string) {
	if p, ok := h.push.(pushReader); ok {
		p.ChatRead(userID, channelID, readerSessionID)
	}
}
