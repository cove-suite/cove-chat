package calls

import (
	"errors"
	"time"

	"cove/backend/internal/models"
)

// The open room is a call with a fixed id that is not a channel: no messages, no member list, no invite. Who may be in
// it is decided here, and the call engines ask through ServerRoomMembership.

const (
	// ServerRoomID is the call id of the open room.
	ServerRoomID = "server-room"
	// ServerRoomBan is how long someone removed from the room cannot come back.
	ServerRoomBan = 5 * time.Minute
)

// Members is what the call engines ask about a channel.
type Members interface {
	GetUserChannel(userID, channelID string) (*models.UserChannel, error)
}

// ServerRoomAccounts is what the open room needs to know about a person. *store.Store implements it.
type ServerRoomAccounts interface {
	GetUser(id string) (*models.User, error)
	ServerRoomBanned(userID string, now time.Time) (bool, error)
}

// MayUseServerRoom reports whether an account of this kind may be in the open room: a person of this server whose
// account exists. Bots, the system account and people of other servers may not.
func MayUseServerRoom(u *models.User) bool {
	return u != nil && !u.IsBot() && !u.IsSystem && !u.IsRemote() && u.Status != "deleted"
}

var errNoServerRoom = errors.New("calls: not allowed in the open room")

// ServerRoomMembership answers for the open room and passes every other id on.
type ServerRoomMembership struct {
	Members
	Accounts ServerRoomAccounts
	// Settings returns whether the room is on and how many people it holds, read on every question.
	Settings func() (on bool, limit int)
}

// GetUserChannel stands for membership: the engines ask it at every join and signal.
func (m ServerRoomMembership) GetUserChannel(userID, channelID string) (*models.UserChannel, error) {
	if channelID != ServerRoomID {
		return m.Members.GetUserChannel(userID, channelID)
	}
	if on, _ := m.Settings(); !on {
		return nil, errNoServerRoom
	}
	u, err := m.Accounts.GetUser(userID)
	if err != nil {
		return nil, err
	}
	if !MayUseServerRoom(u) {
		return nil, errNoServerRoom
	}
	if banned, err := m.Accounts.ServerRoomBanned(userID, time.Now()); err != nil || banned {
		return nil, errors.Join(errNoServerRoom, err)
	}
	return &models.UserChannel{UserID: userID, ChannelID: channelID, Status: models.StatusActive}, nil
}

// RoomLimit gives the open room its own limit of people.
func (m ServerRoomMembership) RoomLimit(channelID string) (int, bool) {
	if channelID != ServerRoomID {
		return 0, false
	}
	_, limit := m.Settings()
	return limit, true
}
