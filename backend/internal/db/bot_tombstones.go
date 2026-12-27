package db

import (
	"encoding/json"
	"errors"
	"strings"
	"time"

	"cove/backend/internal/db/engine"
	"cove/backend/internal/models"
)

// DeletedAccountName and DeletedAccountStatus are what an anonymized record of a deleted account reads as.
const (
	DeletedAccountName   = "Deleted Account"
	DeletedAccountStatus = "deleted"
)

// HasMembershipRow reports whether the user has a membership record in any channel, of any status.
func (d *DB) HasMembershipRow(userID string) (bool, error) {
	return d.HasPrefix(prefixUserChannel + userID + ":")
}

// keyBotDMTombstones marks that RepairDeletedBotDMs has run.
const keyBotDMTombstones = "srv:bot_dm_tombstones_v1"

// RepairDeletedBotDMs runs once per server, at start-up. Deleting a bot used to remove its account and its membership
// of every direct chat, which left the person alone in an unnamed channel that clients show as a one-person group. It
// finds those channels (unnamed, no kind, not federated, exactly one membership record, and messages from exactly one
// sender that has no account) and puts back an anonymized account and its membership, so the channel is a direct
// chat with a deleted account again. It deletes nothing and returns how many chats it repaired.
//
// Only keys are read to find candidates, and only the messages of candidates are looked at (never decrypted). The
// caller runs it under the cluster's start-up lock; each chat is repaired in one transaction, so an interrupted run
// can simply be repeated.
func (d *DB) RepairDeletedBotDMs() (int, error) {
	var done bool
	if err := d.GetKey(keyBotDMTombstones, &done); err == nil && done {
		return 0, nil
	} else if err != nil && !errors.Is(err, ErrNotFound) {
		return 0, err
	}
	// The one member of each channel that has a single membership record ("" once it has a second).
	only := map[string]string{}
	err := d.eng.Scan([]byte(prefixUserChannel), engine.ScanOpts{KeysOnly: true}, func(k, _ []byte) error {
		uid, cid, ok := cutLast(strings.TrimPrefix(string(k), prefixUserChannel))
		if !ok {
			return nil
		}
		if _, seen := only[cid]; seen {
			uid = ""
		}
		only[cid] = uid
		return nil
	})
	if err != nil {
		return 0, err
	}
	n := 0
	for cid, uid := range only {
		if uid == "" {
			continue
		}
		repaired, err := d.repairDeletedBotDM(cid, uid)
		if err != nil {
			return n, err
		}
		if repaired {
			n++
		}
	}
	return n, d.SetKey(keyBotDMTombstones, true)
}

// cutLast splits "{user_id}:{channel_id}" at the last colon (a user id may hold one, a channel id does not).
func cutLast(s string) (before, after string, ok bool) {
	i := strings.LastIndexByte(s, ':')
	if i <= 0 || i == len(s)-1 {
		return "", "", false
	}
	return s[:i], s[i+1:], true
}

// gone reports whether the account has no record, or only the anonymized one of a deleted bot (which an earlier,
// interrupted or partial repair may have written).
func (d *DB) gone(userID string) (bool, error) {
	u, err := d.GetUser(userID)
	switch {
	case errors.Is(err, ErrNotFound):
		return true, nil
	case err != nil:
		return false, err
	}
	return u.IsBot() && u.Status == DeletedAccountStatus, nil
}

func (d *DB) repairDeletedBotDM(channelID, memberID string) (bool, error) {
	ch, err := d.GetChannel(channelID)
	if errors.Is(err, ErrNotFound) {
		return false, nil
	} else if err != nil {
		return false, err
	}
	if strings.TrimSpace(ch.Name) != "" || ch.Kind != "" || ch.IsFederated() {
		return false, nil
	}
	member, err := d.GetUser(memberID)
	if errors.Is(err, ErrNotFound) {
		return false, nil
	} else if err != nil {
		return false, err
	}
	senders := map[string]bool{}
	prefix := prefixMessage + channelID + ":"
	err = d.eng.Scan([]byte(prefix), engine.ScanOpts{}, func(_, v []byte) error {
		var m struct {
			SenderID string `json:"sender_id"`
		}
		if err := json.Unmarshal(v, &m); err != nil {
			return nil // an unreadable record says nothing about who was here
		}
		if m.SenderID != "" && m.SenderID != memberID {
			senders[m.SenderID] = true
		}
		return nil
	})
	if err != nil {
		return false, err
	}
	botID := ""
	for id := range senders {
		isGone, err := d.gone(id)
		if err != nil {
			return false, err
		}
		if !isGone {
			continue
		}
		if botID != "" {
			return false, nil // more than one unknown sender: not a direct chat
		}
		botID = id
	}
	if botID == "" {
		return false, nil
	}
	tomb := &models.User{
		ID: botID, Username: DeletedAccountName, Status: DeletedAccountStatus, Kind: models.UserKindBot,
		Domain: member.Domain, CreatedAt: ch.CreatedAt,
	}
	joined := ch.CreatedAt
	if joined.IsZero() {
		joined = time.Now().UTC()
	}
	uc := &models.UserChannel{
		UserID: botID, ChannelID: channelID, Role: models.RoleMember, Status: models.StatusActive, JoinedAt: joined,
	}
	userData, err := json.Marshal(tomb)
	if err != nil {
		return false, err
	}
	ucData, err := json.Marshal(uc)
	if err != nil {
		return false, err
	}
	err = d.eng.Update(func(txn engine.Txn) error {
		if err := txn.Set([]byte(userKey(botID)), userData); err != nil {
			return err
		}
		if err := txn.Set([]byte(ucKey(botID, channelID)), ucData); err != nil {
			return err
		}
		return indexMember(txn, uc)
	})
	return err == nil, err
}
