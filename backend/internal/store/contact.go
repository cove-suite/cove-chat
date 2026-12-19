package store

import (
	"encoding/json"
	"errors"
	"net/mail"
	"strings"
	"unicode/utf8"

	"cove/backend/internal/db"
	"cove/backend/internal/models"
)

// Contact limits, enforced by the server.
const (
	// MaxContactBodyBytes bounds a contact body; a valid one is far smaller.
	MaxContactBodyBytes = 2 << 10
	// MaxContactEmail is the longest email address accepted.
	MaxContactEmail = 254
	minPhoneChars   = 5
	maxPhoneChars   = 20
)

var (
	// ErrContactInvalid means a contact body is malformed, or the card does not match the account it names.
	ErrContactInvalid = errors.New("store: invalid contact")
	// ErrContactDetailsInvalid means a phone number or email address is not valid.
	ErrContactDetailsInvalid = errors.New("store: invalid contact details")
)

// ContactDetails are the private phone and email of one account. They are returned only to their owner and are put
// on a card only when the owner shares their own card with those boxes ticked.
type ContactDetails struct {
	Phone string `json:"phone,omitempty"`
	Email string `json:"email,omitempty"`
}

// contactDetailsKey is where an account's private contact details live: a key of their own, so they can never leak
// through a user record, a profile, a listing or a federation payload.
func contactDetailsKey(userID string) string { return "ucd:" + userID }

// NormalizePhone checks a phone number and returns it in its stored form: digits with an optional leading "+", no
// spaces, dashes or brackets. The input is 5 to 20 characters of digits, spaces, "+", "-", "(" and ")".
func NormalizePhone(raw string) (string, error) {
	raw = strings.TrimSpace(raw)
	if n := utf8.RuneCountInString(raw); n < minPhoneChars || n > maxPhoneChars {
		return "", ErrContactDetailsInvalid
	}
	var b strings.Builder
	digits := 0
	for i, r := range raw {
		switch {
		case r >= '0' && r <= '9':
			b.WriteRune(r)
			digits++
		case r == '+':
			if i != 0 {
				return "", ErrContactDetailsInvalid
			}
			b.WriteRune(r)
		case r == ' ' || r == '-' || r == '(' || r == ')':
		default:
			return "", ErrContactDetailsInvalid
		}
	}
	if digits < 4 || digits > 15 {
		return "", ErrContactDetailsInvalid
	}
	return b.String(), nil
}

// NormalizeEmail checks an email address (simple format check, at most 254 characters) and returns it trimmed.
func NormalizeEmail(raw string) (string, error) {
	raw = strings.TrimSpace(raw)
	if raw == "" || len(raw) > MaxContactEmail || strings.ContainsAny(raw, " \t\r\n<>,;\"") {
		return "", ErrContactDetailsInvalid
	}
	addr, err := mail.ParseAddress(raw)
	if err != nil || addr.Address != raw || addr.Name != "" {
		return "", ErrContactDetailsInvalid
	}
	at := strings.LastIndex(raw, "@")
	if at < 1 || !strings.Contains(raw[at+1:], ".") || strings.HasSuffix(raw, ".") {
		return "", ErrContactDetailsInvalid
	}
	return raw, nil
}

// GetContactDetails returns the user's private contact details (empty when none are saved).
func (s *Store) GetContactDetails(userID string) (ContactDetails, error) {
	var d ContactDetails
	if err := s.db.GetKey(contactDetailsKey(userID), &d); err != nil && !errors.Is(err, db.ErrNotFound) {
		return ContactDetails{}, err
	}
	return d, nil
}

// SetContactDetails validates and saves the user's private contact details; an empty field clears it. It returns
// what was stored.
func (s *Store) SetContactDetails(userID, phone, email string) (ContactDetails, error) {
	var d ContactDetails
	var err error
	if strings.TrimSpace(phone) != "" {
		if d.Phone, err = NormalizePhone(phone); err != nil {
			return ContactDetails{}, err
		}
	}
	if strings.TrimSpace(email) != "" {
		if d.Email, err = NormalizeEmail(email); err != nil {
			return ContactDetails{}, err
		}
	}
	if d == (ContactDetails{}) {
		return d, s.db.DeleteKey(contactDetailsKey(userID))
	}
	return d, s.db.SetKey(contactDetailsKey(userID), &d)
}

// DeleteContactDetails removes the user's private contact details (an account being deleted).
func (s *Store) DeleteContactDetails(userID string) error {
	return s.db.DeleteKey(contactDetailsKey(userID))
}

// ContactBody is the decrypted body of a `contact` message: `{v:1, user_id, username, domain, phone?, email?}`.
type ContactBody struct {
	V        int    `json:"v"`
	UserID   string `json:"user_id"`
	Username string `json:"username"`
	Domain   string `json:"domain"`
	Phone    string `json:"phone,omitempty"`
	Email    string `json:"email,omitempty"`
}

// ParseContactBody decodes a contact body and checks it against the sender. The account must exist and not be
// deleted, and username and domain must match it. Phone and email are allowed only on the sender's own card and must
// equal the sender's saved values. self reports whether the card is the sender's own.
func (s *Store) ParseContactBody(senderID string, plain []byte) (body *ContactBody, self bool, err error) {
	if len(plain) == 0 || len(plain) > MaxContactBodyBytes {
		return nil, false, ErrContactInvalid
	}
	var b ContactBody
	if err := json.Unmarshal(plain, &b); err != nil || b.V != 1 || b.UserID == "" || b.Username == "" || b.Domain == "" {
		return nil, false, ErrContactInvalid
	}
	u, err := s.db.GetUser(b.UserID)
	if err != nil || u.IsSystem || u.Status == "deleted" || u.Username != b.Username || u.ShownDomain() != b.Domain {
		return nil, false, ErrContactInvalid
	}
	self = b.UserID == senderID
	if b.Phone != "" || b.Email != "" {
		if !self {
			return nil, false, ErrContactInvalid
		}
		saved, err := s.GetContactDetails(senderID)
		if err != nil || (b.Phone != "" && b.Phone != saved.Phone) || (b.Email != "" && b.Email != saved.Email) {
			return nil, false, ErrContactInvalid
		}
	}
	return &b, self, nil
}

// ContactCardOf builds the plain body for a card of the given account (no phone, no email), as a bot sends it.
func ContactCardOf(u *models.User) ContactBody {
	return ContactBody{V: 1, UserID: u.ID, Username: u.Username, Domain: u.ShownDomain()}
}

// ErrContactNotAllowed means a bot may not send a card for that account.
var ErrContactNotAllowed = errors.New("store: contact not allowed")

// BotContactBody builds the plaintext body of a card a bot sends. The bot may send a card for itself, for a member of
// the channel, or for a user who has a BotContact with it. The card never carries a phone number or an email. An
// unknown or deleted account is ErrContactInvalid; anyone else is ErrContactNotAllowed.
func (s *Store) BotContactBody(botID, channelID, userID string) ([]byte, error) {
	u, err := s.db.GetUser(userID)
	if err != nil || u.IsSystem || u.Status == "deleted" {
		return nil, ErrContactInvalid
	}
	if userID != botID {
		if uc, err := s.db.GetUserChannel(userID, channelID); err != nil || uc.Status != models.StatusActive {
			if !s.HasBotContact(botID, userID) {
				return nil, ErrContactNotAllowed
			}
		}
	}
	card := ContactCardOf(u)
	return json.Marshal(card)
}
