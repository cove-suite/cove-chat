package store

import (
	"errors"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"cove/backend/internal/db"
	"cove/backend/internal/models"
)

// Errors of emergency contacts and SOS, re-exported from the database for callers.
var (
	ErrECLimit        = db.ErrECLimit
	ErrSOSForbidden   = db.ErrSOSForbidden
	ErrSOSEnded       = db.ErrSOSEnded
	ErrSOSMaxDuration = db.ErrSOSMaxDuration
	// ErrECInvalid means the account cannot be an emergency contact (yourself, a bot, the system account, another
	// server's user, a deleted account, or one that does not exist).
	ErrECInvalid = errors.New("store: not a valid emergency contact")
	// ErrECBlocked means one of the two blocked the other.
	ErrECBlocked = errors.New("store: blocked")
	// ErrSOSInvalid means an SOS note or body is out of range.
	ErrSOSInvalid = errors.New("store: invalid SOS")
)

// ECEntry is one emergency contact link: Owner asked Contact (see db.ECEntry).
type ECEntry = db.ECEntry

// SOSView is an SOS with the messages it was posted as (see db.SOSView).
type SOSView = db.SOSView

// SOSPost is one message an SOS was posted as.
type SOSPost = db.SOSPost

// MaxSOSBodyBytes bounds an sos body; a valid one is far smaller.
const MaxSOSBodyBytes = 2 << 10

// SOSBody is the decrypted body of an `sos` message: an alert `{v:1, note?, started_at, phone?}` (phone only in the
// direct chat of an accepted emergency contact, when the sender chose to share it), or a contact request
// `{v:1, kind:"contact_request", started_at}`.
type SOSBody struct {
	V         int       `json:"v"`
	Kind      string    `json:"kind,omitempty"`
	Note      string    `json:"note,omitempty"`
	StartedAt time.Time `json:"started_at"`
	Phone     string    `json:"phone,omitempty"`
}

// CleanSOSNote trims a note and checks it: at most models.MaxSOSNote characters, no control characters other than
// line breaks.
func CleanSOSNote(note string) (string, error) {
	note = strings.TrimSpace(note)
	if utf8.RuneCountInString(note) > models.MaxSOSNote {
		return "", ErrSOSInvalid
	}
	for _, r := range note {
		if unicode.IsControl(r) && r != '\n' && r != '\t' {
			return "", ErrSOSInvalid
		}
	}
	return note, nil
}

// SafetySettings are the per-user safety settings: the local emergency number (free text, shown to the person and
// used by the Android call button) and whether the saved phone number goes to emergency contacts with an SOS.
type SafetySettings struct {
	EmergencyNumber string `json:"emergency_number"`
	SharePhone      bool   `json:"share_phone"`
}

func safetySettingsKey(userID string) string { return "ucs:" + userID }

// GetSafetySettings returns the user's safety settings (the zero value when none were saved).
func (s *Store) GetSafetySettings(userID string) (SafetySettings, error) {
	var v SafetySettings
	if err := s.db.GetKey(safetySettingsKey(userID), &v); err != nil && !errors.Is(err, db.ErrNotFound) {
		return SafetySettings{}, err
	}
	return v, nil
}

// SetSafetySettings saves the user's safety settings. The number is trimmed and at most models.MaxEmergencyNumber
// characters without control characters, else ErrSOSInvalid.
func (s *Store) SetSafetySettings(userID string, v SafetySettings) (SafetySettings, error) {
	v.EmergencyNumber = strings.TrimSpace(v.EmergencyNumber)
	if utf8.RuneCountInString(v.EmergencyNumber) > models.MaxEmergencyNumber {
		return SafetySettings{}, ErrSOSInvalid
	}
	for _, r := range v.EmergencyNumber {
		if unicode.IsControl(r) || unicode.Is(unicode.Cf, r) {
			return SafetySettings{}, ErrSOSInvalid
		}
	}
	if v == (SafetySettings{}) {
		return v, s.db.DeleteKey(safetySettingsKey(userID))
	}
	return v, s.db.SetKey(safetySettingsKey(userID), &v)
}

// AskEmergencyContact checks that owner may ask contact and records the request (see db.AskEmergencyContact). Only a
// person of this server can be asked: not yourself, a bot, the system account, a deleted or remote account, and not
// someone who blocked you (or whom you blocked).
func (s *Store) AskEmergencyContact(owner, contact string) (ECEntry, bool, error) {
	if owner == contact {
		return ECEntry{}, false, ErrECInvalid
	}
	u, err := s.db.GetUser(contact)
	if err != nil {
		if errors.Is(err, db.ErrNotFound) {
			return ECEntry{}, false, ErrECInvalid
		}
		return ECEntry{}, false, err
	}
	if u.IsSystem || u.IsBot() || u.IsRemote() || u.Status == "deleted" {
		return ECEntry{}, false, ErrECInvalid
	}
	if s.IsBlocked(contact, owner) || s.IsBlocked(owner, contact) {
		return ECEntry{}, false, ErrECBlocked
	}
	return s.db.AskEmergencyContact(owner, contact, time.Now().UTC())
}

// SetECRequestMessage remembers the request line posted in the DM (see db.SetECRequestMessage).
func (s *Store) SetECRequestMessage(owner, contact, channelID, messageID string) error {
	return s.db.SetECRequestMessage(owner, contact, channelID, messageID)
}

// AcceptEmergencyContact accepts the request owner made to contact (see db.AcceptEmergencyContact).
func (s *Store) AcceptEmergencyContact(owner, contact string) (ECEntry, bool, error) {
	return s.db.AcceptEmergencyContact(owner, contact)
}

// DeleteEmergencyContact removes the link owner -> contact (see db.DeleteEmergencyContact).
func (s *Store) DeleteEmergencyContact(owner, contact string) (ECEntry, bool, error) {
	return s.db.DeleteEmergencyContact(owner, contact)
}

// GetEmergencyContact returns the link owner -> contact, or db.ErrNotFound.
func (s *Store) GetEmergencyContact(owner, contact string) (ECEntry, error) {
	return s.db.GetEmergencyContact(owner, contact)
}

// ListEmergencyContacts returns the people owner asked, oldest first.
func (s *Store) ListEmergencyContacts(owner string) ([]ECEntry, error) {
	return s.db.ListEmergencyContacts(owner)
}

// ListEmergencyRequests returns the links in which contact was asked, newest first.
func (s *Store) ListEmergencyRequests(contact string) ([]ECEntry, error) {
	return s.db.ListEmergencyRequests(contact)
}

// ListAcceptedContacts returns the ids of the people who accepted to be owner's emergency contacts.
func (s *Store) ListAcceptedContacts(owner string) ([]string, error) {
	return s.db.ListAcceptedContacts(owner)
}

// IsEmergencyContact reports whether contact accepted being owner's emergency contact. The push dispatcher uses it to
// let an SOS through a muted chat.
func (s *Store) IsEmergencyContact(owner, contact string) bool {
	return s.db.IsEmergencyContact(owner, contact)
}

// DropEmergencyLinksBetween removes every emergency contact link between a and b (a block) and returns what was removed.
func (s *Store) DropEmergencyLinksBetween(a, b string) ([]ECEntry, error) {
	return s.db.DeleteEmergencyLinksBetween(a, b)
}

// DropEmergencyLinksOfUser removes every link the user is part of (an account being deleted).
func (s *Store) DropEmergencyLinksOfUser(userID string) ([]ECEntry, error) {
	return s.db.DeleteEmergencyLinksOfUser(userID)
}

// StartSOS starts an SOS for the user with the given id, or returns the one they already have (created false).
func (s *Store) StartSOS(userID, id string) (SOSView, bool, error) {
	return s.db.StartSOS(userID, id, time.Now().UTC())
}

// ActiveSOS returns the SOS the user has running, or db.ErrNotFound.
func (s *Store) ActiveSOS(userID string) (SOSView, error) {
	return s.db.ActiveSOS(userID, time.Now().UTC())
}

// GetSOS returns an SOS, or db.ErrNotFound.
func (s *Store) GetSOS(id string) (SOSView, error) {
	return s.db.GetSOS(id, time.Now().UTC())
}

// AddSOSPost records a message the SOS was posted as.
func (s *Store) AddSOSPost(id, channelID, messageID string) error {
	return s.db.AddSOSPost(id, channelID, messageID)
}

// UpdateSOSPosition records a new position (see db.UpdateSOSPosition).
func (s *Store) UpdateSOSPosition(id, actorID string, lat, lng, acc float64) (SOSView, error) {
	return s.db.UpdateSOSPosition(id, actorID, lat, lng, acc, time.Now().UTC())
}

// ExtendSOS adds an hour (see db.ExtendSOS).
func (s *Store) ExtendSOS(id, actorID string) (SOSView, error) {
	return s.db.ExtendSOS(id, actorID, time.Now().UTC())
}

// EndSOS ends an SOS as safe or cancelled (see db.EndSOS).
func (s *Store) EndSOS(id, actorID, status string) (SOSView, error) {
	return s.db.EndSOS(id, actorID, status, time.Now().UTC())
}

// SOSOnMyWay adds a receiver to the people who are coming (see db.SOSOnMyWay).
func (s *Store) SOSOnMyWay(id, userID string) (SOSView, error) {
	return s.db.SOSOnMyWay(id, userID, time.Now().UTC())
}

// SweepSOS ends the SOS that ran out, returning them (see db.SweepSOS).
func (s *Store) SweepSOS(limit int) ([]SOSView, error) {
	return s.db.SweepSOS(time.Now().UTC(), limit)
}

// AttachSOS fills in the state of the sos messages among msgs (all of one channel).
func (s *Store) AttachSOS(channelID string, msgs []*models.Message) error {
	return s.db.AttachSOS(channelID, msgs, time.Now().UTC())
}

// SOSStateOf returns the state an sos message stands for, or db.ErrNotFound.
func (s *Store) SOSStateOf(channelID, messageID string) (*models.SOSState, error) {
	return s.db.SOSStateOf(channelID, messageID, time.Now().UTC())
}
