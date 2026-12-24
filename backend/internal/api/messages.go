package api

import (
	"net/http"
	"slices"
	"strconv"

	"cove/backend/internal/apistd"
	"cove/backend/internal/auth"
	"cove/backend/internal/models"
)

// ============================
//  Message Handlers
// ============================

// msgCursorKind namespaces message cursors; the value is the id of the oldest message of the page just served.
const msgCursorKind = "msg"

// ListMessages godoc
//
//	@Summary     List messages of a channel
//	@Description Paged (`{items, next_cursor}`), **newest first**: the first page is the latest messages and
//	@Description `next_cursor` points at the next older page (it encodes the position of the oldest message returned).
//	@Description `next_cursor` is empty when the start of the conversation was reached. A malformed `cursor` or an
//	@Description out-of-range `limit` is rejected with 400 `validation_failed`.
//	@Description Each message that has emoji reactions carries `reactions`: `[{emoji, count, me, user_ids}]` (emoji in the order
//	@Description first used, `me` for the caller, `user_ids` the first 10 reactors; `count` is complete). Reactions are added and
//	@Description removed over the WebSocket (`reaction_add` / `reaction_remove`, announced as `reaction_update`).
//	@Description A `poll` message carries its plaintext settings as `poll` (`{options, multiple, anonymous, closes_at}`) and its
//	@Description tally as `poll_state`: `{counts, total_voters, closed, my_votes, voters}`; `voters` (per option, the first 100
//	@Description user ids) is present only for a non-anonymous poll, an anonymous poll never lists voters.
//	@Description A `location` message that is shared live carries `live_state`: `{lat, lng, acc, updated_at, until, ended}`, the last
//	@Description position the sender reported. `ended` is true once the sender stopped sharing or `until` passed. Positions arrive
//	@Description as `location_live` events (docs/api-standard.md).
//	@Description Files sent together carry `group_id`, `group_pos` and `group_size`. A page never cuts a group: it is made longer
//	@Description than `limit` by the missing parts. Parts that lie apart from the rest of their group (others wrote in between,
//	@Description or one was retried) can come back on two pages, so merge pages by `id`.
//	@Description **Access:** Channel Member.
//	@Tags        messages
//	@Produce     json
//	@Security    BearerAuth
//	@Param       id     path  string true  "Channel ID"
//	@Param       limit  query int    false "Page size (1-100, default 50)"
//	@Param       cursor query string false "Opaque cursor from the previous page's next_cursor"
//	@Success     200 {object} MessagePageResponse
//	@Failure     400 {object} ErrorResponse
//	@Failure     401 {object} ErrorResponse
//	@Failure     404 {object} ErrorResponse
//	@Failure     429 {object} ErrorResponse
//	@Failure     500 {object} ErrorResponse
//	@Router      /api/channels/{id}/messages [get]
func (h *Handler) ListMessages(w http.ResponseWriter, r *http.Request) {
	session := auth.SessionFromContext(r.Context())
	ch := ChannelFromContext(r.Context())
	limit, rawCursor, ok := pageParams(w, r)
	if !ok {
		return
	}
	before, err := apistd.DecodeCursor(msgCursorKind, rawCursor)
	if err != nil {
		writeBadCursor(w, err)
		return
	}

	msgs, oldest, hasMore, err := h.Store.ListMessagePage(ch.ID, before, limit)
	if err != nil {
		writeInternal(w, "list messages of channel "+ch.ID, err, "apiErrors.messages_load_failed")
		return
	}
	if msgs == nil {
		msgs = []*models.Message{}
	}

	// Messages are newest-first, so everything older than the user's "clear history" mark is a suffix: once one is
	// dropped there is nothing further to page to.
	if session != nil {
		if uc, err := h.Store.GetUserChannel(session.UserID, ch.ID); err == nil {
			visible := visibleHistory(uc, msgs)
			// Only what the page walked past counts: a part of a group kept from further back does not end the history.
			if !uc.ClearedAt.IsZero() && slices.ContainsFunc(msgs, func(m *models.Message) bool { return m.ID >= oldest && !m.SentAt.After(uc.ClearedAt) }) {
				hasMore = false
			}
			msgs = visible
		}
		h.attachMessageState(ch.ID, session.UserID, msgs)
	}

	next := ""
	if hasMore && len(msgs) > 0 {
		next = apistd.EncodeCursor(msgCursorKind, oldest)
	}
	writeJSON(w, http.StatusOK, MessagePageResponse{Items: msgs, NextCursor: next})
}

// MentionIDsResponse lists message ids, newest first.
type MentionIDsResponse struct {
	Items []string `json:"items"`
}

// ListMentions godoc
//
//	@Summary     List the newest messages that mention you
//	@Description Returns the ids of up to `limit` of the newest messages of the channel that mention the caller (by name,
//	@Description `@everyone` or `@here`) and were sent by someone else, newest first. A client that shows an unread mention
//	@Description counter asks for as many ids as the counter says: those are the unread mentions, and it can jump to each
//	@Description of them. Only the channel's 5000 newest messages are searched.
//	@Description **Access:** Channel Member.
//	@Tags        messages
//	@Produce     json
//	@Security    BearerAuth
//	@Param       id    path  string true  "Channel ID"
//	@Param       limit query int    false "How many ids (1-50, default 50)"
//	@Success     200 {object} MentionIDsResponse
//	@Failure     400 {object} ErrorResponse
//	@Failure     401 {object} ErrorResponse
//	@Failure     404 {object} ErrorResponse
//	@Failure     429 {object} ErrorResponse
//	@Failure     500 {object} ErrorResponse
//	@Router      /api/channels/{id}/mentions [get]
func (h *Handler) ListMentions(w http.ResponseWriter, r *http.Request) {
	session := auth.SessionFromContext(r.Context())
	ch := ChannelFromContext(r.Context())
	limit := models.MaxMentionsPerMessage
	if raw := r.URL.Query().Get("limit"); raw != "" {
		n, err := strconv.Atoi(raw)
		if err != nil || n < 1 || n > models.MaxMentionsPerMessage {
			writeError(w, http.StatusBadRequest, apistd.ErrBadLimit.Error())
			return
		}
		limit = n
	}
	ids, err := h.Store.ListMentions(ch.ID, session.UserID, limit)
	if err != nil {
		writeInternal(w, "list mentions of channel "+ch.ID, err, "apiErrors.messages_load_failed")
		return
	}
	if ids == nil {
		ids = []string{}
	}
	writeJSON(w, http.StatusOK, MentionIDsResponse{Items: ids})
}
