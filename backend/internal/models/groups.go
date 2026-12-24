package models

import "time"

// A group is several file messages sent together ("message_groups"). Each stays a normal message and carries
// group_id, group_pos and group_size. The server cannot see the files, so it checks only the three fields, that a
// group belongs to one sender and one chat, that a position is used once and that parts arrive within GroupWindow.
const (
	MinGroupSize = 2
	MaxGroupSize = 10
	GroupWindow  = time.Hour
)

// ValidGroup reports whether the three fields of a grouped message are all there and in range. pos is not compared
// with size: size is how many were sent together, which is fewer than the positions used when one failed.
func ValidGroup(id string, pos *int, size int) bool {
	if len(id) < 8 || len(id) > 64 || pos == nil || *pos < 0 || *pos >= MaxGroupSize || size < MinGroupSize || size > MaxGroupSize {
		return false
	}
	for _, r := range id {
		if !(r >= 'a' && r <= 'z' || r >= 'A' && r <= 'Z' || r >= '0' && r <= '9' || r == '_' || r == '-') {
			return false
		}
	}
	return true
}
