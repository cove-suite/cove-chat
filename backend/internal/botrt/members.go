package botrt

import (
	"context"

	"cove/backend/internal/botpkg"
	"cove/backend/internal/bots"
	"cove/backend/internal/models"
)

// peopleEvents are the events that already hand a bot a person with their roles. A bot approved for any of them may
// ask about one member again with get_member.
var peopleEvents = []string{botpkg.EventMessages, botpkg.EventMentions, botpkg.EventCommands, botpkg.EventMemberJoin, botpkg.EventReactions}

// hGetMember answers get_member: one member of a chat the bot is in, with their roles as they are now.
func hGetMember(_ context.Context, st *hostState, req []byte) (any, *HostError) {
	var r struct {
		ChannelID string `json:"channel_id"`
		UserID    string `json:"user_id"`
	}
	if he := decode(req, &r); he != nil {
		return nil, he
	}
	allowed := false
	for _, e := range peopleEvents {
		allowed = allowed || containsStr(st.perm.Events, e)
	}
	if !allowed {
		return nil, herr(ErrDenied, "the bot was not given any event about people")
	}
	if r.ChannelID == "" || r.UserID == "" {
		return nil, herr(ErrInvalid, "channel_id and user_id are needed")
	}
	if _, ok := st.store.BotChannelScopes(r.ChannelID, st.botID); !ok {
		return nil, herr(ErrNotInChat, "the bot is not in that channel")
	}
	if ch, err := st.store.GetChannel(r.ChannelID); err != nil || ch.IsFederated() {
		return nil, herr(ErrDenied, "bots cannot act in shared channels")
	}
	uc, err := st.store.GetUserChannel(r.UserID, r.ChannelID)
	if err != nil || uc.Status != models.StatusActive {
		return nil, herr(ErrNotFound, "no such member")
	}
	u, err := st.store.GetUser(r.UserID)
	if err != nil {
		return nil, herr(ErrNotFound, "no such member")
	}
	return bots.NewRoles(st.store, r.ChannelID).For(bots.Author{ID: u.ID, Username: u.Username, IsBot: u.IsBot()}, st.botID), nil
}
