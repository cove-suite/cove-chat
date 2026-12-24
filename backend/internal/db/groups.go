package db

import (
	"encoding/binary"
	"encoding/json"
	"errors"
	"slices"
	"strings"
	"time"

	"cove/backend/internal/db/engine"
	"cove/backend/internal/models"
)

// Message groups (models/groups.go). Beside the messages:
//
//	grp:{channel}:{group}                 groupRecord: whose it is, when it began, which message holds each position
//	grps:{sender}:{group}                 the channel, so one sender cannot use an id in two chats
//	grpn:{channel}:{group}:{kind}:{user}  when the member was last told of the group (a mention, a push)
//
// Every check and write is one transaction, so the servers of a cluster cannot disagree.
const (
	prefixGroup       = "grp:"
	prefixGroupSender = "grps:"
	prefixGroupNotice = "grpn:"
)

// Kinds of notice a member gets once per group.
const (
	groupNoticeMention = "m"
	GroupNoticePush    = "p"
)

// Why a part was not stored.
var (
	ErrGroupOwner    = errors.New("db: group belongs to another sender or chat")
	ErrGroupPosition = errors.New("db: group position is already used")
	ErrGroupClosed   = errors.New("db: group is too old to add to")
)

type groupRecord struct {
	Sender string    `json:"sender"`
	First  time.Time `json:"first"`
	// Parts holds the message id of each position. A deleted part keeps its position used.
	Parts [models.MaxGroupSize]string `json:"parts"`
}

func groupKey(channelID, groupID string) string    { return prefixGroup + channelID + ":" + groupID }
func groupSenderKey(sender, groupID string) string { return prefixGroupSender + sender + ":" + groupID }
func groupNoticeKey(channelID, groupID, kind, userID string) string {
	return prefixGroupNotice + channelID + ":" + groupID + ":" + kind + ":" + userID
}

func txnGroup(r engine.Reader, channelID, groupID string) (*groupRecord, error) {
	val, err := r.Get([]byte(groupKey(channelID, groupID)))
	if errors.Is(err, engine.ErrNotFound) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	var g groupRecord
	if err := json.Unmarshal(val, &g); err != nil {
		return nil, err
	}
	return &g, nil
}

// SetGroupMessage stores one part of a group (msg.GroupID, GroupPos and GroupSize are set and valid). slow is the
// slow mode interval that applies to the sender, 0 for none: only the part that begins a group takes a turn, and
// when the member has to wait nothing is stored and wait says how long.
func (d *DB) SetGroupMessage(msg *models.Message, slow time.Duration) (wait time.Duration, err error) {
	data, err := json.Marshal(msg)
	if err != nil {
		return 0, err
	}
	err = d.eng.Update(func(txn engine.Txn) error {
		wait = 0
		g, err := txnGroup(txn, msg.ChannelID, msg.GroupID)
		if err != nil {
			return err
		}
		if g == nil {
			own := []byte(groupSenderKey(msg.SenderID, msg.GroupID))
			switch ch, err := txn.Get(own); {
			case err == nil && string(ch) != msg.ChannelID:
				return ErrGroupOwner
			case err != nil && !errors.Is(err, engine.ErrNotFound):
				return err
			}
			if slow > 0 {
				wait, _, err = takeSlowMode(txn, []byte(slowModeKey(msg.ChannelID, msg.SenderID)), msg.SentAt, slow)
				if err != nil || wait > 0 {
					return err
				}
			}
			if err := txn.Set(own, []byte(msg.ChannelID)); err != nil {
				return err
			}
			g = &groupRecord{Sender: msg.SenderID, First: msg.SentAt}
		}
		switch {
		case g.Sender != msg.SenderID:
			return ErrGroupOwner
		case g.Parts[*msg.GroupPos] != "":
			return ErrGroupPosition
		case msg.SentAt.Sub(g.First) > models.GroupWindow:
			return ErrGroupClosed
		}
		g.Parts[*msg.GroupPos] = msg.ID
		rec, err := json.Marshal(g)
		if err != nil {
			return err
		}
		if err := txn.Set([]byte(groupKey(msg.ChannelID, msg.GroupID)), rec); err != nil {
			return err
		}
		return txn.Set([]byte(messageKey(msg.ChannelID, msg.ID)), data)
	})
	return wait, err
}

// GroupMessages returns the parts of a group that still exist, lowest position first (the first one is the anchor).
func (d *DB) GroupMessages(channelID, groupID string) ([]*models.Message, error) {
	var out []*models.Message
	err := d.eng.View(func(r engine.Reader) error {
		out = out[:0]
		g, err := txnGroup(r, channelID, groupID)
		if err != nil || g == nil {
			return err
		}
		for _, id := range g.Parts {
			if id == "" {
				continue
			}
			val, err := r.Get([]byte(messageKey(channelID, id)))
			if errors.Is(err, engine.ErrNotFound) {
				continue
			}
			if err != nil {
				return err
			}
			var m models.Message
			if err := json.Unmarshal(val, &m); err != nil {
				return err
			}
			out = append(out, &m)
		}
		return nil
	})
	return out, err
}

// forgetGroupTxn runs when a part is deleted: the record goes with the last part, unless parts may still arrive.
func forgetGroupTxn(txn engine.Txn, channelID, messageID string, now time.Time) error {
	val, err := txn.Get([]byte(messageKey(channelID, messageID)))
	if errors.Is(err, engine.ErrNotFound) {
		return nil
	}
	if err != nil {
		return err
	}
	var m models.Message
	if json.Unmarshal(val, &m) != nil || m.GroupID == "" {
		return nil
	}
	g, err := txnGroup(txn, channelID, m.GroupID)
	if err != nil || g == nil || now.Sub(g.First) <= models.GroupWindow {
		return err
	}
	for _, id := range g.Parts {
		if id == "" || id == messageID {
			continue
		}
		if _, err := txn.Get([]byte(messageKey(channelID, id))); !errors.Is(err, engine.ErrNotFound) {
			return err // one is left, or the read failed
		}
	}
	if err := txn.Delete([]byte(groupSenderKey(g.Sender, m.GroupID))); err != nil {
		return err
	}
	return txn.Delete([]byte(groupKey(channelID, m.GroupID)))
}

// claimGroupNotice records that the member is told of the group by a part sent at sentAt, and reports false when they
// already were and have not read the chat since: a group is one mention and one push.
func claimGroupNotice(txn engine.Txn, channelID, groupID, kind, userID string, sentAt, lastReadAt time.Time) (bool, error) {
	key := []byte(groupNoticeKey(channelID, groupID, kind, userID))
	val, err := txn.Get(key)
	switch {
	case err == nil && len(val) == 8:
		if time.Unix(0, int64(binary.BigEndian.Uint64(val))).After(lastReadAt) {
			return false, nil
		}
	case err != nil && !errors.Is(err, engine.ErrNotFound):
		return false, err
	}
	return true, txn.Set(key, binary.BigEndian.AppendUint64(nil, uint64(sentAt.UnixNano())))
}

// ClaimGroupNotice is claimGroupNotice in a transaction of its own.
func (d *DB) ClaimGroupNotice(channelID, groupID, kind, userID string, sentAt, lastReadAt time.Time) (first bool, err error) {
	err = d.eng.Update(func(txn engine.Txn) error {
		first, err = claimGroupNotice(txn, channelID, groupID, kind, userID, sentAt, lastReadAt)
		return err
	})
	return first, err
}

// SweepGroups drops what is left of groups that nothing can be added to any more: their notices, and the records of
// those whose parts were all deleted before the group closed.
func (d *DB) SweepGroups(now time.Time) error {
	var old [][]byte
	if err := d.eng.Scan([]byte(prefixGroupNotice), engine.ScanOpts{}, func(k, v []byte) error {
		if len(v) != 8 || now.Sub(time.Unix(0, int64(binary.BigEndian.Uint64(v)))) > 2*models.GroupWindow {
			old = append(old, k)
		}
		return nil
	}); err != nil {
		return err
	}
	closed := map[string]groupRecord{}
	if err := d.eng.Scan([]byte(prefixGroup), engine.ScanOpts{}, func(k, v []byte) error {
		var g groupRecord
		if json.Unmarshal(v, &g) == nil && now.Sub(g.First) > models.GroupWindow {
			closed[string(k)] = g
		}
		return nil
	}); err != nil {
		return err
	}
	for key, g := range closed {
		channelID, groupID, _ := strings.Cut(strings.TrimPrefix(key, prefixGroup), ":")
		empty := true
		for _, id := range g.Parts {
			if id == "" || !empty {
				continue
			}
			_, err := d.eng.Get([]byte(messageKey(channelID, id)))
			if err != nil && !errors.Is(err, engine.ErrNotFound) {
				return err
			}
			empty = err != nil
		}
		if empty {
			old = append(old, []byte(key), []byte(groupSenderKey(g.Sender, groupID)))
		}
	}
	return d.deleteKeys(old)
}

// DeleteUserGroups drops what is kept under the person's name about the groups they sent. The groups stay, as their
// messages do.
func (d *DB) DeleteUserGroups(userID string) error {
	var keys [][]byte
	if err := d.eng.Scan([]byte(groupSenderKey(userID, "")), engine.ScanOpts{KeysOnly: true}, func(k, _ []byte) error {
		keys = append(keys, k)
		return nil
	}); err != nil {
		return err
	}
	return d.deleteKeys(keys)
}

func (d *DB) deleteKeys(keys [][]byte) error {
	for batch := range slices.Chunk(keys, deleteBatch) {
		if err := d.eng.Update(func(txn engine.Txn) error {
			for _, k := range batch {
				if err := txn.Delete(k); err != nil {
					return err
				}
			}
			return nil
		}); err != nil {
			return err
		}
	}
	return nil
}

// channelGroupKeys lists every group key of a channel, for its deletion.
func (d *DB) channelGroupKeys(channelID string) ([][]byte, error) {
	var keys [][]byte
	prefix := groupKey(channelID, "")
	if err := d.eng.Scan([]byte(prefix), engine.ScanOpts{}, func(k, v []byte) error {
		keys = append(keys, k)
		var g groupRecord
		if json.Unmarshal(v, &g) == nil {
			keys = append(keys, []byte(groupSenderKey(g.Sender, strings.TrimPrefix(string(k), prefix))))
		}
		return nil
	}); err != nil {
		return nil, err
	}
	err := d.eng.Scan([]byte(prefixGroupNotice+channelID+":"), engine.ScanOpts{KeysOnly: true}, func(k, _ []byte) error {
		keys = append(keys, k)
		return nil
	})
	return keys, err
}

// ListMessagePage is ListMessages for a page of history: it never cuts a group. next is the id to list before for the
// older page and more says whether there is one. A page is made longer by the parts it would be missing. Parts that
// lie apart from the rest (others wrote in between, or one was retried) are returned with each page that holds a
// part of their group, so a reader merges pages by id.
func (d *DB) ListMessagePage(channelID, before string, limit int) (msgs []*models.Message, next string, more bool, err error) {
	rows, err := d.ListMessages(channelID, before, limit+1) // the extra row says whether an older page exists
	if err != nil || len(rows) == 0 || limit <= 0 {
		return nil, "", false, err
	}
	var older *models.Message
	if len(rows) > limit {
		rows, older = rows[:limit], rows[limit]
	}
	groups := map[string]bool{}
	have := map[string]bool{}
	for _, m := range rows {
		have[m.ID] = true
		if m.GroupID != "" {
			groups[m.GroupID] = true
		}
	}
	// The parts that follow on directly belong to this page, and the next one starts after them.
	for n := len(groups) * models.MaxGroupSize; older != nil && groups[older.GroupID] && n > 0; n-- {
		rows = append(rows, older)
		have[older.ID] = true
		after, err := d.ListMessages(channelID, older.ID, 1)
		if err != nil {
			return nil, "", false, err
		}
		older = nil
		if len(after) > 0 {
			older = after[0]
		}
	}
	next, more = rows[len(rows)-1].ID, older != nil
	added := false
	for id := range groups {
		parts, err := d.GroupMessages(channelID, id)
		if err != nil {
			return nil, "", false, err
		}
		for _, p := range parts {
			if !have[p.ID] {
				rows, added = append(rows, p), true
			}
		}
	}
	if added {
		slices.SortFunc(rows, func(a, b *models.Message) int { return strings.Compare(b.ID, a.ID) })
	}
	return rows, next, more, nil
}
