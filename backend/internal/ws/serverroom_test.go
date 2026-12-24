package ws

import "testing"

type unlistedRoom struct {
	RTCSignalHandler
	removed []string
}

func (r *unlistedRoom) ActiveRooms() map[string][]string { return nil }

func (r *unlistedRoom) RemoveUserFromChannel(userID, _ string) { r.removed = append(r.removed, userID) }

// Someone whose join is under way is not listed yet and must still be taken out.
func TestRemoveFromServerRoom_NotListedYet(t *testing.T) {
	t.Parallel()
	rtc := &unlistedRoom{}
	h := &Hub{rtc: rtc}
	h.RemoveFromServerRoom("u1", ServerRoomRemoved)
	if len(rtc.removed) != 1 {
		t.Fatal("the engine was not told")
	}
}
