package db

import (
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"

	"cove/backend/internal/db/engine"
	"cove/backend/internal/models"
)

// Emergency contacts and SOS. Everything here is a side record of the `sos` message type, kept under its own keys so it
// works on every engine (one transaction per change, the same as polls and live locations):
//
//	ec:{owner}:{contact}   {"s":"waiting|accepted","at":..,"ch":..,"m":..}   owner asked contact (ch/m: the request line in their DM)
//	ei:{contact}:{owner}   1                                                  the same, indexed by who was asked
//	sos:{id}               the SOS itself (status, last position, who is on the way, the messages it was posted in)
//	sosa:{user}            id of the SOS the user has running (one at a time)
//	sosx:{expires, 12 digits}:{id}   index of the running ones, so the sweep reads only the expired
//	sosm:{channel}:{message}         what an sos message stands for (an SOS, or a contact request)
//
// Positions and notes are never logged. A note is not stored here at all: it lives only in the encrypted message body.

const (
	prefixEC       = "ec:"
	prefixECInbox  = "ei:"
	prefixSOS      = "sos:"
	prefixSOSOwner = "sosa:"
	prefixSOSIndex = "sosx:"
	prefixSOSMsg   = "sosm:"
)

// Errors of emergency contacts and SOS.
var (
	// ErrECLimit means the owner already asked the most people allowed.
	ErrECLimit = errors.New("db: emergency contact limit reached")
	// ErrSOSForbidden means the actor does not own the SOS.
	ErrSOSForbidden = errors.New("db: only the person who sent the SOS can do that")
	// ErrSOSEnded means the SOS is not active any more.
	ErrSOSEnded = errors.New("db: SOS is not active")
	// ErrSOSMaxDuration means the SOS already runs for the longest time allowed.
	ErrSOSMaxDuration = errors.New("db: SOS already runs for the longest time allowed")
)

type ecRecord struct {
	Status string    `json:"s"`
	At     time.Time `json:"at"`
	Ch     string    `json:"ch,omitempty"`
	Msg    string    `json:"m,omitempty"`
}

// ECEntry is one emergency contact link: Owner asked Contact.
type ECEntry struct {
	Owner, Contact string
	Status         string
	At             time.Time
	// Channel and Message are the request line in the DM (empty when none was posted).
	Channel, Message string
}

func ecKey(owner, contact string) string      { return prefixEC + owner + ":" + contact }
func ecInboxKey(contact, owner string) string { return prefixECInbox + contact + ":" + owner }

func entryOf(owner, contact string, r *ecRecord) ECEntry {
	return ECEntry{Owner: owner, Contact: contact, Status: r.Status, At: r.At, Channel: r.Ch, Message: r.Msg}
}

func loadEC(txn engine.Reader, owner, contact string) (*ecRecord, error) {
	val, err := txn.Get([]byte(ecKey(owner, contact)))
	if err != nil {
		return nil, err
	}
	var r ecRecord
	if err := json.Unmarshal(val, &r); err != nil {
		return nil, err
	}
	return &r, nil
}

func saveEC(txn engine.Txn, owner, contact string, r *ecRecord) error {
	data, err := json.Marshal(r)
	if err != nil {
		return err
	}
	if err := txn.Set([]byte(ecKey(owner, contact)), data); err != nil {
		return err
	}
	return txn.Set([]byte(ecInboxKey(contact, owner)), []byte{1})
}

func deleteECTxn(txn engine.Txn, owner, contact string) error {
	if err := txn.Delete([]byte(ecKey(owner, contact))); err != nil {
		return err
	}
	return txn.Delete([]byte(ecInboxKey(contact, owner)))
}

// AskEmergencyContact records that owner asked contact to be their emergency contact (status waiting). Asking someone
// who already is asked or accepted changes nothing and returns the existing link (created false). The owner can ask at
// most models.MaxEmergencyContacts people; more is ErrECLimit. The caller has checked who may be asked.
func (d *DB) AskEmergencyContact(owner, contact string, now time.Time) (e ECEntry, created bool, err error) {
	err = d.eng.Update(func(txn engine.Txn) error {
		created = false
		if r, err := loadEC(txn, owner, contact); err == nil {
			e = entryOf(owner, contact, r)
			return nil
		} else if !errors.Is(err, engine.ErrNotFound) {
			return err
		}
		n := 0
		if err := txn.Scan([]byte(prefixEC+owner+":"), engine.ScanOpts{KeysOnly: true}, func(_, _ []byte) error { n++; return nil }); err != nil {
			return err
		}
		if n >= models.MaxEmergencyContacts {
			return ErrECLimit
		}
		r := &ecRecord{Status: models.ECWaiting, At: now.UTC()}
		created = true
		e = entryOf(owner, contact, r)
		return saveEC(txn, owner, contact, r)
	})
	return e, created && err == nil, err
}

// SetECRequestMessage remembers the request line posted in the DM, so its card can show the current state and an older
// line of an earlier request reads as closed.
func (d *DB) SetECRequestMessage(owner, contact, channelID, messageID string) error {
	return d.eng.Update(func(txn engine.Txn) error {
		r, err := loadEC(txn, owner, contact)
		if err != nil {
			if errors.Is(err, engine.ErrNotFound) {
				return nil // the request was declined or removed meanwhile
			}
			return err
		}
		r.Ch, r.Msg = channelID, messageID
		if err := saveEC(txn, owner, contact, r); err != nil {
			return err
		}
		return setSOSPointer(txn, channelID, messageID, sosPointer{Kind: "r", Owner: owner, Contact: contact})
	})
}

// AcceptEmergencyContact turns a waiting request into an accepted one. Accepting twice changes nothing (changed
// false); a request that does not exist is ErrNotFound.
func (d *DB) AcceptEmergencyContact(owner, contact string) (e ECEntry, changed bool, err error) {
	err = d.eng.Update(func(txn engine.Txn) error {
		changed = false
		r, err := loadEC(txn, owner, contact)
		if err != nil {
			return err
		}
		if r.Status == models.ECWaiting {
			r.Status = models.ECAccepted
			changed = true
			if err := saveEC(txn, owner, contact, r); err != nil {
				return err
			}
		}
		e = entryOf(owner, contact, r)
		return nil
	})
	return e, changed && err == nil, err
}

// DeleteEmergencyContact removes the link owner -> contact (declined, removed, or stopped). It returns the link as it
// was; found is false when there was none.
func (d *DB) DeleteEmergencyContact(owner, contact string) (prev ECEntry, found bool, err error) {
	err = d.eng.Update(func(txn engine.Txn) error {
		found = false
		r, err := loadEC(txn, owner, contact)
		if errors.Is(err, engine.ErrNotFound) {
			return nil
		}
		if err != nil {
			return err
		}
		found, prev = true, entryOf(owner, contact, r)
		return deleteECTxn(txn, owner, contact)
	})
	return prev, found && err == nil, err
}

// GetEmergencyContact returns the link owner -> contact, or ErrNotFound.
func (d *DB) GetEmergencyContact(owner, contact string) (ECEntry, error) {
	var e ECEntry
	err := d.eng.View(func(r engine.Reader) error {
		rec, err := loadEC(r, owner, contact)
		if err != nil {
			return err
		}
		e = entryOf(owner, contact, rec)
		return nil
	})
	return e, err
}

// IsEmergencyContact reports whether contact accepted being owner's emergency contact.
func (d *DB) IsEmergencyContact(owner, contact string) bool {
	e, err := d.GetEmergencyContact(owner, contact)
	return err == nil && e.Status == models.ECAccepted
}

// ListEmergencyContacts returns the people owner asked, oldest first.
func (d *DB) ListEmergencyContacts(owner string) ([]ECEntry, error) {
	var out []ECEntry
	prefix := prefixEC + owner + ":"
	err := d.eng.Scan([]byte(prefix), engine.ScanOpts{}, func(k, v []byte) error {
		var r ecRecord
		if err := json.Unmarshal(v, &r); err != nil {
			return fmt.Errorf("db: emergency contact %s: %w", k, err)
		}
		out = append(out, entryOf(owner, strings.TrimPrefix(string(k), prefix), &r))
		return nil
	})
	slices.SortStableFunc(out, func(a, b ECEntry) int { return a.At.Compare(b.At) })
	return out, err
}

// maxECInbox bounds how many requests one listing returns.
const maxECInbox = 200

// ListEmergencyRequests returns the links in which contact was asked (waiting and accepted), newest first.
func (d *DB) ListEmergencyRequests(contact string) ([]ECEntry, error) {
	var owners []string
	prefix := prefixECInbox + contact + ":"
	if err := d.eng.Scan([]byte(prefix), engine.ScanOpts{KeysOnly: true}, func(k, _ []byte) error {
		owners = append(owners, strings.TrimPrefix(string(k), prefix))
		return nil
	}); err != nil {
		return nil, err
	}
	var out []ECEntry
	for _, o := range owners {
		e, err := d.GetEmergencyContact(o, contact)
		if err != nil {
			if errors.Is(err, engine.ErrNotFound) {
				continue
			}
			return nil, err
		}
		out = append(out, e)
	}
	slices.SortStableFunc(out, func(a, b ECEntry) int { return b.At.Compare(a.At) })
	if len(out) > maxECInbox {
		out = out[:maxECInbox]
	}
	return out, nil
}

// ListAcceptedContacts returns the ids of the people who accepted to be owner's emergency contacts.
func (d *DB) ListAcceptedContacts(owner string) ([]string, error) {
	all, err := d.ListEmergencyContacts(owner)
	if err != nil {
		return nil, err
	}
	var out []string
	for _, e := range all {
		if e.Status == models.ECAccepted {
			out = append(out, e.Contact)
		}
	}
	return out, nil
}

// DeleteEmergencyLinksBetween removes every emergency contact link between a and b, in both directions (a block), and
// returns what was removed.
func (d *DB) DeleteEmergencyLinksBetween(a, b string) ([]ECEntry, error) {
	var out []ECEntry
	for _, p := range [][2]string{{a, b}, {b, a}} {
		e, found, err := d.DeleteEmergencyContact(p[0], p[1])
		if err != nil {
			return out, err
		}
		if found {
			out = append(out, e)
		}
	}
	return out, nil
}

// DeleteEmergencyLinksOfUser removes every link the user is part of, as owner and as contact (the account is being
// deleted), and returns what was removed.
func (d *DB) DeleteEmergencyLinksOfUser(userID string) ([]ECEntry, error) {
	var out []ECEntry
	asOwner, err := d.ListEmergencyContacts(userID)
	if err != nil {
		return nil, err
	}
	var owners []string
	prefix := prefixECInbox + userID + ":"
	if err := d.eng.Scan([]byte(prefix), engine.ScanOpts{KeysOnly: true}, func(k, _ []byte) error {
		owners = append(owners, strings.TrimPrefix(string(k), prefix))
		return nil
	}); err != nil {
		return nil, err
	}
	for _, e := range asOwner {
		if x, found, err := d.DeleteEmergencyContact(userID, e.Contact); err != nil {
			return out, err
		} else if found {
			out = append(out, x)
		}
	}
	for _, o := range owners {
		if x, found, err := d.DeleteEmergencyContact(o, userID); err != nil {
			return out, err
		} else if found {
			out = append(out, x)
		}
	}
	return out, nil
}

// ---- SOS --------------------------------------------------------------------- //

// SOSPost is one message an SOS was posted as.
type SOSPost struct {
	Channel string `json:"ch"`
	Message string `json:"m"`
}

type sosRecord struct {
	ID      string     `json:"id"`
	User    string     `json:"u"`
	Status  string     `json:"s"`
	Started time.Time  `json:"st"`
	Expires time.Time  `json:"x"`
	Ended   *time.Time `json:"e,omitempty"`
	Lat     *float64   `json:"lat,omitempty"`
	Lng     *float64   `json:"lng,omitempty"`
	Acc     float64    `json:"acc,omitempty"`
	At      *time.Time `json:"at,omitempty"`
	N       int        `json:"n,omitempty"`
	OnWay   []string   `json:"w,omitempty"`
	Posts   []SOSPost  `json:"p,omitempty"`
}

type sosPointer struct {
	// Kind is "s" for an SOS (ID) or "r" for a contact request (Owner asked Contact).
	Kind    string `json:"k"`
	ID      string `json:"id,omitempty"`
	Owner   string `json:"o,omitempty"`
	Contact string `json:"c,omitempty"`
}

func sosKey(id string) string       { return prefixSOS + id }
func sosOwnerKey(u string) string   { return prefixSOSOwner + u }
func sosMsgKey(ch, m string) string { return prefixSOSMsg + ch + ":" + m }
func sosIndexKey(expires time.Time, id string) string {
	return fmt.Sprintf("%s%012d:%s", prefixSOSIndex, expires.Unix(), id)
}

func loadSOS(txn engine.Reader, id string) (*sosRecord, error) {
	val, err := txn.Get([]byte(sosKey(id)))
	if err != nil {
		return nil, err
	}
	var r sosRecord
	if err := json.Unmarshal(val, &r); err != nil {
		return nil, err
	}
	return &r, nil
}

func saveSOS(txn engine.Txn, r *sosRecord) error {
	data, err := json.Marshal(r)
	if err != nil {
		return err
	}
	return txn.Set([]byte(sosKey(r.ID)), data)
}

func setSOSPointer(txn engine.Txn, ch, m string, p sosPointer) error {
	data, err := json.Marshal(p)
	if err != nil {
		return err
	}
	return txn.Set([]byte(sosMsgKey(ch, m)), data)
}

// running reports whether the SOS is still active at now (its stored status says so and its time has not run out).
func (r *sosRecord) running(now time.Time) bool {
	return r.Status == models.SOSActive && now.Before(r.Expires)
}

// state is the SOS as clients see it. Status and end time are computed at read time, so an SOS that ran out but was
// not swept yet already reads as ended.
func (r *sosRecord) state(now time.Time) *models.SOSState {
	st := &models.SOSState{
		ID: r.ID, UserID: r.User, Status: r.Status, StartedAt: r.Started.UTC(),
		Lat: r.Lat, Lng: r.Lng, Acc: r.Acc, OnMyWay: slices.Clone(r.OnWay),
	}
	if st.OnMyWay == nil {
		st.OnMyWay = []string{}
	}
	x := r.Expires.UTC()
	st.ExpiresAt = &x
	if r.At != nil {
		a := r.At.UTC()
		st.UpdatedAt = &a
	}
	switch {
	case r.Status == models.SOSActive && !now.Before(r.Expires):
		st.Status = models.SOSEnded
		st.EndedAt = &x
	case r.Ended != nil:
		e := r.Ended.UTC()
		st.EndedAt = &e
	}
	return st
}

// SOSView is an SOS as returned to callers: its state and the messages it was posted as.
type SOSView struct {
	State *models.SOSState
	Posts []SOSPost
	// Changed is false when the call changed nothing (a position dropped by the rate limit, an SOS already ended).
	Changed bool
}

func viewOf(r *sosRecord, now time.Time, changed bool) SOSView {
	return SOSView{State: r.state(now), Posts: slices.Clone(r.Posts), Changed: changed}
}

// StartSOS creates an SOS for the user, with the given id. A person has one at a time: when one is running, nothing is
// created and that one is returned (created false).
func (d *DB) StartSOS(userID, id string, now time.Time) (v SOSView, created bool, err error) {
	err = d.eng.Update(func(txn engine.Txn) error {
		created = false
		if val, err := txn.Get([]byte(sosOwnerKey(userID))); err == nil {
			if r, err := loadSOS(txn, string(val)); err == nil && r.running(now) {
				v = viewOf(r, now, false)
				return nil
			} else if err != nil && !errors.Is(err, engine.ErrNotFound) {
				return err
			}
		} else if !errors.Is(err, engine.ErrNotFound) {
			return err
		}
		r := &sosRecord{ID: id, User: userID, Status: models.SOSActive, Started: now.UTC(), Expires: now.UTC().Add(models.SOSDuration)}
		if err := saveSOS(txn, r); err != nil {
			return err
		}
		if err := txn.Set([]byte(sosOwnerKey(userID)), []byte(id)); err != nil {
			return err
		}
		if err := txn.Set([]byte(sosIndexKey(r.Expires, id)), []byte{1}); err != nil {
			return err
		}
		created = true
		v = viewOf(r, now, true)
		return nil
	})
	return v, created && err == nil, err
}

// ActiveSOS returns the SOS the user has running, or ErrNotFound.
func (d *DB) ActiveSOS(userID string, now time.Time) (SOSView, error) {
	var v SOSView
	err := d.eng.View(func(rd engine.Reader) error {
		val, err := rd.Get([]byte(sosOwnerKey(userID)))
		if err != nil {
			return err
		}
		r, err := loadSOS(rd, string(val))
		if err != nil {
			return err
		}
		if !r.running(now) {
			return engine.ErrNotFound
		}
		v = viewOf(r, now, false)
		return nil
	})
	return v, err
}

// GetSOS returns an SOS, or ErrNotFound.
func (d *DB) GetSOS(id string, now time.Time) (SOSView, error) {
	var v SOSView
	err := d.eng.View(func(rd engine.Reader) error {
		r, err := loadSOS(rd, id)
		if err != nil {
			return err
		}
		v = viewOf(r, now, false)
		return nil
	})
	return v, err
}

// AddSOSPost records a message the SOS was posted as, so its state can be shown on it and announced in its chat.
func (d *DB) AddSOSPost(id, channelID, messageID string) error {
	return d.eng.Update(func(txn engine.Txn) error {
		r, err := loadSOS(txn, id)
		if err != nil {
			return err
		}
		r.Posts = append(r.Posts, SOSPost{Channel: channelID, Message: messageID})
		if err := saveSOS(txn, r); err != nil {
			return err
		}
		return setSOSPointer(txn, channelID, messageID, sosPointer{Kind: "s", ID: id})
	})
}

// UpdateSOSPosition records a new position of the SOS. Only its owner may; an SOS that is not active is ErrSOSEnded.
// An update within models.SOSPositionInterval of the last accepted one is dropped without error (Changed false).
func (d *DB) UpdateSOSPosition(id, actorID string, lat, lng, acc float64, now time.Time) (v SOSView, err error) {
	err = d.eng.Update(func(txn engine.Txn) error {
		r, err := loadSOS(txn, id)
		if err != nil {
			return err
		}
		if r.User != actorID {
			return ErrSOSForbidden
		}
		if !r.running(now) {
			return ErrSOSEnded
		}
		if r.N > 0 && r.At != nil && now.Sub(*r.At) < models.SOSPositionInterval {
			v = viewOf(r, now, false)
			return nil
		}
		at := now.UTC()
		r.Lat, r.Lng, r.Acc, r.At = &lat, &lng, acc, &at
		r.N++
		v = viewOf(r, now, true)
		return saveSOS(txn, r)
	})
	if err != nil {
		return SOSView{}, err
	}
	return v, nil
}

// ExtendSOS adds an hour to a running SOS, up to eight hours in all since it started (the last extension is cut to
// fit). One that already runs that long is ErrSOSMaxDuration.
func (d *DB) ExtendSOS(id, actorID string, now time.Time) (v SOSView, err error) {
	err = d.eng.Update(func(txn engine.Txn) error {
		r, err := loadSOS(txn, id)
		if err != nil {
			return err
		}
		if r.User != actorID {
			return ErrSOSForbidden
		}
		if !r.running(now) {
			return ErrSOSEnded
		}
		limit := r.Started.Add(models.SOSMaxTotal)
		if !r.Expires.Before(limit) {
			return ErrSOSMaxDuration
		}
		next := r.Expires.Add(models.SOSExtendBy)
		if next.After(limit) {
			next = limit
		}
		if err := txn.Delete([]byte(sosIndexKey(r.Expires, id))); err != nil {
			return err
		}
		r.Expires = next.UTC()
		if err := txn.Set([]byte(sosIndexKey(r.Expires, id)), []byte{1}); err != nil {
			return err
		}
		v = viewOf(r, now, true)
		return saveSOS(txn, r)
	})
	if err != nil {
		return SOSView{}, err
	}
	return v, nil
}

func finishSOS(txn engine.Txn, r *sosRecord, status string, at time.Time) error {
	t := at.UTC()
	r.Status, r.Ended = status, &t
	if err := saveSOS(txn, r); err != nil {
		return err
	}
	if err := txn.Delete([]byte(sosIndexKey(r.Expires, r.ID))); err != nil {
		return err
	}
	if val, err := txn.Get([]byte(sosOwnerKey(r.User))); err == nil && string(val) == r.ID {
		return txn.Delete([]byte(sosOwnerKey(r.User)))
	}
	return nil
}

// EndSOS ends an SOS on its owner's request: status is models.SOSSafe or models.SOSCancelled. Ending one that already
// ended changes nothing (Changed false).
func (d *DB) EndSOS(id, actorID, status string, now time.Time) (v SOSView, err error) {
	err = d.eng.Update(func(txn engine.Txn) error {
		r, err := loadSOS(txn, id)
		if err != nil {
			return err
		}
		if r.User != actorID {
			return ErrSOSForbidden
		}
		if r.Status != models.SOSActive {
			v = viewOf(r, now, false)
			return nil
		}
		if err := finishSOS(txn, r, status, now); err != nil {
			return err
		}
		v = viewOf(r, now, true)
		return nil
	})
	if err != nil {
		return SOSView{}, err
	}
	return v, nil
}

// SOSOnMyWay adds a receiver to the people who are coming. The owner cannot; one who is on the list already changes
// nothing (Changed false); an SOS that is not active is ErrSOSEnded. The caller has checked the user may see the SOS.
func (d *DB) SOSOnMyWay(id, userID string, now time.Time) (v SOSView, err error) {
	err = d.eng.Update(func(txn engine.Txn) error {
		r, err := loadSOS(txn, id)
		if err != nil {
			return err
		}
		if r.User == userID {
			return ErrSOSForbidden
		}
		if !r.running(now) {
			return ErrSOSEnded
		}
		if slices.Contains(r.OnWay, userID) {
			v = viewOf(r, now, false)
			return nil
		}
		r.OnWay = append(r.OnWay, userID)
		v = viewOf(r, now, true)
		return saveSOS(txn, r)
	})
	if err != nil {
		return SOSView{}, err
	}
	return v, nil
}

// SweepSOS ends every SOS whose time ran out (status ended) and returns them so the caller can tell their chats. At
// most limit per call. In a cluster each is returned to exactly one caller.
func (d *DB) SweepSOS(now time.Time, limit int) ([]SOSView, error) {
	var due []string // index keys
	last := fmt.Sprintf("%s%012d:", prefixSOSIndex, now.Unix()+1)
	err := d.eng.Scan([]byte(prefixSOSIndex), engine.ScanOpts{KeysOnly: true}, func(k, _ []byte) error {
		if string(k) >= last || len(due) >= limit {
			return engine.ErrStopScan
		}
		due = append(due, string(k))
		return nil
	})
	if err != nil {
		return nil, err
	}
	var out []SOSView
	for _, key := range due {
		id := key[strings.LastIndex(key, ":")+1:]
		var ended *SOSView
		err := d.eng.Update(func(txn engine.Txn) error {
			ended = nil
			r, err := loadSOS(txn, id)
			switch {
			case errors.Is(err, engine.ErrNotFound):
				return txn.Delete([]byte(key))
			case err != nil:
				return err
			}
			if r.Status != models.SOSActive || now.Before(r.Expires) {
				return txn.Delete([]byte(key))
			}
			if err := finishSOS(txn, r, models.SOSEnded, r.Expires); err != nil {
				return err
			}
			v := viewOf(r, now, true)
			ended = &v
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

// SOSPostsOf returns the messages an SOS was posted as.
func (d *DB) SOSPostsOf(id string) ([]SOSPost, error) {
	v, err := d.GetSOS(id, time.Now())
	return v.Posts, err
}

// AttachSOS fills in SOSState of the sos messages among msgs, all of one channel: the state of the SOS, or of the
// contact request, a message stands for.
func (d *DB) AttachSOS(channelID string, msgs []*models.Message, now time.Time) error {
	for _, m := range msgs {
		if m.Type != models.MessageTypeSOS {
			continue
		}
		st, err := d.SOSStateOf(channelID, m.ID, now)
		if err != nil {
			if errors.Is(err, engine.ErrNotFound) {
				continue
			}
			return err
		}
		m.SOSState = st
	}
	return nil
}

// SOSStateOf returns the state an sos message stands for, or ErrNotFound when it has none.
func (d *DB) SOSStateOf(channelID, messageID string, now time.Time) (*models.SOSState, error) {
	var st *models.SOSState
	err := d.eng.View(func(rd engine.Reader) error {
		val, err := rd.Get([]byte(sosMsgKey(channelID, messageID)))
		if err != nil {
			return err
		}
		var p sosPointer
		if err := json.Unmarshal(val, &p); err != nil {
			return err
		}
		switch p.Kind {
		case "s":
			r, err := loadSOS(rd, p.ID)
			if err != nil {
				return err
			}
			st = r.state(now)
		case "r":
			status := "closed"
			started := now
			if r, err := loadEC(rd, p.Owner, p.Contact); err == nil && r.Msg == messageID {
				status, started = r.Status, r.At
			} else if err != nil && !errors.Is(err, engine.ErrNotFound) {
				return err
			}
			st = &models.SOSState{Kind: models.SOSKindContactRequest, UserID: p.Owner, Status: status, StartedAt: started.UTC(), OnMyWay: []string{}}
		default:
			return engine.ErrNotFound
		}
		return nil
	})
	return st, err
}

// deleteSOSPointerTxn removes the mapping of a deleted message.
func deleteSOSPointerTxn(txn engine.Txn, channelID, messageID string) error {
	return txn.Delete([]byte(sosMsgKey(channelID, messageID)))
}
