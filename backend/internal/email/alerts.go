package email

import (
	"context"
	"crypto/sha256"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"

	"cove/backend/internal/db"
	"cove/backend/internal/logger"
	"cove/backend/internal/models"
	"cove/backend/internal/store"
)

// Alerts. A pass looks at everybody with alerts on and mails those who are away with unread messages that are old
// enough. It runs on one server only (the cluster leader). Each mail is claimed in the database before it is sent, so
// neither a restart nor a second server sends it twice; a failed one is put back and tried again later.

// Run sends the alerts every interval until ctx ends.
func (s *Service) Run(ctx context.Context, interval time.Duration) {
	t := time.NewTicker(interval)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
		}
		s.SendDue(ctx)
	}
}

// SendDue sends what is due now and returns how many mails went out.
func (s *Service) SendDue(ctx context.Context) int {
	c := s.Settings()
	if !c.Enabled {
		return 0
	}
	now := s.now()
	if err := s.Store.SweepEmailQuota(now); err != nil {
		logger.Warnf("email: sweep limits: %v", err)
	}
	c, password, err := s.current()
	if problem := Check(c); err != nil || problem != "" {
		logger.Warnf("email: alerts are on but the mail server settings are not usable (%s %v)", problem, err)
		return 0
	}
	users, err := s.Store.EmailUsers()
	if err != nil {
		logger.Warnf("email: list alerts: %v", err)
		return 0
	}
	sent := 0
	for _, userID := range users {
		if ctx.Err() != nil {
			return sent
		}
		r, count, chats, ok := s.due(userID, now)
		if !ok {
			continue
		}
		address, err := s.Address(r)
		if err != nil {
			logger.Warnf("email: open the address of %s: %v", userID, err)
			continue
		}
		if err := s.totalSlot(); err != nil {
			logger.Warnf("email: %v; the rest waits", err)
			return sent
		}
		if !s.claim(r, now) {
			continue
		}
		w := wordsFor(r.Language)
		link := strings.TrimRight(c.ServerURL, "/")
		err = s.send(ctx, c, password, address, content{
			subject: w.unread(count), lines: []string{w.unread(count), w.chats(chats)},
			button: w.open, link: c.ServerURL, server: s.serverName(c), why: w.why,
			stopText: w.stop, stopLink: link + "/api/email/stop?t=" + s.stopToken(r), rtl: w.rtl,
		})
		switch {
		case err == nil, errors.Is(err, ErrMaybeSent):
			sent++
			s.settle(r, now, false)
		case errors.Is(err, ErrRecipient):
			s.refused(userID, r.Nonce)
		default:
			logger.Warnf("email: sending an alert: %v", err)
			s.settle(r, now, true)
			if errors.Is(err, ErrServer) || errors.Is(err, ErrConnect) || errors.Is(err, ErrTLS) || errors.Is(err, ErrAuth) {
				return sent // the next person would fare no better
			}
		}
	}
	return sent
}

// due decides whether the person gets a mail now, and about how much.
func (s *Service) due(userID string, now time.Time) (r *models.EmailRecord, count, chats int, ok bool) {
	r, err := s.Store.EmailRecord(userID)
	if err != nil || !r.Confirmed || !r.Enabled || r.Problem != "" || now.Before(r.RetryAt) {
		return nil, 0, 0, false
	}
	wait := time.Duration(r.WaitMinutes) * time.Minute
	if !r.LastSent.IsZero() {
		if now.Sub(r.LastSent) < wait {
			return nil, 0, 0, false
		}
		// One mail until they have opened Cove again.
		if p, err := s.Store.GetPresence(userID); err != nil || !p.LastSeen.After(r.LastSent) {
			return nil, 0, 0, false
		}
	}
	if s.Online != nil && s.Online(userID) {
		return nil, 0, 0, false
	}
	u, err := s.Store.GetUser(userID)
	if err != nil || u.Status == "deleted" || u.IsBot() || u.IsRemote() || u.StatusPreference == "dnd" {
		return nil, 0, 0, false
	}
	memberships, err := s.Store.ActiveMemberships(userID)
	if err != nil {
		logger.Warnf("email: list the chats of %s: %v", userID, err)
		return nil, 0, 0, false
	}
	key := unreadKey(r, memberships, now)
	if w, ok := s.waiting[userID]; ok && w.key == key && now.Before(w.until) {
		return nil, 0, 0, false
	}
	// First only whether something is old enough, which is mostly not so.
	cutoff := now.Add(-wait)
	_, _, oldest, err := s.unread(userID, memberships, r.OnlyDirect, now, cutoff)
	if err == nil && (oldest.IsZero() || oldest.After(cutoff)) {
		// A message still to come is not due before now+wait, the oldest waiting one not before its own time.
		from := now
		if !oldest.IsZero() && oldest.Before(now) {
			from = oldest
		}
		if s.waiting == nil {
			s.waiting = map[string]notYet{}
		}
		s.waiting[userID] = notYet{key: key, until: from.Add(wait)}
		s.forgetFailures(r)
		return nil, 0, 0, false
	}
	if err == nil {
		count, chats, _, err = s.unread(userID, memberships, r.OnlyDirect, now, time.Time{})
	}
	if err != nil {
		logger.Warnf("email: count unread of %s: %v", userID, err)
		return nil, 0, 0, false
	}
	return r, count, chats, count > 0
}

// notYet says nothing can be due for a person before until, as long as key stays the same. It is kept in memory, so a
// restart or another server taking over looks at everybody again. What key does not cover, such as unblocking somebody
// or an edit that adds a mention, is seen at until, at most one wait later.
type notYet struct {
	key   [sha256.Size]byte
	until time.Time
}

// unreadKey covers the choices and, per chat, what reading, clearing, joining and muting change.
func unreadKey(r *models.EmailRecord, memberships []*models.UserChannel, now time.Time) (key [sha256.Size]byte) {
	h := sha256.New()
	_, _ = fmt.Fprint(h, r.Nonce, " ", r.WaitMinutes, " ", r.OnlyDirect)
	for _, uc := range memberships {
		_, _ = fmt.Fprint(h, "|", uc.ChannelID, " ", uc.LastReadAt.UnixNano(), " ", uc.ClearedAt.UnixNano(), " ",
			uc.JoinedAt.UnixNano(), " ", uc.IsMuted(now))
	}
	h.Sum(key[:0])
	return key
}

// unread counts the person's unread messages that are worth a mail: direct messages, mentions and replies to them,
// and without onlyDirect also groups. Muted chats only count a mention by name in a group, as push does; blocked
// people, bots and the system account never count.
//
// With a cutoff it only looks for the oldest such message: each chat is read up to its first one, and nothing more
// once one at least as old as cutoff is found. count and chats are then not the totals.
func (s *Service) unread(userID string, memberships []*models.UserChannel, onlyDirect bool, now, cutoff time.Time) (count, chats int, oldest time.Time, err error) {
	ignored := map[string]bool{userID: true}
	ignore := func(sender string) bool {
		skip, known := ignored[sender]
		if !known {
			u, err := s.Store.GetUser(sender)
			skip = err != nil || u.IsBot() || u.IsSystem || s.Store.IsBlocked(userID, sender)
			ignored[sender] = skip
		}
		return skip
	}
	for _, uc := range memberships {
		ch, err := s.Store.GetChannel(uc.ChannelID)
		if errors.Is(err, db.ErrNotFound) {
			continue
		}
		if err != nil {
			return 0, 0, oldest, err
		}
		if ch.IsSaved() {
			continue
		}
		muted := uc.IsMuted(now)
		// Whether it is a direct chat takes the member list, so it is read at most once and only for a chat with
		// something unread in it. A named chat never is one.
		var direct, known bool
		var failed error
		isDirect := func() bool {
			if !known && strings.TrimSpace(ch.Name) == "" {
				members, err := s.Store.GetChannelMembers(ch.ID)
				direct, failed = ch.IsDM(len(members)), err
			}
			known = true
			return direct
		}
		since := slices.MaxFunc([]time.Time{uc.LastReadAt, uc.ClearedAt, uc.JoinedAt}, time.Time.Compare)
		before := count
		groups := map[string]bool{} // counted: a group is one message
		err = s.Store.ScanMessagesSince(ch.ID, since, func(m *models.Message) bool {
			if ignore(m.SenderID) {
				return true
			}
			dm := isDirect()
			if failed != nil || dm && muted {
				return false
			}
			counts := dm || !onlyDirect && !muted
			if !counts {
				switch store.MentionKindFor(m, userID) {
				case store.MentionDirect:
					counts = true
				case store.MentionAll:
					// @here is for who was there, which someone away was not.
					counts = m.MentionEveryone && !muted
				}
			}
			if !counts && !muted && m.ReplyToID != "" {
				replied, err := s.Store.GetMessage(ch.ID, m.ReplyToID)
				counts = err == nil && replied.SenderID == userID
			}
			if !counts {
				return true
			}
			if oldest.IsZero() || m.SentAt.Before(oldest) {
				oldest = m.SentAt
			}
			if m.GroupID == "" || !groups[m.GroupID] {
				count++
			}
			if m.GroupID != "" {
				groups[m.GroupID] = true
			}
			return cutoff.IsZero()
		})
		if err := errors.Join(err, failed); err != nil {
			return 0, 0, oldest, err
		}
		if count > before {
			chats++
		}
		if !cutoff.IsZero() && !oldest.IsZero() && !oldest.After(cutoff) {
			break
		}
	}
	return count, chats, oldest, nil
}

// forgetFailures drops the retry state once nothing is waiting to be sent, so a later failure starts a new day.
func (s *Service) forgetFailures(r *models.EmailRecord) {
	if r.Attempts == 0 && r.FailedSince.IsZero() && r.RetryAt.IsZero() {
		return
	}
	_, err := s.Store.UpdateEmailRecord(r.UserID, func(cur *models.EmailRecord) error {
		cur.RetryAt, cur.Attempts, cur.FailedSince = time.Time{}, 0, time.Time{}
		return nil
	})
	if err != nil && !errors.Is(err, db.ErrNotFound) {
		logger.Warnf("email: forget failed sends: %v", err)
	}
}

var errTaken = errors.New("email: taken")

// claim marks the mail as sent before it is, unless the record changed since it was read.
func (s *Service) claim(r *models.EmailRecord, now time.Time) bool {
	_, err := s.Store.UpdateEmailRecord(r.UserID, func(cur *models.EmailRecord) error {
		if !cur.Enabled || cur.Nonce != r.Nonce || !cur.LastSent.Equal(r.LastSent) {
			return errTaken
		}
		cur.LastSent = now.UTC()
		return nil
	})
	return err == nil
}

// settle records how a claimed send ended. A failed one is put back for a later try, for up to a day.
func (s *Service) settle(r *models.EmailRecord, now time.Time, failed bool) {
	_, err := s.Store.UpdateEmailRecord(r.UserID, func(cur *models.EmailRecord) error {
		if cur.Nonce != r.Nonce {
			return nil
		}
		if failed {
			// A retry that was due long ago belongs to an earlier run of failures.
			if !cur.RetryAt.IsZero() && now.Sub(cur.RetryAt) > retryAfter[len(retryAfter)-1] {
				cur.Attempts, cur.FailedSince = 0, time.Time{}
			}
			if cur.FailedSince.IsZero() {
				cur.FailedSince = now.UTC()
			}
			if now.Sub(cur.FailedSince) < retryFor {
				cur.LastSent = r.LastSent
				cur.RetryAt = now.UTC().Add(retryAfter[min(cur.Attempts, len(retryAfter)-1)])
				cur.Attempts++
				return nil
			}
		}
		cur.RetryAt, cur.Attempts, cur.FailedSince = time.Time{}, 0, time.Time{}
		return nil
	})
	if err != nil && !errors.Is(err, db.ErrNotFound) {
		logger.Warnf("email: record a send: %v", err)
	}
}
