package ws

import (
	"errors"

	"cove/backend/internal/db"
)

// Why a part of a group was refused: the `code` of the message_error event. Nothing is stored.
const (
	groupErrInvalid  = "group_invalid"        // the three fields are incomplete or out of range, or not on a file
	groupErrOwner    = "group_conflict"       // the id is another sender's, or used in another chat
	groupErrPosition = "group_position_taken" // the position is already used: a retry of a part that did arrive
	groupErrClosed   = "group_closed"         // the group is more than an hour old
)

var groupErrorTexts = map[string]string{
	groupErrInvalid:  "a group needs group_id, group_pos and group_size on a file message",
	groupErrOwner:    "this group id is already in use",
	groupErrPosition: "this position of the group is already used",
	groupErrClosed:   "this group can no longer be added to",
}

func groupErrorCode(err error) string {
	switch {
	case errors.Is(err, db.ErrGroupOwner):
		return groupErrOwner
	case errors.Is(err, db.ErrGroupPosition):
		return groupErrPosition
	case errors.Is(err, db.ErrGroupClosed):
		return groupErrClosed
	}
	return ""
}

func groupRejection(code string, body chatMessageBody) *messageRejection {
	return &messageRejection{Code: code, Err: groupErrorTexts[code], GroupID: body.GroupID, GroupPos: body.GroupPos}
}
