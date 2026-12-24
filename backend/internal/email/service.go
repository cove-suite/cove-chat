package email

import (
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/binary"
	"errors"
	"fmt"
	"math/big"
	"net/url"
	"strconv"
	"strings"
	"time"

	"cove/backend/internal/config"
	"cove/backend/internal/crypto"
	"cove/backend/internal/db"
	"cove/backend/internal/logger"
	"cove/backend/internal/models"
	"cove/backend/internal/store"
)

// Limits on the mails sent, counted in the database so a restart or a second server does not reset them.
const (
	codesPerAccount = 3  // an hour
	codesPerAddress = 10 // a day
	totalPerHour    = 1000

	CodeLifetime = 10 * time.Minute
	CodeTries    = 5

	retryFor = 24 * time.Hour
)

// retryAfter is how long a failed alert waits for its next try; the last step repeats until a day has passed.
var retryAfter = []time.Duration{5 * time.Minute, 15 * time.Minute, time.Hour, 4 * time.Hour}

var (
	// ErrLimit means too many mails were asked for.
	ErrLimit = errors.New("email: too many emails")
	// ErrCode is a wrong code; ErrCodeExpired one that ran out, was tried too often or was never sent.
	ErrCode        = errors.New("email: wrong code")
	ErrCodeExpired = errors.New("email: the code ran out")
)

// Service sends mail with the settings in force. Nothing it keeps is needed to be right, so one can be made per use;
// the one that runs the alerts remembers whom not to look at yet.
type Service struct {
	Store    *store.Store
	KEK      []byte
	Settings func() config.EmailConfig
	// Online reports whether the person has a connected device on any server.
	Online func(userID string) bool
	// ServerName is how the server is named in the mails; empty means the host of server_url.
	ServerName string
	Net        *Net
	Now        func() time.Time

	// waiting is only touched by SendDue, which one goroutine runs.
	waiting map[string]notYet
}

func (s *Service) now() time.Time {
	if s.Now != nil {
		return s.Now()
	}
	return time.Now()
}

// mac derives a keyed hash for one use; the parts cannot run into each other.
func (s *Service) mac(use string, parts ...string) []byte {
	m := hmac.New(sha256.New, s.KEK)
	m.Write([]byte("cove:email:v1:" + use))
	for _, p := range parts {
		var n [8]byte
		binary.BigEndian.PutUint64(n[:], uint64(len(p)))
		m.Write(n[:])
		m.Write([]byte(p))
	}
	return m.Sum(nil)
}

// ---- What is stored ---------------------------------------------------------

func (s *Service) sealAddress(userID, address string) ([]byte, error) {
	return crypto.EncryptAES256GCM(s.mac("address", userID), []byte(address))
}

// Address opens the person's address.
func (s *Service) Address(r *models.EmailRecord) (string, error) {
	plain, err := crypto.DecryptAES256GCM(s.mac("address", r.UserID), r.Address)
	return string(plain), err
}

// SealPassword seals the mail server password.
func (s *Service) SealPassword(password string) ([]byte, error) {
	return crypto.EncryptAES256GCM(s.mac("password"), []byte(password))
}

// PasswordFor names the sign-in a password belongs to: it is never handed to another server, port or user name.
func PasswordFor(c config.EmailConfig) string {
	return strings.ToLower(c.Host) + "\x00" + strconv.Itoa(c.Port) + "\x00" + c.Username
}

// Password opens the stored password if it is the one of these settings.
func (s *Service) Password(c config.EmailConfig, st models.EmailServerState) (string, error) {
	if len(st.Password) == 0 || st.PasswordFor != PasswordFor(c) {
		return "", nil
	}
	plain, err := crypto.DecryptAES256GCM(s.mac("password"), st.Password)
	return string(plain), err
}

// Fingerprint names exactly the settings a test was made with.
func (s *Service) Fingerprint(c config.EmailConfig, password string) string {
	return base64.RawURLEncoding.EncodeToString(s.mac("tested", c.Host, strconv.Itoa(c.Port), c.Security, c.Username,
		c.From, c.ServerURL, password, strconv.FormatBool(c.AllowPrivate)))
}

// ---- Sending ----------------------------------------------------------------

func (s *Service) serverName(c config.EmailConfig) string {
	if s.ServerName != "" && s.ServerName != "localhost" && !hasControl(s.ServerName) {
		return s.ServerName
	}
	u, err := url.Parse(c.ServerURL)
	if err != nil {
		return "Cove"
	}
	return u.Hostname()
}

func (s *Service) send(ctx context.Context, c config.EmailConfig, password, to string, m content) error {
	from, ok := parseFrom(c.From)
	if !ok || !ValidAddress(to) {
		return ErrRefused
	}
	msg, err := m.build(from, to, s.now())
	if err != nil {
		return err
	}
	return s.Net.deliver(ctx, c, password, from.Address, to, msg)
}

func (s *Service) totalSlot() error {
	ok, err := s.Store.TakeEmailSlot("total", totalPerHour, time.Hour, s.now())
	if err == nil && !ok {
		err = ErrLimit
	}
	return err
}

// Test sends the test mail with settings that are not saved yet.
func (s *Service) Test(ctx context.Context, c config.EmailConfig, password, to, lang string) error {
	if err := s.totalSlot(); err != nil {
		return err
	}
	w := wordsFor(lang)
	return s.send(ctx, c, password, to, content{
		subject: w.testSubject, lines: []string{w.testLine}, server: s.serverName(c), rtl: w.rtl,
	})
}

func (s *Service) current() (config.EmailConfig, string, error) {
	c := s.Settings()
	st, err := s.Store.EmailServerState()
	if err != nil {
		return c, "", err
	}
	password, err := s.Password(c, st)
	return c, password, err
}

// SetAddress stores a new, unconfirmed address for the person and returns the send of its code, which the caller runs
// without keeping the request waiting, so no answer tells anything about the address. send is nil when the address
// has had its share of codes for the day.
func (s *Service) SetAddress(userID, address, lang string) (send func(ctx context.Context), err error) {
	now := s.now()
	ok, err := s.Store.TakeEmailSlot("account:"+userID, codesPerAccount, time.Hour, now)
	if err == nil && !ok {
		err = ErrLimit
	}
	if err != nil {
		return nil, err
	}
	if err := s.totalSlot(); err != nil {
		return nil, err
	}
	room, err := s.Store.TakeEmailSlot("address:"+base64.RawURLEncoding.EncodeToString(s.mac("quota", strings.ToLower(address))),
		codesPerAddress, 24*time.Hour, now)
	if err != nil {
		return nil, err
	}

	n, err := rand.Int(rand.Reader, big.NewInt(1_000_000))
	if err != nil {
		return nil, err
	}
	code := fmt.Sprintf("%06d", n)
	var nonce [16]byte
	if _, err := rand.Read(nonce[:]); err != nil {
		return nil, err
	}
	sealed, err := s.sealAddress(userID, address)
	if err != nil {
		return nil, err
	}
	record := &models.EmailRecord{
		UserID: userID, Address: sealed, WaitMinutes: 60, OnlyDirect: true, Language: lang,
		Nonce:   base64.RawURLEncoding.EncodeToString(nonce[:]),
		CodeMAC: s.mac("code", userID, code), CodeExpires: now.Add(CodeLifetime),
	}
	// The choices made before, and when the last alert went, survive a new address.
	if old, err := s.Store.EmailRecord(userID); err == nil {
		record.WaitMinutes, record.OnlyDirect, record.LastSent = old.WaitMinutes, old.OnlyDirect, old.LastSent
	} else if !errors.Is(err, db.ErrNotFound) {
		return nil, err
	}
	if err := s.Store.PutEmailRecord(record); err != nil {
		return nil, err
	}
	if !room {
		return nil, nil
	}
	c, password, err := s.current()
	if err != nil {
		return nil, err
	}
	w := wordsFor(lang)
	return func(ctx context.Context) {
		err := s.send(ctx, c, password, address, content{
			subject: w.codeSubject, lines: []string{fmt.Sprintf(w.code, code), w.codeHelp}, server: s.serverName(c), rtl: w.rtl,
		})
		switch {
		case errors.Is(err, ErrRecipient):
			s.refused(userID, record.Nonce)
		case err != nil:
			logger.Warnf("email: sending a code: %v", err)
		}
	}, nil
}

// refused switches the alerts of an address the mail server does not take off, unless the address changed meanwhile.
func (s *Service) refused(userID, nonce string) {
	_, err := s.Store.UpdateEmailRecord(userID, func(r *models.EmailRecord) error {
		if r.Nonce == nonce {
			r.Enabled, r.Problem = false, "refused"
		}
		return nil
	})
	if err != nil && !errors.Is(err, db.ErrNotFound) {
		logger.Warnf("email: note a refused address: %v", err)
	}
}

// Confirm checks the code. Each try is counted before it is compared, so parallel guesses get five between them.
func (s *Service) Confirm(userID, code string) error {
	var result error
	_, err := s.Store.UpdateEmailRecord(userID, func(r *models.EmailRecord) error {
		result = nil
		switch {
		case len(r.CodeMAC) == 0, r.CodeTries >= CodeTries, !s.now().Before(r.CodeExpires):
			result = ErrCodeExpired
		case !hmac.Equal(r.CodeMAC, s.mac("code", userID, code)):
			r.CodeTries++
			result = ErrCode
		default:
			r.Confirmed, r.Enabled, r.Problem = true, true, ""
			r.CodeMAC, r.CodeExpires, r.CodeTries = nil, time.Time{}, 0
		}
		return nil
	})
	if errors.Is(err, db.ErrNotFound) {
		return ErrCodeExpired
	}
	return errors.Join(err, result)
}

// ---- The stop link ----------------------------------------------------------

func (s *Service) stopToken(r *models.EmailRecord) string {
	return base64.RawURLEncoding.EncodeToString([]byte(r.UserID)) + "." +
		base64.RawURLEncoding.EncodeToString(s.mac("stop", r.UserID, r.Nonce))
}

// Stopper returns the record a stop token was made for, or false for a forged, damaged or outdated one.
func (s *Service) Stopper(token string) (*models.EmailRecord, bool) {
	id, sig, found := strings.Cut(token, ".")
	userID, err1 := base64.RawURLEncoding.DecodeString(id)
	mac, err2 := base64.RawURLEncoding.DecodeString(sig)
	if !found || len(token) > 512 || err1 != nil || err2 != nil {
		return nil, false
	}
	r, err := s.Store.EmailRecord(string(userID))
	if err != nil || !hmac.Equal(mac, s.mac("stop", r.UserID, r.Nonce)) {
		return nil, false
	}
	return r, true
}
