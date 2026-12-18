package db

import (
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"cove/backend/internal/db/engine"
	"cove/backend/internal/models"
)

// A live location is a `location` message whose body says `live: {until}`. The message itself never changes (editing
// it would stamp edited_at and rewrite the record every few seconds); the moving position is a side record, the way
// poll votes are (polls.go):
//
//	loc:{channel_id}:{message_id}   {"lat":..,"lng":..,"acc":..,"at":..,"u":..,"e":..,"n":3}
//
// at is the time of the last accepted update, u the end time of the share, e when it ended early (stopped by the
// sender, or swept after u), n how many updates were accepted (the first update may follow the message at once, so
// the rate limit only applies from the second one). While a share runs it also has an index entry
//
//	lx:{until_unix_seconds, 12 digits}:{channel_id}:{message_id}
//
// so the sweep finds the expired ones by reading the start of the index instead of every record. Every change is one
// transaction that reads the record, so racing updates conflict and the engine retries them: the rate limit holds
// across the servers of a cluster.

const (
	prefixLoc      = "loc:"
	prefixLocIndex = "lx:"
)

var (
	// ErrNotLive means the message exists but is not a live location.
	ErrNotLive = errors.New("db: message is not a live location")
	// ErrLiveForbidden means the actor is not the sender of the live location.
	ErrLiveForbidden = errors.New("db: only the sender can update a live location")
	// ErrLiveEnded means the live location already ended.
	ErrLiveEnded = errors.New("db: live location has ended")
)

type locRecord struct {
	Lat     float64    `json:"lat"`
	Lng     float64    `json:"lng"`
	Acc     float64    `json:"acc,omitempty"`
	At      time.Time  `json:"at"`
	Until   time.Time  `json:"u"`
	EndedAt *time.Time `json:"e,omitempty"`
	N       int        `json:"n,omitempty"`
}

func locKey(channelID, messageID string) string { return prefixLoc + channelID + ":" + messageID }

func locIndexKey(until time.Time, channelID, messageID string) string {
	return fmt.Sprintf("%s%012d:%s:%s", prefixLocIndex, until.Unix(), channelID, messageID)
}

func (r *locRecord) ended(now time.Time) bool {
	return r.EndedAt != nil || !now.Before(r.Until)
}

func (r *locRecord) state(now time.Time) *models.LiveState {
	return &models.LiveState{Lat: r.Lat, Lng: r.Lng, Acc: r.Acc, UpdatedAt: r.At.UTC(), Until: r.Until.UTC(), Ended: r.ended(now)}
}

func loadLocRecord(txn engine.Txn, channelID, messageID string) (locRecord, error) {
	var rec locRecord
	val, err := txn.Get([]byte(locKey(channelID, messageID)))
	if err != nil {
		if errors.Is(err, engine.ErrNotFound) {
			return rec, ErrNotLive
		}
		return rec, err
	}
	return rec, json.Unmarshal(val, &rec)
}

func saveLocRecord(txn engine.Txn, channelID, messageID string, rec *locRecord) error {
	data, err := json.Marshal(rec)
	if err != nil {
		return err
	}
	return txn.Set([]byte(locKey(channelID, messageID)), data)
}

// StartLiveLocation creates the side record of a new live location message at its first position.
func (d *DB) StartLiveLocation(channelID, messageID string, lat, lng, acc float64, until, now time.Time) error {
	rec := locRecord{Lat: lat, Lng: lng, Acc: acc, At: now.UTC(), Until: until.UTC()}
	return d.eng.Update(func(txn engine.Txn) error {
		if err := saveLocRecord(txn, channelID, messageID, &rec); err != nil {
			return err
		}
		return txn.Set([]byte(locIndexKey(rec.Until, channelID, messageID)), []byte{1})
	})
}

// LiveUpdateResult is the outcome of UpdateLiveLocation.
type LiveUpdateResult struct {
	// Accepted is false when the update came sooner than models.LiveUpdateInterval after the last accepted one and
	// was dropped.
	Accepted bool
	State    *models.LiveState
}

// UpdateLiveLocation records a new position of a live location. Only the message's sender may; an ended share
// refuses (ErrLiveEnded); a message that is not a live location is ErrNotLive; one that does not exist ErrNotFound.
// An update within models.LiveUpdateInterval of the last accepted one is dropped without error.
func (d *DB) UpdateLiveLocation(channelID, messageID, actorID string, lat, lng, acc float64, now time.Time) (LiveUpdateResult, error) {
	var res LiveUpdateResult
	err := d.eng.Update(func(txn engine.Txn) error {
		res = LiveUpdateResult{}
		val, err := txn.Get([]byte(messageKey(channelID, messageID)))
		if err != nil {
			return err
		}
		var msg models.Message
		if err := json.Unmarshal(val, &msg); err != nil {
			return err
		}
		if msg.Type != models.MessageTypeLocation {
			return ErrNotLive
		}
		if msg.SenderID != actorID {
			return ErrLiveForbidden
		}
		rec, err := loadLocRecord(txn, channelID, messageID)
		if err != nil {
			return err
		}
		if rec.ended(now) {
			return ErrLiveEnded
		}
		if rec.N > 0 && now.Sub(rec.At) < models.LiveUpdateInterval {
			res.State = rec.state(now)
			return nil
		}
		rec.Lat, rec.Lng, rec.Acc, rec.At = lat, lng, acc, now.UTC()
		rec.N++
		res.Accepted = true
		res.State = rec.state(now)
		return saveLocRecord(txn, channelID, messageID, &rec)
	})
	if err != nil {
		return LiveUpdateResult{}, err
	}
	return res, nil
}

// LiveStopResult is the outcome of StopLiveLocation and SweepLiveLocations.
type LiveStopResult struct {
	// Changed is false when the share had already ended.
	Changed bool
	State   *models.LiveState
}

func endLive(txn engine.Txn, channelID, messageID string, rec *locRecord, at time.Time) error {
	t := at.UTC()
	rec.EndedAt = &t
	if err := saveLocRecord(txn, channelID, messageID, rec); err != nil {
		return err
	}
	return txn.Delete([]byte(locIndexKey(rec.Until, channelID, messageID)))
}

// StopLiveLocation ends a live location on its sender's request. Stopping one that already ended changes nothing.
func (d *DB) StopLiveLocation(channelID, messageID, actorID string, now time.Time) (LiveStopResult, error) {
	var res LiveStopResult
	err := d.eng.Update(func(txn engine.Txn) error {
		res = LiveStopResult{}
		val, err := txn.Get([]byte(messageKey(channelID, messageID)))
		if err != nil {
			return err
		}
		var msg models.Message
		if err := json.Unmarshal(val, &msg); err != nil {
			return err
		}
		if msg.Type != models.MessageTypeLocation {
			return ErrNotLive
		}
		if msg.SenderID != actorID {
			return ErrLiveForbidden
		}
		rec, err := loadLocRecord(txn, channelID, messageID)
		if err != nil {
			return err
		}
		if rec.EndedAt != nil {
			res.State = rec.state(now)
			return nil
		}
		if rec.ended(now) {
			// Past its end time but not swept yet: it counts as ended at its end time, which is what clients show.
			res.State = rec.state(now)
			return endLive(txn, channelID, messageID, &rec, rec.Until)
		}
		res.Changed = true
		if err := endLive(txn, channelID, messageID, &rec, now); err != nil {
			return err
		}
		res.State = rec.state(now)
		return nil
	})
	if err != nil {
		return LiveStopResult{}, err
	}
	return res, nil
}

// ExpiredLive is one live location the sweep ended.
type ExpiredLive struct {
	ChannelID, MessageID string
	State                *models.LiveState
}

// SweepLiveLocations ends every live location whose end time has passed and returns them, so the caller can tell the
// chats. At most limit are ended per call. In a cluster each is returned to exactly one caller (the one whose
// transaction ended it).
func (d *DB) SweepLiveLocations(now time.Time, limit int) ([]ExpiredLive, error) {
	type ref struct{ key, ch, msg string }
	var due []ref
	last := fmt.Sprintf("%s%012d:", prefixLocIndex, now.Unix()+1)
	err := d.eng.Scan([]byte(prefixLocIndex), engine.ScanOpts{KeysOnly: true}, func(k, _ []byte) error {
		if string(k) >= last || len(due) >= limit {
			return engine.ErrStopScan
		}
		parts := strings.SplitN(strings.TrimPrefix(string(k), prefixLocIndex), ":", 3)
		if len(parts) == 3 {
			due = append(due, ref{string(k), parts[1], parts[2]})
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	var out []ExpiredLive
	for _, r := range due {
		var ended *ExpiredLive
		err := d.eng.Update(func(txn engine.Txn) error {
			ended = nil
			rec, err := loadLocRecord(txn, r.ch, r.msg)
			switch {
			case errors.Is(err, ErrNotLive):
				return txn.Delete([]byte(r.key)) // the message was deleted
			case err != nil:
				return err
			}
			if rec.EndedAt != nil || now.Before(rec.Until) {
				return txn.Delete([]byte(r.key))
			}
			if err := endLive(txn, r.ch, r.msg, &rec, rec.Until); err != nil {
				return err
			}
			ended = &ExpiredLive{ChannelID: r.ch, MessageID: r.msg, State: rec.state(now)}
			return nil
		})
		if err != nil {
			return out, err
		}
		if ended != nil {
			out = append(out, *ended)
		}
	}
	return out, nil
}

// AttachLive fills in LiveState of the live location messages among msgs, all of one channel.
func (d *DB) AttachLive(channelID string, msgs []*models.Message, now time.Time) error {
	oldest, newest := "", ""
	for _, m := range msgs {
		if m.Type != models.MessageTypeLocation {
			continue
		}
		if oldest == "" || m.ID < oldest {
			oldest = m.ID
		}
		if m.ID > newest {
			newest = m.ID
		}
	}
	if oldest == "" {
		return nil
	}
	recs := make(map[string]locRecord)
	prefix := locKey(channelID, "")
	last := locKey(channelID, newest)
	err := d.eng.Scan([]byte(prefix), engine.ScanOpts{From: []byte(locKey(channelID, oldest))}, func(k, v []byte) error {
		if string(k) > last {
			return engine.ErrStopScan
		}
		var rec locRecord
		if err := json.Unmarshal(v, &rec); err != nil {
			return fmt.Errorf("db: live location %s: %w", k, err)
		}
		recs[strings.TrimPrefix(string(k), prefix)] = rec
		return nil
	})
	if err != nil {
		return err
	}
	for _, m := range msgs {
		if m.Type != models.MessageTypeLocation {
			continue
		}
		if rec, ok := recs[m.ID]; ok {
			m.LiveState = rec.state(now)
		}
	}
	return nil
}

// GetLiveState returns the live state of one location message, or ErrNotLive when it is a plain location.
func (d *DB) GetLiveState(channelID, messageID string, now time.Time) (*models.LiveState, error) {
	msg, err := d.GetMessage(channelID, messageID)
	if err != nil {
		return nil, err
	}
	if err := d.AttachLive(channelID, []*models.Message{msg}, now); err != nil {
		return nil, err
	}
	if msg.LiveState == nil {
		return nil, ErrNotLive
	}
	return msg.LiveState, nil
}

// deleteLocTxn removes the live-location record and index entry of a deleted message.
func deleteLocTxn(txn engine.Txn, channelID, messageID string) error {
	rec, err := loadLocRecord(txn, channelID, messageID)
	switch {
	case errors.Is(err, ErrNotLive):
		return nil
	case err != nil:
		return err
	}
	if err := txn.Delete([]byte(locIndexKey(rec.Until, channelID, messageID))); err != nil {
		return err
	}
	return txn.Delete([]byte(locKey(channelID, messageID)))
}
