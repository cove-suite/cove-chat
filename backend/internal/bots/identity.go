package bots

import (
	"strings"

	"cove/backend/internal/models"
	"cove/backend/internal/store"
)

// Roles answers who a person is to the bots of one chat: their role in the chat and towards each bot. It reads the
// server's own records and remembers them, so one value serves every bot that is told about the same event. It is not
// safe for concurrent use and must not outlive the event or request it was made for.
type Roles struct {
	store     *store.Store
	channelID string
	users     map[string]*models.User
	chat      map[string]string
	dm        *bool
}

// NewRoles makes a resolver for a chat.
func NewRoles(s *store.Store, channelID string) *Roles {
	return &Roles{store: s, channelID: channelID, users: map[string]*models.User{}, chat: map[string]string{}}
}

func (r *Roles) user(id string) *models.User {
	u, ok := r.users[id]
	if !ok {
		u, _ = r.store.GetUser(id)
		r.users[id] = u
	}
	return u
}

// ChatRole is "owner", "admin" or "member". Only an active member has more than "member", and in a direct chat nobody
// does: there the two sides are equals.
func (r *Roles) ChatRole(userID string) string {
	if role, ok := r.chat[userID]; ok {
		return role
	}
	role := models.ChatRoleMember
	if uc, err := r.store.GetUserChannel(userID, r.channelID); err == nil && uc.Status == models.StatusActive && uc.Role >= models.RoleAdmin && !r.isDM() {
		role = models.ChatRoleAdmin
		if uc.Role >= models.RoleOwner {
			role = models.ChatRoleOwner
		}
	}
	r.chat[userID] = role
	return role
}

// isDM reports whether the chat is a direct chat. The members are only listed for a chat without a name.
func (r *Roles) isDM() bool {
	if r.dm == nil {
		dm := true // unreadable: give nobody a chat role
		if ch, err := r.store.GetChannel(r.channelID); err == nil {
			dm = false
			if strings.TrimSpace(ch.Name) == "" {
				members, err := r.store.GetChannelMembers(ch.ID)
				dm = err != nil || ch.IsDM(len(members))
			}
		}
		r.dm = &dm
	}
	return *r.dm
}

// BotRole is the person's role towards the bot: "owner", "admin" or "".
func (r *Roles) BotRole(botID, userID string) string {
	b, err := r.store.GetBot(botID)
	if err != nil {
		return ""
	}
	return models.BotRoleOf(b, r.user(userID))
}

// For fills in chat_role and bot_role of a person as the bot botID is told about them.
func (r *Roles) For(a Author, botID string) Author {
	a.ChatRole, a.BotRole = r.ChatRole(a.ID), ""
	if !a.IsBot {
		a.BotRole = r.BotRole(botID, a.ID)
	}
	return a
}
