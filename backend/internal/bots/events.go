package bots

import (
	"encoding/json"
	"regexp"
	"strings"
	"time"

	"cove/backend/internal/crypto"
	"cove/backend/internal/models"
	"cove/backend/internal/store"
)

// Event names delivered to bots over the gateway and webhooks.
const (
	EventMessageCreate     = "message_create"
	EventMessageUpdate     = "message_update"
	EventMessageDelete     = "message_delete"
	EventInteractionCreate = "interaction_create"
	EventMemberJoin        = "member_join"
	EventMemberLeave       = "member_leave"
	EventBotInstall        = "bot_install"
	EventBotUninstall      = "bot_uninstall"
	// EventBotStart is sent when a person starts a chat with the bot from Explore (like a Start button).
	EventBotStart = "bot_start"
)

// EventReactionUpdate is a reaction added or removed. It goes only to bots the server runs itself (uploaded packages
// that asked for the reactions event), never to gateway or webhook bots.
const EventReactionUpdate = "reaction_update"

// ReactionEvent is the payload of EventReactionUpdate.
type ReactionEvent struct {
	ChannelID string `json:"channel_id"`
	MessageID string `json:"message_id"`
	User      Author `json:"user"`
	Emoji     string `json:"emoji"`
	Added     bool   `json:"added"`
}

// Author is the sender of a message as a bot sees them: no avatar ids, status or anything beyond identity.
type Author struct {
	ID       string `json:"id"`
	Username string `json:"username"`
	IsBot    bool   `json:"is_bot"`
	// ChatRole is "owner", "admin" or "member": the person's role in the chat of the event.
	ChatRole string `json:"chat_role,omitempty"`
	// BotRole is "owner" or "admin" when the person owns or may manage the receiving bot, else left out.
	BotRole string `json:"bot_role,omitempty"`
}

// MessageDTO is a message with its plaintext, as delivered to a bot (events and the history endpoint). Content is
// empty for non-text types and for bodies the server cannot read (for example a compressed body).
type MessageDTO struct {
	ID        string            `json:"id"`
	ChannelID string            `json:"channel_id"`
	Author    Author            `json:"author"`
	Type      string            `json:"type"`
	Content   string            `json:"content"`
	Buttons   [][]models.Button `json:"buttons,omitempty"`
	ReplyToID string            `json:"reply_to_id,omitempty"`
	// GroupID, GroupPos and GroupSize are set on files sent together: each is a message of its own.
	GroupID   string     `json:"group_id,omitempty"`
	GroupPos  *int       `json:"group_pos,omitempty"`
	GroupSize int        `json:"group_size,omitempty"`
	SentAt    time.Time  `json:"sent_at"`
	EditedAt  *time.Time `json:"edited_at,omitempty"`
	// Location is the place of a `location` message (never a live share's moving position).
	Location *LocationDTO `json:"location,omitempty"`
	// Contact is the card of a `contact` message.
	Contact *ContactDTO `json:"contact,omitempty"`
	// Mentioned is true when the message mentions the receiving bot by @username or replies to one of its messages.
	Mentioned bool `json:"mentioned,omitempty"`
}

// LocationDTO is a `location` message as a bot sees it.
type LocationDTO struct {
	Lat     float64 `json:"lat"`
	Lng     float64 `json:"lng"`
	Acc     float64 `json:"acc,omitempty"`
	Name    string  `json:"name,omitempty"`
	Address string  `json:"address,omitempty"`
	// Live is true when the person shares their position live; the bot gets the first position only.
	Live bool `json:"live,omitempty"`
}

// ContactDTO is a `contact` message as a bot sees it. Self is true when the server checked that the card is the sender's
// own account; a bot trusts only that flag. Phone and Email are present only on such a card, and only when the person
// ticked them before sharing.
type ContactDTO struct {
	UserID   string `json:"user_id"`
	Username string `json:"username"`
	Domain   string `json:"domain"`
	Self     bool   `json:"self"`
	Phone    string `json:"phone,omitempty"`
	Email    string `json:"email,omitempty"`
}

// MemberEvent is the payload of member_join and member_leave.
type MemberEvent struct {
	ChannelID string `json:"channel_id"`
	User      Author `json:"user"`
}

// DeleteEvent is the payload of message_delete.
type DeleteEvent struct {
	ChannelID string `json:"channel_id"`
	MessageID string `json:"message_id"`
}

// InteractionEvent is the payload of interaction_create. Token answers it through the callback endpoint and is only
// ever sent to the bot the interaction is for.
type InteractionEvent struct {
	ID        string `json:"id"`
	Token     string `json:"token"`
	Type      string `json:"type"`
	ChannelID string `json:"channel_id"`
	MessageID string `json:"message_id,omitempty"`
	// InvocationID is the chat message that shows a command ("/ask hello"); reply to it to answer in context.
	InvocationID string          `json:"invocation_id,omitempty"`
	User         Author          `json:"user"`
	Data         json.RawMessage `json:"data,omitempty"`
	ExpiresAt    time.Time       `json:"expires_at"`
}

// StartEvent is the payload of bot_start: the DM that was opened and who opened it.
type StartEvent struct {
	ChannelID string `json:"channel_id"`
	User      Author `json:"user"`
}

// InstallEvent is the payload of bot_install and bot_uninstall.
type InstallEvent struct {
	ChannelID string   `json:"channel_id"`
	Scopes    []string `json:"scopes,omitempty"`
}

// Open decrypts a message with its channel's key. The server holds that key (server-trusted model); the plaintext
// goes only to the bot endpoints and the dispatcher and is never logged.
func Open(s *store.Store, kek []byte, msg *models.Message) (string, bool) {
	if msg.Compression != "" && msg.Compression != "none" {
		return "", false
	}
	ch, err := s.GetChannel(msg.ChannelID)
	if err != nil {
		return "", false
	}
	key, err := s.DecryptChannelKey(ch, kek)
	if err != nil {
		return "", false
	}
	plain, err := crypto.OpenGCM(key, msg.Nonce, msg.Ciphertext)
	if err != nil {
		return "", false
	}
	return string(plain), true
}

// Seal encrypts a plaintext with the channel's key.
func Seal(s *store.Store, kek []byte, channelID string, plain []byte) (nonce, ciphertext []byte, err error) {
	ch, err := s.GetChannel(channelID)
	if err != nil {
		return nil, nil, err
	}
	key, err := s.DecryptChannelKey(ch, kek)
	if err != nil {
		return nil, nil, err
	}
	return crypto.SealGCM(key, plain)
}

// BuildMessageDTO turns a stored message into the bot-facing shape. mentionBotID, when set, computes Mentioned for
// that bot and the author's roles as that bot sees them.
func BuildMessageDTO(s *store.Store, kek []byte, msg *models.Message, mentionBot *models.User) MessageDTO {
	return buildMessageDTO(s, kek, msg, mentionBot, NewRoles(s, msg.ChannelID))
}

func buildMessageDTO(s *store.Store, kek []byte, msg *models.Message, mentionBot *models.User, roles *Roles) MessageDTO {
	dto := MessageDTO{
		ID: msg.ID, ChannelID: msg.ChannelID, Type: string(msg.Type), ReplyToID: msg.ReplyToID,
		SentAt: msg.SentAt, EditedAt: msg.EditedAt,
		GroupID: msg.GroupID, GroupPos: msg.GroupPos, GroupSize: msg.GroupSize,
	}
	if u, err := s.GetUser(msg.SenderID); err == nil {
		dto.Author = Author{ID: u.ID, Username: u.Username, IsBot: u.IsBot()}
	} else {
		dto.Author = Author{ID: msg.SenderID}
	}
	switch msg.Type {
	case models.MessageTypeText, models.MessageTypeBot:
		if plain, ok := Open(s, kek, msg); ok {
			if msg.Type == models.MessageTypeBot {
				var body models.BotMessageBody
				if json.Unmarshal([]byte(plain), &body) == nil {
					dto.Content, dto.Buttons = body.Text, body.Buttons
				}
			} else {
				dto.Content = plain
			}
		}
	}
	if msg.Type == models.MessageTypeLocation {
		if plain, ok := Open(s, kek, msg); ok {
			dto.Location = locationDTO(plain)
		}
	}
	if msg.Type == models.MessageTypeContact {
		if plain, ok := Open(s, kek, msg); ok {
			dto.Contact = contactDTO(plain, msg.Self)
		}
	}
	if mentionBot != nil {
		dto.Author = roles.For(dto.Author, mentionBot.ID)
		dto.Mentioned = mentions(dto.Content, mentionBot.Username)
		if !dto.Mentioned && msg.ReplyToID != "" {
			if parent, err := s.GetMessage(msg.ChannelID, msg.ReplyToID); err == nil && parent.SenderID == mentionBot.ID {
				dto.Mentioned = true
			}
		}
	}
	return dto
}

// locationDTO reads a location body without the end-time check (a live share's end time passes).
func locationDTO(plain string) *LocationDTO {
	var b store.LocationBody
	if json.Unmarshal([]byte(plain), &b) != nil || b.Lat == nil || b.Lng == nil || !store.ValidLatLng(*b.Lat, *b.Lng) {
		return nil
	}
	return &LocationDTO{Lat: *b.Lat, Lng: *b.Lng, Acc: b.Acc, Name: b.Name, Address: b.Address, Live: b.Live != nil}
}

// contactDTO reads a contact body. Phone and email are passed on only for a card the server marked as the sender's own.
func contactDTO(plain string, self bool) *ContactDTO {
	var b store.ContactBody
	if json.Unmarshal([]byte(plain), &b) != nil || b.UserID == "" {
		return nil
	}
	c := &ContactDTO{UserID: b.UserID, Username: b.Username, Domain: b.Domain, Self: self}
	if self {
		c.Phone, c.Email = b.Phone, b.Email
	}
	return c
}

// mentions reports whether text contains @name as a whole word (case-insensitive).
func mentions(text, name string) bool {
	if text == "" || name == "" {
		return false
	}
	re := regexp.MustCompile(`(?i)(^|[^\w.-])@` + regexp.QuoteMeta(strings.ToLower(name)) + `($|[^\w-])`)
	return re.MatchString(text)
}
