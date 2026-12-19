package ws

import (
	"cove/backend/internal/db"
	"cove/backend/internal/logger"
	"cove/backend/internal/models"
)

// SOS. The server alone writes `sos` messages (internal/api/safety.go): a client that sends one is refused. The moving
// state (position, status, who is on the way) is a side record (internal/db/safety.go); every change reaches the chats
// the SOS was posted in as `sos_update { channel_id, message_id, sos_state }`.

// sosErrNotSendable is the refusal for an `sos` message a client sent itself.
const sosErrNotSendable = "sos_invalid"

// SweepSOS ends the SOS whose time ran out and tells the chats they were posted in. Run it regularly on one node (the
// cluster leader); an SOS that is not swept yet still reads as ended in every listing.
func (h *Hub) SweepSOS() {
	for {
		ended, err := h.store.SweepSOS(100)
		if err != nil {
			logger.Warnf("sos: sweep: %v", err)
			return
		}
		for _, v := range ended {
			h.PublishSOS(v)
		}
		if len(ended) < 100 {
			return
		}
	}
}

// PublishSOS tells every chat an SOS was posted in about its state, as `sos_update`. An SOS posted nowhere (nobody to
// tell) goes to its owner's own connections instead, so their other devices still follow it.
func (h *Hub) PublishSOS(v db.SOSView) {
	if len(v.Posts) == 0 {
		h.PublishUserEvent(v.State.UserID, "sos_update", models.SOSUpdate{SOSState: v.State})
		return
	}
	for _, p := range v.Posts {
		h.PublishChannelEvent(p.Channel, "sos_update", models.SOSUpdate{ChannelID: p.Channel, MessageID: p.Message, SOSState: v.State})
	}
}
