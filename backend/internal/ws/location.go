package ws

import (
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"cove/backend/internal/apistd"
	"cove/backend/internal/crypto"
	"cove/backend/internal/db"
	"cove/backend/internal/logger"
	"cove/backend/internal/models"
	"cove/backend/internal/store"
)

// locationErrUnsupportedFD is the refusal for a location message in a channel shared with another server.
const locationErrUnsupportedFD = "federation_unsupported_type"

// validateLocationMessage checks a `location` message: the body is opened with the channel key (server-trusted model,
// like stickers) and must be a valid location (see store.ParseLocationBody); a live one needs an end time between one
// minute and eight hours away. It returns the parsed body so the caller can start the live record. scheduled is true
// when the message was queued for later: a live location cannot be scheduled (its end time would be stale).
func (h *Hub) validateLocationMessage(transportID, compression string, nonce, ciphertext []byte, scheduled bool) (*store.LocationBody, *messageRejection) {
	bad := func(msg string) (*store.LocationBody, *messageRejection) {
		return nil, &messageRejection{Code: apistd.CodeLocationInvalid, Err: msg}
	}
	if compression != "none" {
		return bad("location messages cannot be compressed")
	}
	transport, err := h.store.GetChannel(transportID)
	if err != nil {
		return bad("channel not found")
	}
	key, err := h.store.DecryptChannelKey(transport, h.kek)
	if err != nil {
		return bad("could not read location")
	}
	plain, err := crypto.OpenGCM(key, nonce, ciphertext)
	if err != nil {
		return bad("location could not be decrypted")
	}
	body, err := store.ParseLocationBody(plain, time.Now().UTC())
	if err != nil {
		return bad("location needs a valid latitude and longitude, and a live location an end time between 1 minute and 8 hours away")
	}
	if scheduled && body.Live != nil {
		return bad("a live location cannot be scheduled")
	}
	return body, nil
}

// locationLivePayload is what a `location_live` event carries.
func locationLivePayload(channelID, messageID string, st *models.LiveState, ended bool) map[string]any {
	p := map[string]any{
		"channel_id": channelID,
		"message_id": messageID,
		"lat":        st.Lat,
		"lng":        st.Lng,
		"updated_at": st.UpdatedAt,
	}
	if st.Acc > 0 {
		p["acc"] = st.Acc
	}
	if ended {
		p["ended"] = true
	}
	return p
}

// handleLocationUpdate applies a `location_update` event: the sender of a live location reports a new position. Only
// the sender's update counts, only while the share runs, and at most one update every 5 seconds per message is
// accepted; the rest are dropped without a reply. The position is announced to every member as `location_live` (on
// every node of a cluster); nothing is pushed.
func (c *Client) handleLocationUpdate(raw *models.WSMessage) error {
	var body struct {
		ChannelID string   `json:"channel_id"`
		MessageID string   `json:"message_id"`
		Lat       *float64 `json:"lat"`
		Lng       *float64 `json:"lng"`
		Acc       float64  `json:"acc"`
	}
	if err := json.Unmarshal(raw.Payload, &body); err != nil {
		return fmt.Errorf("invalid location_update payload: %w", err)
	}
	if body.ChannelID == "" || body.MessageID == "" || body.Lat == nil || body.Lng == nil || !store.ValidLatLng(*body.Lat, *body.Lng) {
		return fmt.Errorf("invalid location_update")
	}
	if body.Acc < 0 || body.Acc > store.MaxLocationAccuracyM || body.Acc != body.Acc {
		body.Acc = 0
	}
	if !c.isActiveMember(body.ChannelID) {
		return fmt.Errorf("not an active member of channel: %s", body.ChannelID)
	}
	res, err := c.hub.store.UpdateLiveLocation(body.ChannelID, body.MessageID, c.UserID, *body.Lat, *body.Lng, body.Acc)
	switch {
	case errors.Is(err, db.ErrNotFound), errors.Is(err, store.ErrNotLive), errors.Is(err, store.ErrLiveForbidden), errors.Is(err, store.ErrLiveEnded):
		return fmt.Errorf("location update refused for %s in %s: %v", c.UserID, body.ChannelID, err)
	case err != nil:
		return fmt.Errorf("update live location: %w", err)
	}
	if !res.Accepted {
		return nil
	}
	c.hub.PublishChannelEvent(body.ChannelID, "location_live", locationLivePayload(body.ChannelID, body.MessageID, res.State, false))
	return nil
}

// handleLocationStop applies a `location_stop` event: the sender ends a live location. Members get `location_live`
// with ended: true.
func (c *Client) handleLocationStop(raw *models.WSMessage) error {
	var body struct {
		ChannelID string `json:"channel_id"`
		MessageID string `json:"message_id"`
	}
	if err := json.Unmarshal(raw.Payload, &body); err != nil {
		return fmt.Errorf("invalid location_stop payload: %w", err)
	}
	if body.ChannelID == "" || body.MessageID == "" {
		return fmt.Errorf("missing channel_id or message_id")
	}
	if !c.isActiveMember(body.ChannelID) {
		return fmt.Errorf("not an active member of channel: %s", body.ChannelID)
	}
	res, err := c.hub.store.StopLiveLocation(body.ChannelID, body.MessageID, c.UserID)
	switch {
	case errors.Is(err, db.ErrNotFound), errors.Is(err, store.ErrNotLive), errors.Is(err, store.ErrLiveForbidden):
		return fmt.Errorf("location stop refused for %s in %s: %v", c.UserID, body.ChannelID, err)
	case err != nil:
		return fmt.Errorf("stop live location: %w", err)
	}
	if !res.Changed {
		return nil
	}
	c.hub.PublishChannelEvent(body.ChannelID, "location_live", locationLivePayload(body.ChannelID, body.MessageID, res.State, true))
	return nil
}

// SweepLiveLocations ends the live locations whose time ran out and tells their chats. Run it regularly on one node (the
// cluster leader); a share that is not swept yet still reads as ended in every listing.
func (h *Hub) SweepLiveLocations() {
	for {
		ended, err := h.store.SweepLiveLocations(200)
		if err != nil {
			logger.Warnf("location: sweep: %v", err)
			return
		}
		for _, e := range ended {
			h.PublishChannelEvent(e.ChannelID, "location_live", locationLivePayload(e.ChannelID, e.MessageID, e.State, true))
		}
		if len(ended) < 200 {
			return
		}
	}
}
