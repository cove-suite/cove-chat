package store

import (
	"encoding/json"
	"errors"
	"math"
	"time"
	"unicode/utf8"

	"cove/backend/internal/db"
	"cove/backend/internal/models"
)

// Location limits, enforced by the server.
const (
	// MaxLocationAccuracyM is the largest accuracy radius (metres) a location may state.
	MaxLocationAccuracyM = 100000
	// MaxLocationName and MaxLocationAddress bound the text of a place, in characters.
	MaxLocationName    = 200
	MaxLocationAddress = 300
	// MaxLocationBodyBytes bounds a location body; a valid one is far smaller.
	MaxLocationBodyBytes = 4 << 10
)

// Live location errors, re-exported from the database for callers.
var (
	ErrNotLive       = db.ErrNotLive
	ErrLiveForbidden = db.ErrLiveForbidden
	ErrLiveEnded     = db.ErrLiveEnded
	// ErrLocationInvalid means a location body is malformed or out of range.
	ErrLocationInvalid = errors.New("store: invalid location")
)

// LocationBody is the decrypted body of a `location` message: `{v:1, lat, lng, acc?, name?, address?, live?:{until}}`.
type LocationBody struct {
	V       int           `json:"v"`
	Lat     *float64      `json:"lat"`
	Lng     *float64      `json:"lng"`
	Acc     float64       `json:"acc,omitempty"`
	Name    string        `json:"name,omitempty"`
	Address string        `json:"address,omitempty"`
	Live    *LocationLive `json:"live,omitempty"`
}

// LocationLive says a location is shared live until the given time.
type LocationLive struct {
	Until time.Time `json:"until"`
}

// ParseLocationBody decodes and checks a location body: latitude -90..90 and longitude -180..180 (finite), accuracy
// 0..100000 m, name at most 200 and address at most 300 characters, and, for a live location, an end time between one
// minute and eight hours after now.
func ParseLocationBody(plain []byte, now time.Time) (*LocationBody, error) {
	if len(plain) == 0 || len(plain) > MaxLocationBodyBytes {
		return nil, ErrLocationInvalid
	}
	var b LocationBody
	if err := json.Unmarshal(plain, &b); err != nil {
		return nil, ErrLocationInvalid
	}
	if b.V != 1 || b.Lat == nil || b.Lng == nil || !validLatLng(*b.Lat, *b.Lng) {
		return nil, ErrLocationInvalid
	}
	if math.IsNaN(b.Acc) || b.Acc < 0 || b.Acc > MaxLocationAccuracyM {
		return nil, ErrLocationInvalid
	}
	if utf8.RuneCountInString(b.Name) > MaxLocationName || utf8.RuneCountInString(b.Address) > MaxLocationAddress {
		return nil, ErrLocationInvalid
	}
	if b.Live != nil {
		until := b.Live.Until
		if until.Before(now.Add(models.MinLiveDuration)) || until.After(now.Add(models.MaxLiveDuration)) {
			return nil, ErrLocationInvalid
		}
	}
	return &b, nil
}

func validLatLng(lat, lng float64) bool {
	return !math.IsNaN(lat) && !math.IsInf(lat, 0) && !math.IsNaN(lng) && !math.IsInf(lng, 0) &&
		lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180
}

// ValidLatLng reports whether a latitude and longitude are finite and in range.
func ValidLatLng(lat, lng float64) bool { return validLatLng(lat, lng) }

// StartLiveLocation creates the side record of a new live location message.
func (s *Store) StartLiveLocation(channelID, messageID string, b *LocationBody) error {
	if b.Live == nil || b.Lat == nil || b.Lng == nil {
		return ErrNotLive
	}
	return s.db.StartLiveLocation(channelID, messageID, *b.Lat, *b.Lng, b.Acc, b.Live.Until, time.Now().UTC())
}

// UpdateLiveLocation records a new position of a live location on behalf of its sender (see db.UpdateLiveLocation).
func (s *Store) UpdateLiveLocation(channelID, messageID, actorID string, lat, lng, acc float64) (db.LiveUpdateResult, error) {
	return s.db.UpdateLiveLocation(channelID, messageID, actorID, lat, lng, acc, time.Now().UTC())
}

// StopLiveLocation ends a live location on behalf of its sender (see db.StopLiveLocation).
func (s *Store) StopLiveLocation(channelID, messageID, actorID string) (db.LiveStopResult, error) {
	return s.db.StopLiveLocation(channelID, messageID, actorID, time.Now().UTC())
}

// SweepLiveLocations ends the live locations that ran out, returning them (see db.SweepLiveLocations).
func (s *Store) SweepLiveLocations(limit int) ([]db.ExpiredLive, error) {
	return s.db.SweepLiveLocations(time.Now().UTC(), limit)
}

// AttachLive fills in the live state of the location messages among msgs (all of one channel).
func (s *Store) AttachLive(channelID string, msgs []*models.Message) error {
	return s.db.AttachLive(channelID, msgs, time.Now().UTC())
}
