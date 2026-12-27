package api

import (
	"net/http"

	"cove/backend/internal/bots"
	"cove/backend/internal/models"
)

// botMember is a member of the chat as the bot sees them, with their roles.
func botMember(roles *bots.Roles, botID string, u *models.User) BotMemberResponse {
	a := roles.For(bots.Author{ID: u.ID, Username: u.Username, IsBot: u.IsBot()}, botID)
	return BotMemberResponse{ID: a.ID, Username: a.Username, IsBot: a.IsBot, ChatRole: a.ChatRole, BotRole: a.BotRole}
}

// GetBotMember godoc
//
//	@Summary     One channel member for a bot
//	@Description The member with their roles as they are now (`chat_role`, `bot_role`), so a bot can check a person again
//	@Description before a sensitive action. 404 for anyone who is not a member.
//	@Description **Access:** Bot with the `members.read` scope in the channel.
//	@Tags        bot-api
//	@Produce     json
//	@Security    BotAuth
//	@Param       id  path string true "Channel ID"
//	@Param       uid path string true "User ID"
//	@Success     200 {object} BotMemberResponse
//	@Failure     401 {object} ErrorResponse
//	@Failure     403 {object} ErrorResponse
//	@Failure     404 {object} ErrorResponse
//	@Failure     429 {object} ErrorResponse
//	@Router      /api/bots/me/channels/{id}/members/{uid} [get]
func (h *Handler) GetBotMember(w http.ResponseWriter, r *http.Request) {
	_, bot := BotFromContext(r.Context())
	ch := ChannelFromContext(r.Context())
	uid := r.PathValue("uid")
	uc, err := h.Store.GetUserChannel(uid, ch.ID)
	if err != nil || uc.Status != models.StatusActive {
		writeError(w, http.StatusNotFound, "apiErrors.user_not_found")
		return
	}
	u, err := h.Store.GetUser(uid)
	if err != nil {
		writeError(w, http.StatusNotFound, "apiErrors.user_not_found")
		return
	}
	writeJSON(w, http.StatusOK, botMember(bots.NewRoles(h.Store, ch.ID), bot.ID, u))
}
