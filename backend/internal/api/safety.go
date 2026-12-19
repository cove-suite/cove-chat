package api

import (
	"encoding/json"
	"errors"
	"net/http"
	"slices"
	"strings"
	"time"

	"cove/backend/internal/apistd"
	"cove/backend/internal/auth"
	"cove/backend/internal/bots"
	"cove/backend/internal/db"
	"cove/backend/internal/logger"
	"cove/backend/internal/models"
	"cove/backend/internal/store"
)

// SOS and emergency contacts (docs/api-standard.md, "SOS and emergency contacts"). SOS asks the people a person chose
// for help: it never calls emergency services. Positions and notes are never logged.

// SafetyContactItem is one emergency contact link. In /api/safety/contacts user_id is the person who was asked; in
// /api/safety/requests it is the person who asked.
type SafetyContactItem struct {
	UserID    string    `json:"user_id"`
	Username  string    `json:"username"`
	Domain    string    `json:"domain"`
	AvatarID  string    `json:"avatar_id,omitempty"`
	Status    string    `json:"status" enums:"waiting,accepted" example:"waiting"`
	CreatedAt time.Time `json:"created_at"`
}

// SafetyContactsResponse lists emergency contact links.
type SafetyContactsResponse struct {
	Items []SafetyContactItem `json:"items"`
}

// SafetySettingsRequest replaces the caller's safety settings.
type SafetySettingsRequest struct {
	// EmergencyNumber is the local emergency number (free text, at most 16 characters), shown on the SOS screen.
	EmergencyNumber string `json:"emergency_number" example:"112"`
	// SharePhone sends the saved phone number (Settings > Account > Contact details) to emergency contacts with an SOS.
	SharePhone bool `json:"share_phone"`
}

// SafetySettingsResponse is the caller's safety settings.
type SafetySettingsResponse struct {
	EmergencyNumber string `json:"emergency_number" example:"112"`
	SharePhone      bool   `json:"share_phone"`
}

// SOSStartRequest starts an SOS.
type SOSStartRequest struct {
	// Note is a short message for the people who get the SOS (at most 200 characters).
	Note string `json:"note,omitempty" example:"Lost near the north gate"`
}

// SOSPositionRequest is a new position of the SOS.
type SOSPositionRequest struct {
	Lat float64 `json:"lat" example:"41.0082"`
	Lng float64 `json:"lng" example:"28.9784"`
	// Acc is the accuracy radius in metres (0 when unknown).
	Acc float64 `json:"acc,omitempty" example:"12.5"`
}

// SOSMessageRef is a message an SOS was posted as.
type SOSMessageRef struct {
	ChannelID string `json:"channel_id"`
	MessageID string `json:"message_id"`
}

// SOSResponse is the answer of the SOS endpoints.
type SOSResponse struct {
	// SOSState is the SOS now (null from GET /api/safety/sos/active when none runs).
	SOSState *models.SOSState `json:"sos_state"`
	// Messages are the messages the SOS was posted as (start only): one in the direct chat with each accepted
	// emergency contact, and one in the help channel when the admin set one. Empty when there was nobody to tell.
	Messages []SOSMessageRef `json:"messages,omitempty"`
	// Accepted is set on a position update: false when it came within 5 seconds of the last one and was dropped.
	Accepted *bool `json:"accepted,omitempty"`
}

// safetyGate answers 404 sos_disabled when the admin switched SOS off and returns whether the request goes on.
func (h *Handler) safetyGate(w http.ResponseWriter) bool {
	if h.safety().SOSEnabled {
		return true
	}
	writeErrorCode(w, http.StatusNotFound, apistd.CodeSOSDisabled, "apiErrors.sos_disabled")
	return false
}

func (h *Handler) contactItem(userID string, status string, at time.Time) SafetyContactItem {
	it := SafetyContactItem{UserID: userID, Status: status, CreatedAt: at.UTC()}
	if u, err := h.Store.GetUser(userID); err == nil {
		it.Username, it.Domain, it.AvatarID = u.Username, u.ShownDomain(), u.AvatarID
	}
	return it
}

// contactEvent tells both people a link changed: `safety_contact { owner_id, contact_id, status }` with status waiting,
// accepted, declined, removed (the owner took the contact off or a block or deletion ended it) or stopped (the contact
// stopped being one).
func (h *Handler) contactEvent(owner, contact, status string) {
	if h.Hub == nil {
		return
	}
	p := map[string]string{"owner_id": owner, "contact_id": contact, "status": status}
	h.Hub.PublishUserEvent(owner, "safety_contact", p)
	h.Hub.PublishUserEvent(contact, "safety_contact", p)
}

// requestLineEvent updates the request line in the DM (its card turns accepted or closed).
func (h *Handler) requestLineEvent(e store.ECEntry) {
	if h.Hub == nil || e.Channel == "" || e.Message == "" {
		return
	}
	st, err := h.Store.SOSStateOf(e.Channel, e.Message)
	if err != nil {
		return
	}
	h.Hub.PublishChannelEvent(e.Channel, "sos_update", models.SOSUpdate{ChannelID: e.Channel, MessageID: e.Message, SOSState: st})
}

// ensureDM returns the direct chat of a and b, creating it when there is none.
func (h *Handler) ensureDM(a, b string) (*models.Channel, error) {
	if ch, err := h.Store.FindDM(a, b); err == nil {
		return ch, nil
	} else if !errors.Is(err, db.ErrNotFound) {
		return nil, err
	}
	ch, err := h.Store.CreateChannel("", a, true, []string{a, b}, h.KEK)
	if err != nil {
		return nil, err
	}
	for _, uid := range []string{a, b} {
		if err := h.Store.AddMemberToChannel(ch.ID, uid, models.RoleMember); err != nil {
			logger.Warnf("api: safety DM %s: could not set member role of %s: %v", ch.ID, uid, err)
		}
	}
	if h.Hub != nil {
		h.Hub.BroadcastChannelCreated(ch)
	}
	return ch, nil
}

// saveSOSMessage seals an sos body with the channel key and stores it as a message of senderID. The caller announces
// it with publishSOSMessage once its state exists.
func (h *Handler) saveSOSMessage(chID, senderID string, body store.SOSBody) (*models.Message, error) {
	plain, err := json.Marshal(body)
	if err != nil {
		return nil, err
	}
	nonce, ct, err := bots.Seal(h.Store, h.KEK, chID, plain)
	if err != nil {
		return nil, err
	}
	msg := &models.Message{
		ID: store.NewMessageID(), ChannelID: chID, SenderID: senderID, Type: models.MessageTypeSOS,
		Ciphertext: ct, Nonce: nonce, Compression: "none", SentAt: time.Now().UTC(),
	}
	if err := h.Store.SaveMessage(msg); err != nil {
		return nil, err
	}
	return msg, nil
}

// publishSOSMessage attaches the state of a stored sos message and sends it to the chat (and a push to those offline).
// Bots are not told.
func (h *Handler) publishSOSMessage(msg *models.Message) {
	if st, err := h.Store.SOSStateOf(msg.ChannelID, msg.ID); err == nil {
		msg.SOSState = st
	}
	if h.Hub != nil {
		h.Hub.PublishMessage("message", msg)
	}
}

// publishSOS announces the state of an SOS to every chat it was posted in (or to its owner's devices when it was
// posted nowhere).
func (h *Handler) publishSOS(v store.SOSView) {
	if h.Hub == nil {
		return
	}
	if len(v.Posts) == 0 {
		h.Hub.PublishUserEvent(v.State.UserID, "sos_update", models.SOSUpdate{SOSState: v.State})
		return
	}
	for _, p := range v.Posts {
		h.Hub.PublishChannelEvent(p.Channel, "sos_update", models.SOSUpdate{ChannelID: p.Channel, MessageID: p.Message, SOSState: v.State})
	}
}

// ---- Settings ---------------------------------------------------------------- //

// GetSafetySettings godoc
//
//	@Summary     Get my safety settings
//	@Description The local emergency number (free text, at most 16 characters; shown on the SOS screen and used by the
//	@Description Android call button) and whether the saved phone number goes to emergency contacts with an SOS. Private to
//	@Description the caller. 404 `sos_disabled` while the admin has SOS switched off (`[safety] sos_enabled`).
//	@Description **Access:** Authenticated (self only).
//	@Tags        safety
//	@Produce     json
//	@Security    BearerAuth
//	@Success     200 {object} SafetySettingsResponse
//	@Failure     401 {object} ErrorResponse
//	@Failure     404 {object} ErrorResponse
//	@Failure     429 {object} ErrorResponse
//	@Failure     500 {object} ErrorResponse
//	@Router      /api/safety/settings [get]
func (h *Handler) GetSafetySettings(w http.ResponseWriter, r *http.Request) {
	if !h.safetyGate(w) {
		return
	}
	session := auth.SessionFromContext(r.Context())
	v, err := h.Store.GetSafetySettings(session.UserID)
	if err != nil {
		writeInternal(w, "safety settings "+session.UserID, err, "apiErrors.user_load_failed")
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, SafetySettingsResponse{EmergencyNumber: v.EmergencyNumber, SharePhone: v.SharePhone})
}

// PutSafetySettings godoc
//
//	@Summary     Save my safety settings
//	@Description Replaces both settings. A number over 16 characters (or with control characters) is 400 `sos_invalid`.
//	@Description Sharing the phone sends the number saved in `/api/me/contact-details` to emergency contacts only, inside
//	@Description the SOS message in their direct chat with the caller; nothing is sent when no phone is saved.
//	@Description **Access:** Authenticated (self only).
//	@Tags        safety
//	@Accept      json
//	@Produce     json
//	@Security    BearerAuth
//	@Param       body body SafetySettingsRequest true "Settings"
//	@Success     200 {object} SafetySettingsResponse
//	@Failure     400 {object} ErrorResponse
//	@Failure     401 {object} ErrorResponse
//	@Failure     404 {object} ErrorResponse
//	@Failure     413 {object} ErrorResponse
//	@Failure     429 {object} ErrorResponse
//	@Failure     500 {object} ErrorResponse
//	@Router      /api/safety/settings [put]
func (h *Handler) PutSafetySettings(w http.ResponseWriter, r *http.Request) {
	if !h.safetyGate(w) {
		return
	}
	session := auth.SessionFromContext(r.Context())
	var req SafetySettingsRequest
	if !decodeJSONLimit(w, r, &req, 1<<12, "apiErrors.invalid_json") {
		return
	}
	v, err := h.Store.SetSafetySettings(session.UserID, store.SafetySettings{EmergencyNumber: req.EmergencyNumber, SharePhone: req.SharePhone})
	switch {
	case errors.Is(err, store.ErrSOSInvalid):
		writeErrorCode(w, http.StatusBadRequest, apistd.CodeSOSInvalid, "apiErrors.sos_invalid")
		return
	case err != nil:
		writeInternal(w, "save safety settings "+session.UserID, err, "apiErrors.user_load_failed")
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, SafetySettingsResponse{EmergencyNumber: v.EmergencyNumber, SharePhone: v.SharePhone})
}

// ---- Emergency contacts ------------------------------------------------------ //

// ListSafetyContacts godoc
//
//	@Summary     List my emergency contacts
//	@Description The people the caller asked to be their emergency contacts, oldest first, each `waiting` (not accepted
//	@Description yet; they never get an SOS) or `accepted`. At most 5.
//	@Description **Access:** Authenticated.
//	@Tags        safety
//	@Produce     json
//	@Security    BearerAuth
//	@Success     200 {object} SafetyContactsResponse
//	@Failure     401 {object} ErrorResponse
//	@Failure     404 {object} ErrorResponse
//	@Failure     429 {object} ErrorResponse
//	@Failure     500 {object} ErrorResponse
//	@Router      /api/safety/contacts [get]
func (h *Handler) ListSafetyContacts(w http.ResponseWriter, r *http.Request) {
	if !h.safetyGate(w) {
		return
	}
	session := auth.SessionFromContext(r.Context())
	entries, err := h.Store.ListEmergencyContacts(session.UserID)
	if err != nil {
		writeInternal(w, "list emergency contacts "+session.UserID, err, "apiErrors.user_load_failed")
		return
	}
	out := SafetyContactsResponse{Items: make([]SafetyContactItem, 0, len(entries))}
	for _, e := range entries {
		out.Items = append(out.Items, h.contactItem(e.Contact, e.Status, e.At))
	}
	writeJSON(w, http.StatusOK, out)
}

// AskSafetyContact godoc
//
//	@Summary     Ask someone to be my emergency contact
//	@Description Records a request (status `waiting`), tells the person with the `safety_contact` event and posts a request
//	@Description line in your direct chat with them (an `sos` message of kind `contact_request`) when direct messages between
//	@Description you are allowed. Asking someone who is already asked or accepted changes nothing (200). At most 5 people:
//	@Description the 6th is 409 `sos_contact_limit`. Only people of this server: yourself, bots, the system account, deleted
//	@Description and remote accounts are 400 `validation_failed`; someone who blocked you (or whom you blocked) is 403 `forbidden`.
//	@Description **Access:** Authenticated.
//	@Tags        safety
//	@Produce     json
//	@Security    BearerAuth
//	@Param       user_id path string true "User ID"
//	@Success     200 {object} SafetyContactItem
//	@Success     201 {object} SafetyContactItem
//	@Failure     400 {object} ErrorResponse
//	@Failure     401 {object} ErrorResponse
//	@Failure     403 {object} ErrorResponse
//	@Failure     404 {object} ErrorResponse
//	@Failure     409 {object} ErrorResponse
//	@Failure     429 {object} ErrorResponse
//	@Failure     500 {object} ErrorResponse
//	@Router      /api/safety/contacts/{user_id} [put]
func (h *Handler) AskSafetyContact(w http.ResponseWriter, r *http.Request) {
	if !h.safetyGate(w) {
		return
	}
	session := auth.SessionFromContext(r.Context())
	contactID := r.PathValue("user_id")
	e, created, err := h.Store.AskEmergencyContact(session.UserID, contactID)
	switch {
	case errors.Is(err, store.ErrECInvalid):
		writeErrorCode(w, http.StatusBadRequest, apistd.CodeValidationFailed, "apiErrors.sos_contact_invalid")
		return
	case errors.Is(err, store.ErrECBlocked):
		writeErrorCode(w, http.StatusForbidden, apistd.CodeForbidden, "apiErrors.dm_not_allowed")
		return
	case errors.Is(err, store.ErrECLimit):
		writeErrorCode(w, http.StatusConflict, apistd.CodeSOSContactLimit, "apiErrors.sos_contact_limit")
		return
	case err != nil:
		writeInternal(w, "ask emergency contact "+session.UserID, err, "apiErrors.user_load_failed")
		return
	}
	if created {
		h.postContactRequest(session.UserID, contactID)
		h.contactEvent(session.UserID, contactID, models.ECWaiting)
	}
	status := http.StatusOK
	if created {
		status = http.StatusCreated
	}
	writeJSON(w, status, h.contactItem(contactID, e.Status, e.At))
}

// postContactRequest puts the request line in the DM of the two, when direct messages between them are allowed. A
// failure here only costs the line: the request itself stands and reaches the person as an event and in their list.
func (h *Handler) postContactRequest(owner, contact string) {
	if ok, _ := h.Store.CanSendDM(owner, contact); !ok {
		return
	}
	ch, err := h.ensureDM(owner, contact)
	if err != nil {
		logger.Warnf("api: emergency contact request: DM: %v", err)
		return
	}
	msg, err := h.saveSOSMessage(ch.ID, owner, store.SOSBody{V: 1, Kind: models.SOSKindContactRequest, StartedAt: time.Now().UTC()})
	if err != nil {
		logger.Warnf("api: emergency contact request: message: %v", err)
		return
	}
	if err := h.Store.SetECRequestMessage(owner, contact, ch.ID, msg.ID); err != nil {
		logger.Warnf("api: emergency contact request: remember message: %v", err)
	}
	h.publishSOSMessage(msg)
}

// RemoveSafetyContact godoc
//
//	@Summary     Remove an emergency contact
//	@Description Takes the person off the caller's list (waiting or accepted) and tells both sides with `safety_contact`
//	@Description (status `removed`). Idempotent: 204 also when the person was not on the list.
//	@Description **Access:** Authenticated.
//	@Tags        safety
//	@Security    BearerAuth
//	@Param       user_id path string true "User ID"
//	@Success     204 "No Content"
//	@Failure     401 {object} ErrorResponse
//	@Failure     404 {object} ErrorResponse
//	@Failure     429 {object} ErrorResponse
//	@Failure     500 {object} ErrorResponse
//	@Router      /api/safety/contacts/{user_id} [delete]
func (h *Handler) RemoveSafetyContact(w http.ResponseWriter, r *http.Request) {
	if !h.safetyGate(w) {
		return
	}
	session := auth.SessionFromContext(r.Context())
	contactID := r.PathValue("user_id")
	prev, found, err := h.Store.DeleteEmergencyContact(session.UserID, contactID)
	if err != nil {
		writeInternal(w, "remove emergency contact "+session.UserID, err, "apiErrors.user_load_failed")
		return
	}
	if found {
		h.requestLineEvent(prev)
		h.contactEvent(session.UserID, contactID, "removed")
	}
	w.WriteHeader(http.StatusNoContent)
}

// ListSafetyRequests godoc
//
//	@Summary     List who asked me to be their emergency contact
//	@Description Newest first, at most 200. `user_id` is the person who asked; status `waiting` needs an answer, `accepted`
//	@Description means the caller is that person's emergency contact now.
//	@Description **Access:** Authenticated.
//	@Tags        safety
//	@Produce     json
//	@Security    BearerAuth
//	@Success     200 {object} SafetyContactsResponse
//	@Failure     401 {object} ErrorResponse
//	@Failure     404 {object} ErrorResponse
//	@Failure     429 {object} ErrorResponse
//	@Failure     500 {object} ErrorResponse
//	@Router      /api/safety/requests [get]
func (h *Handler) ListSafetyRequests(w http.ResponseWriter, r *http.Request) {
	if !h.safetyGate(w) {
		return
	}
	session := auth.SessionFromContext(r.Context())
	entries, err := h.Store.ListEmergencyRequests(session.UserID)
	if err != nil {
		writeInternal(w, "list emergency requests "+session.UserID, err, "apiErrors.user_load_failed")
		return
	}
	out := SafetyContactsResponse{Items: make([]SafetyContactItem, 0, len(entries))}
	for _, e := range entries {
		out.Items = append(out.Items, h.contactItem(e.Owner, e.Status, e.At))
	}
	writeJSON(w, http.StatusOK, out)
}

// AcceptSafetyRequest godoc
//
//	@Summary     Accept an emergency contact request
//	@Description From now on the caller gets this person's SOS alerts, and they ring through a muted chat. Accepting twice
//	@Description is fine (200). 404 when there is no such request. Both sides get `safety_contact` (status `accepted`) and the
//	@Description request line in the DM turns accepted.
//	@Description **Access:** Authenticated.
//	@Tags        safety
//	@Produce     json
//	@Security    BearerAuth
//	@Param       user_id path string true "User ID of the person who asked"
//	@Success     200 {object} SafetyContactItem
//	@Failure     401 {object} ErrorResponse
//	@Failure     404 {object} ErrorResponse
//	@Failure     429 {object} ErrorResponse
//	@Failure     500 {object} ErrorResponse
//	@Router      /api/safety/requests/{user_id}/accept [post]
func (h *Handler) AcceptSafetyRequest(w http.ResponseWriter, r *http.Request) {
	if !h.safetyGate(w) {
		return
	}
	session := auth.SessionFromContext(r.Context())
	ownerID := r.PathValue("user_id")
	e, changed, err := h.Store.AcceptEmergencyContact(ownerID, session.UserID)
	switch {
	case errors.Is(err, db.ErrNotFound):
		writeError(w, http.StatusNotFound, "apiErrors.not_found")
		return
	case err != nil:
		writeInternal(w, "accept emergency contact "+session.UserID, err, "apiErrors.user_load_failed")
		return
	}
	if changed {
		h.requestLineEvent(e)
		h.contactEvent(ownerID, session.UserID, models.ECAccepted)
	}
	writeJSON(w, http.StatusOK, h.contactItem(ownerID, e.Status, e.At))
}

// DeclineSafetyRequest godoc
//
//	@Summary     Decline an emergency contact request
//	@Description Deletes the request; the person is told with `safety_contact` (status `declined`) and the request line
//	@Description closes. Idempotent: 204 also when there was none.
//	@Description **Access:** Authenticated.
//	@Tags        safety
//	@Security    BearerAuth
//	@Param       user_id path string true "User ID of the person who asked"
//	@Success     204 "No Content"
//	@Failure     401 {object} ErrorResponse
//	@Failure     404 {object} ErrorResponse
//	@Failure     429 {object} ErrorResponse
//	@Failure     500 {object} ErrorResponse
//	@Router      /api/safety/requests/{user_id}/decline [post]
func (h *Handler) DeclineSafetyRequest(w http.ResponseWriter, r *http.Request) {
	h.dropRequest(w, r, "declined")
}

// StopSafetyRequest godoc
//
//	@Summary     Stop being someone's emergency contact
//	@Description Works on a waiting request and on an accepted one; the person is told with `safety_contact` (status
//	@Description `stopped`). Idempotent: 204 also when there was none.
//	@Description **Access:** Authenticated.
//	@Tags        safety
//	@Security    BearerAuth
//	@Param       user_id path string true "User ID of the person who asked"
//	@Success     204 "No Content"
//	@Failure     401 {object} ErrorResponse
//	@Failure     404 {object} ErrorResponse
//	@Failure     429 {object} ErrorResponse
//	@Failure     500 {object} ErrorResponse
//	@Router      /api/safety/requests/{user_id} [delete]
func (h *Handler) StopSafetyRequest(w http.ResponseWriter, r *http.Request) {
	h.dropRequest(w, r, "stopped")
}

func (h *Handler) dropRequest(w http.ResponseWriter, r *http.Request, status string) {
	if !h.safetyGate(w) {
		return
	}
	session := auth.SessionFromContext(r.Context())
	ownerID := r.PathValue("user_id")
	prev, found, err := h.Store.DeleteEmergencyContact(ownerID, session.UserID)
	if err != nil {
		writeInternal(w, "drop emergency request "+session.UserID, err, "apiErrors.user_load_failed")
		return
	}
	if found {
		h.requestLineEvent(prev)
		h.contactEvent(ownerID, session.UserID, status)
	}
	w.WriteHeader(http.StatusNoContent)
}

// dropSafetyLinks tells both sides of removed links (a block, a deleted account).
func (h *Handler) dropSafetyLinks(removed []store.ECEntry) {
	for _, e := range removed {
		h.requestLineEvent(e)
		h.contactEvent(e.Owner, e.Contact, "removed")
	}
}

// dropSafetyBetween removes every emergency contact link between two people (a block) and tells them.
func (h *Handler) dropSafetyBetween(a, b string) {
	removed, err := h.Store.DropEmergencyLinksBetween(a, b)
	if err != nil {
		logger.Warnf("api: drop emergency contacts between %s and %s: %v", a, b, err)
	}
	h.dropSafetyLinks(removed)
}

// dropSafetyOfUser ends the SOS of an account being deleted and removes every link it is part of.
func (h *Handler) dropSafetyOfUser(userID string) {
	if v, err := h.Store.ActiveSOS(userID); err == nil {
		if ended, err := h.Store.EndSOS(v.State.ID, userID, models.SOSCancelled); err == nil && ended.Changed {
			h.publishSOS(ended)
		}
	}
	removed, err := h.Store.DropEmergencyLinksOfUser(userID)
	if err != nil {
		logger.Warnf("api: drop emergency contacts of %s: %v", userID, err)
	}
	h.dropSafetyLinks(removed)
}

// ---- SOS --------------------------------------------------------------------- //

// StartSOS godoc
//
//	@Summary     Send an SOS
//	@Description Asks the caller's accepted emergency contacts (and the help channel, when the admin set `[safety]
//	@Description help_channel_id`) for help. It never calls emergency services. The server posts an `sos` message in the
//	@Description caller's direct chat with each accepted contact (never with people still `waiting`) and in the help channel,
//	@Description keeps the SOS as a side record (status `active`, last position, who is on the way, ends after 1 hour) and
//	@Description announces every change as `sos_update`. The message body is `{v:1, note?, started_at, phone?}` (`phone` only in
//	@Description a contact's direct chat when the caller shares their saved phone). The first message of an SOS carries
//	@Description `urgent: true` in the push sent to accepted contacts, which goes through a muted chat; help channel members get
//	@Description a normal push. One SOS per person: while one runs, a second start returns it (200) instead of creating
//	@Description another (201). A note over 200 characters is 400 `sos_invalid`. 404 `sos_disabled` when the admin switched SOS
//	@Description off. Notes and positions are never logged.
//	@Description **Access:** Authenticated.
//	@Tags        safety
//	@Accept      json
//	@Produce     json
//	@Security    BearerAuth
//	@Param       body body SOSStartRequest false "Optional note"
//	@Success     200 {object} SOSResponse
//	@Success     201 {object} SOSResponse
//	@Failure     400 {object} ErrorResponse
//	@Failure     401 {object} ErrorResponse
//	@Failure     404 {object} ErrorResponse
//	@Failure     413 {object} ErrorResponse
//	@Failure     429 {object} ErrorResponse
//	@Failure     500 {object} ErrorResponse
//	@Router      /api/safety/sos [post]
func (h *Handler) StartSOS(w http.ResponseWriter, r *http.Request) {
	if !h.safetyGate(w) {
		return
	}
	session := auth.SessionFromContext(r.Context())
	var req SOSStartRequest
	if r.ContentLength != 0 {
		if !decodeJSONLimit(w, r, &req, 1<<12, "apiErrors.invalid_json") {
			return
		}
	}
	note, err := store.CleanSOSNote(req.Note)
	if err != nil {
		writeErrorCode(w, http.StatusBadRequest, apistd.CodeSOSInvalid, "apiErrors.sos_invalid")
		return
	}
	v, created, err := h.Store.StartSOS(session.UserID, store.NewMessageID())
	if err != nil {
		writeInternal(w, "start SOS "+session.UserID, err, "apiErrors.message_send_failed")
		return
	}
	if !created {
		writeJSON(w, http.StatusOK, SOSResponse{SOSState: v.State, Messages: refsOf(v.Posts)})
		return
	}
	startedAt := v.State.StartedAt
	var posted []store.SOSPost
	post := func(chID, phone string) {
		msg, err := h.saveSOSMessage(chID, session.UserID, store.SOSBody{V: 1, Note: note, StartedAt: startedAt, Phone: phone})
		if err != nil {
			logger.Warnf("api: SOS %s: message in %s: %v", v.State.ID, chID, err)
			return
		}
		if err := h.Store.AddSOSPost(v.State.ID, chID, msg.ID); err != nil {
			logger.Warnf("api: SOS %s: record message in %s: %v", v.State.ID, chID, err)
			return
		}
		posted = append(posted, store.SOSPost{Channel: chID, Message: msg.ID})
		h.publishSOSMessage(msg)
	}

	phone := ""
	if s, err := h.Store.GetSafetySettings(session.UserID); err == nil && s.SharePhone {
		if d, err := h.Store.GetContactDetails(session.UserID); err == nil {
			phone = d.Phone
		}
	}
	seen := map[string]bool{}
	contacts, err := h.Store.ListAcceptedContacts(session.UserID)
	if err != nil {
		logger.Warnf("api: SOS %s: list contacts: %v", v.State.ID, err)
	}
	for _, id := range contacts {
		if u, err := h.Store.GetUser(id); err != nil || u.Status == "deleted" {
			continue
		}
		ch, err := h.ensureDM(session.UserID, id)
		if err != nil {
			logger.Warnf("api: SOS %s: DM with a contact: %v", v.State.ID, err)
			continue
		}
		if !seen[ch.ID] {
			seen[ch.ID] = true
			post(ch.ID, phone)
		}
	}
	// The help channel is a channel the admin chose for this; the person need not be a member of it. A channel shared
	// with another server is skipped: an SOS never leaves this server.
	if id := strings.TrimSpace(h.safety().HelpChannelID); id != "" && !seen[id] {
		if ch, err := h.Store.GetChannel(id); err == nil && !ch.IsFederated() && !ch.IsSaved() {
			post(ch.ID, "")
		}
	}

	final, err := h.Store.GetSOS(v.State.ID)
	if err != nil {
		writeInternal(w, "start SOS "+session.UserID, err, "apiErrors.message_send_failed")
		return
	}
	if len(posted) == 0 {
		// Nobody to tell: the owner's other devices still follow the SOS.
		h.publishSOS(final)
	}
	writeJSON(w, http.StatusCreated, SOSResponse{SOSState: final.State, Messages: refsOf(posted)})
}

func refsOf(posts []store.SOSPost) []SOSMessageRef {
	if len(posts) == 0 {
		return nil
	}
	out := make([]SOSMessageRef, 0, len(posts))
	for _, p := range posts {
		out = append(out, SOSMessageRef{ChannelID: p.Channel, MessageID: p.Message})
	}
	return out
}

// GetActiveSOS godoc
//
//	@Summary     Get my running SOS
//	@Description The SOS the caller has running, so a client can show the active bar again after a reload or on another
//	@Description device. `sos_state` is null when none runs.
//	@Description **Access:** Authenticated.
//	@Tags        safety
//	@Produce     json
//	@Security    BearerAuth
//	@Success     200 {object} SOSResponse
//	@Failure     401 {object} ErrorResponse
//	@Failure     404 {object} ErrorResponse
//	@Failure     429 {object} ErrorResponse
//	@Failure     500 {object} ErrorResponse
//	@Router      /api/safety/sos/active [get]
func (h *Handler) GetActiveSOS(w http.ResponseWriter, r *http.Request) {
	if !h.safetyGate(w) {
		return
	}
	session := auth.SessionFromContext(r.Context())
	v, err := h.Store.ActiveSOS(session.UserID)
	switch {
	case errors.Is(err, db.ErrNotFound):
		w.Header().Set("Cache-Control", "no-store")
		writeJSON(w, http.StatusOK, SOSResponse{})
		return
	case err != nil:
		writeInternal(w, "active SOS "+session.UserID, err, "apiErrors.messages_load_failed")
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, SOSResponse{SOSState: v.State, Messages: refsOf(v.Posts)})
}

// sosAction runs a change of an SOS for the caller, maps the refusals and announces what changed.
func (h *Handler) sosAction(w http.ResponseWriter, r *http.Request, fn func(id, userID string) (store.SOSView, error)) (store.SOSView, bool) {
	if !h.safetyGate(w) {
		return store.SOSView{}, false
	}
	session := auth.SessionFromContext(r.Context())
	v, err := fn(r.PathValue("id"), session.UserID)
	switch {
	case errors.Is(err, db.ErrNotFound):
		writeError(w, http.StatusNotFound, "apiErrors.not_found")
		return v, false
	case errors.Is(err, store.ErrSOSForbidden):
		writeError(w, http.StatusForbidden, "apiErrors.forbidden")
		return v, false
	case errors.Is(err, store.ErrSOSEnded):
		writeErrorCode(w, http.StatusConflict, apistd.CodeSOSEnded, "apiErrors.sos_ended")
		return v, false
	case errors.Is(err, store.ErrSOSMaxDuration):
		writeErrorCode(w, http.StatusConflict, apistd.CodeSOSMaxDuration, "apiErrors.sos_max_duration")
		return v, false
	case err != nil:
		writeInternal(w, "SOS "+session.UserID, err, "apiErrors.message_send_failed")
		return v, false
	}
	if v.Changed {
		h.publishSOS(v)
	}
	return v, true
}

// SOSPosition godoc
//
//	@Summary     Report the SOS position
//	@Description The owner's new position (the same throttle as live location: at most one update is accepted every 5
//	@Description seconds, the rest are dropped without an error and answered with `accepted: false`). Accepted updates are
//	@Description announced as `sos_update`. Never logged. 409 `sos_ended` once the SOS is not active, 403 for anyone but the owner.
//	@Description **Access:** Authenticated (the person who sent the SOS).
//	@Tags        safety
//	@Accept      json
//	@Produce     json
//	@Security    BearerAuth
//	@Param       id   path string             true "SOS ID"
//	@Param       body body SOSPositionRequest true "Position"
//	@Success     200 {object} SOSResponse
//	@Failure     400 {object} ErrorResponse
//	@Failure     401 {object} ErrorResponse
//	@Failure     403 {object} ErrorResponse
//	@Failure     404 {object} ErrorResponse
//	@Failure     409 {object} ErrorResponse
//	@Failure     413 {object} ErrorResponse
//	@Failure     429 {object} ErrorResponse
//	@Failure     500 {object} ErrorResponse
//	@Router      /api/safety/sos/{id}/position [post]
func (h *Handler) SOSPosition(w http.ResponseWriter, r *http.Request) {
	if !h.safetyGate(w) {
		return
	}
	var req SOSPositionRequest
	if !decodeJSONLimit(w, r, &req, 1<<12, "apiErrors.invalid_json") {
		return
	}
	if !store.ValidLatLng(req.Lat, req.Lng) {
		writeErrorCode(w, http.StatusBadRequest, apistd.CodeSOSInvalid, "apiErrors.sos_invalid")
		return
	}
	if req.Acc < 0 || req.Acc > store.MaxLocationAccuracyM || req.Acc != req.Acc {
		req.Acc = 0
	}
	v, ok := h.sosAction(w, r, func(id, uid string) (store.SOSView, error) {
		return h.Store.UpdateSOSPosition(id, uid, req.Lat, req.Lng, req.Acc)
	})
	if ok {
		accepted := v.Changed
		writeJSON(w, http.StatusOK, SOSResponse{SOSState: v.State, Accepted: &accepted})
	}
}

// SOSExtend godoc
//
//	@Summary     Add an hour to the SOS
//	@Description Adds 1 hour, up to 8 hours in all since the SOS started (the last extension is cut to fit). One that already
//	@Description runs that long is 409 `sos_max_duration`; one that is not active, 409 `sos_ended`.
//	@Description **Access:** Authenticated (the person who sent the SOS).
//	@Tags        safety
//	@Produce     json
//	@Security    BearerAuth
//	@Param       id path string true "SOS ID"
//	@Success     200 {object} SOSResponse
//	@Failure     401 {object} ErrorResponse
//	@Failure     403 {object} ErrorResponse
//	@Failure     404 {object} ErrorResponse
//	@Failure     409 {object} ErrorResponse
//	@Failure     429 {object} ErrorResponse
//	@Failure     500 {object} ErrorResponse
//	@Router      /api/safety/sos/{id}/extend [post]
func (h *Handler) SOSExtend(w http.ResponseWriter, r *http.Request) {
	if v, ok := h.sosAction(w, r, h.Store.ExtendSOS); ok {
		writeJSON(w, http.StatusOK, SOSResponse{SOSState: v.State})
	}
}

// SOSSafe godoc
//
//	@Summary     I'm safe
//	@Description Ends the SOS with status `safe`; the cards of the people who got it turn calm. Idempotent (an SOS that
//	@Description already ended answers 200 with its state).
//	@Description **Access:** Authenticated (the person who sent the SOS).
//	@Tags        safety
//	@Produce     json
//	@Security    BearerAuth
//	@Param       id path string true "SOS ID"
//	@Success     200 {object} SOSResponse
//	@Failure     401 {object} ErrorResponse
//	@Failure     403 {object} ErrorResponse
//	@Failure     404 {object} ErrorResponse
//	@Failure     429 {object} ErrorResponse
//	@Failure     500 {object} ErrorResponse
//	@Router      /api/safety/sos/{id}/safe [post]
func (h *Handler) SOSSafe(w http.ResponseWriter, r *http.Request) {
	if v, ok := h.sosAction(w, r, func(id, uid string) (store.SOSView, error) { return h.Store.EndSOS(id, uid, models.SOSSafe) }); ok {
		writeJSON(w, http.StatusOK, SOSResponse{SOSState: v.State})
	}
}

// SOSCancel godoc
//
//	@Summary     Sent by mistake
//	@Description Ends the SOS with status `cancelled`. Idempotent.
//	@Description **Access:** Authenticated (the person who sent the SOS).
//	@Tags        safety
//	@Produce     json
//	@Security    BearerAuth
//	@Param       id path string true "SOS ID"
//	@Success     200 {object} SOSResponse
//	@Failure     401 {object} ErrorResponse
//	@Failure     403 {object} ErrorResponse
//	@Failure     404 {object} ErrorResponse
//	@Failure     429 {object} ErrorResponse
//	@Failure     500 {object} ErrorResponse
//	@Router      /api/safety/sos/{id}/cancel [post]
func (h *Handler) SOSCancel(w http.ResponseWriter, r *http.Request) {
	if v, ok := h.sosAction(w, r, func(id, uid string) (store.SOSView, error) { return h.Store.EndSOS(id, uid, models.SOSCancelled) }); ok {
		writeJSON(w, http.StatusOK, SOSResponse{SOSState: v.State})
	}
}

// SOSOnMyWay godoc
//
//	@Summary     On my way
//	@Description A receiver says they are coming; they are added to `on_my_way` (idempotent) and everyone sees it in
//	@Description `sos_update`. Allowed for members of a chat the SOS was posted in (an accepted emergency contact, or a
//	@Description member of the help channel); anyone else gets 404, the owner 403, an SOS that is not active 409 `sos_ended`.
//	@Description **Access:** Authenticated.
//	@Tags        safety
//	@Produce     json
//	@Security    BearerAuth
//	@Param       id path string true "SOS ID"
//	@Success     200 {object} SOSResponse
//	@Failure     401 {object} ErrorResponse
//	@Failure     403 {object} ErrorResponse
//	@Failure     404 {object} ErrorResponse
//	@Failure     409 {object} ErrorResponse
//	@Failure     429 {object} ErrorResponse
//	@Failure     500 {object} ErrorResponse
//	@Router      /api/safety/sos/{id}/on-my-way [post]
func (h *Handler) SOSOnMyWay(w http.ResponseWriter, r *http.Request) {
	v, ok := h.sosAction(w, r, func(id, uid string) (store.SOSView, error) {
		cur, err := h.Store.GetSOS(id)
		if err != nil {
			return store.SOSView{}, err
		}
		member := slices.ContainsFunc(cur.Posts, func(p store.SOSPost) bool {
			uc, err := h.Store.GetUserChannel(uid, p.Channel)
			return err == nil && uc.Status == models.StatusActive
		})
		if !member && cur.State.UserID != uid {
			return store.SOSView{}, db.ErrNotFound
		}
		return h.Store.SOSOnMyWay(id, uid)
	})
	if ok {
		writeJSON(w, http.StatusOK, SOSResponse{SOSState: v.State})
	}
}
