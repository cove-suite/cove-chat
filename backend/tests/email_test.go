package tests

import (
	"bufio"
	"context"
	"crypto/tls"
	"crypto/x509"
	"encoding/base64"
	"io"
	"mime"
	"mime/multipart"
	"net"
	"net/http"
	"net/http/httptest"
	"net/mail"
	"net/url"
	"os"
	"regexp"
	"strings"
	"sync"
	"testing"
	"time"

	"cove/backend/internal/api"
	"cove/backend/internal/config"
	"cove/backend/internal/email"
	"cove/backend/internal/models"

	"github.com/segmentio/ksuid"
)

// fakeSMTP is a mail server on this machine that keeps what it is given. Nothing leaves the test.
type fakeSMTP struct {
	port int
	cert *x509.CertPool
	tls  *tls.Config // offered as STARTTLS

	mu       sync.Mutex
	rcptCode string // answer to RCPT when not empty
	authFail bool
	mails    []sentMail
	rcpts    int
	onData   func() // runs before a mail is accepted
}

type sentMail struct {
	to, data string
	secure   bool
	auth     string
}

func newFakeSMTP(t *testing.T) *fakeSMTP {
	t.Helper()
	https := httptest.NewTLSServer(http.NotFoundHandler())
	t.Cleanup(https.Close)
	f := &fakeSMTP{cert: x509.NewCertPool(), tls: &tls.Config{Certificates: https.TLS.Certificates}}
	f.cert.AddCert(https.Certificate())
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = ln.Close() })
	f.port = ln.Addr().(*net.TCPAddr).Port
	go func() {
		for {
			conn, err := ln.Accept()
			if err != nil {
				return
			}
			go f.serve(conn)
		}
	}()
	return f
}

func (f *fakeSMTP) serve(conn net.Conn) {
	defer func() { _ = conn.Close() }()
	_ = conn.SetDeadline(time.Now().Add(20 * time.Second))
	var m sentMail
	r := bufio.NewReader(conn)
	say := func(line string) { _, _ = io.WriteString(conn, line+"\r\n") }
	say("220 fake")
	for {
		line, err := r.ReadString('\n')
		if err != nil {
			return
		}
		line = strings.TrimRight(line, "\r\n")
		verb, rest, _ := strings.Cut(line, " ")
		f.mu.Lock()
		rcptCode, authFail := f.rcptCode, f.authFail
		f.mu.Unlock()
		switch strings.ToUpper(verb) {
		case "EHLO", "HELO":
			say("250-fake")
			if !m.secure {
				say("250-STARTTLS")
			}
			say("250 AUTH PLAIN")
		case "STARTTLS":
			say("220 go")
			secured := tls.Server(conn, f.tls)
			if secured.Handshake() != nil {
				return
			}
			conn, r, m.secure = secured, bufio.NewReader(secured), true
		case "AUTH":
			if authFail {
				say("535 no")
				continue
			}
			raw, _ := base64.StdEncoding.DecodeString(strings.TrimPrefix(rest, "PLAIN "))
			m.auth = string(raw)
			say("235 ok")
		case "RCPT":
			f.mu.Lock()
			f.rcpts++
			f.mu.Unlock()
			if rcptCode != "" {
				say(rcptCode + " no")
				continue
			}
			m.to = strings.Trim(strings.TrimPrefix(rest, "TO:"), "<>")
			say("250 ok")
		case "DATA":
			say("354 go")
			var b strings.Builder
			for {
				l, err := r.ReadString('\n')
				if err != nil {
					return
				}
				if l == ".\r\n" {
					break
				}
				b.WriteString(strings.TrimPrefix(l, "."))
			}
			m.data = b.String()
			f.mu.Lock()
			f.mails = append(f.mails, m)
			hook := f.onData
			f.mu.Unlock()
			if hook != nil {
				hook()
			}
			say("250 ok")
		case "QUIT":
			say("221 bye")
			return
		default:
			say("250 ok")
		}
	}
}

func (f *fakeSMTP) set(rcptCode string, authFail bool) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.rcptCode, f.authFail = rcptCode, authFail
}

func (f *fakeSMTP) sent() []sentMail {
	f.mu.Lock()
	defer f.mu.Unlock()
	return append([]sentMail(nil), f.mails...)
}

// parts returns a mail's headers and its decoded plain and HTML bodies.
func parts(t *testing.T, data string) (mail.Header, string, string) {
	t.Helper()
	msg, err := mail.ReadMessage(strings.NewReader(data))
	if err != nil {
		t.Fatal(err)
	}
	_, params, err := mime.ParseMediaType(msg.Header.Get("Content-Type"))
	if err != nil {
		t.Fatal(err)
	}
	mr := multipart.NewReader(msg.Body, params["boundary"])
	var bodies []string
	for {
		p, err := mr.NextPart() // decodes quoted-printable
		if err == io.EOF {
			break
		}
		if err != nil {
			t.Fatal(err)
		}
		body, _ := io.ReadAll(p)
		bodies = append(bodies, string(body))
	}
	if len(bodies) != 2 {
		t.Fatalf("parts = %d, want 2", len(bodies))
	}
	return msg.Header, bodies[0], bodies[1]
}

type emailEnv struct {
	*adminEnv
	smtp                    *fakeSMTP
	owner, admin, member    string
	ownerID, adminID, memID string
}

func newEmailEnv(t *testing.T) *emailEnv {
	t.Helper()
	e := &emailEnv{adminEnv: newAdminEnv(t, "open"), smtp: newFakeSMTP(t)}
	f, err := os.OpenFile(e.configPath, os.O_APPEND|os.O_WRONLY, 0600)
	if err != nil {
		t.Fatal(err)
	}
	_, _ = f.WriteString("\n[email]\nallow_private = true\n")
	_ = f.Close()
	e.settings.SetEmail(config.EmailConfig{AllowPrivate: true})
	e.handler.MailNet = &email.Net{RootCAs: e.smtp.cert}
	e.owner, e.admin, e.member = e.seedRoles(t)
	for name, id := range map[string]*string{"owner": &e.ownerID, "admin": &e.adminID, "member": &e.memID} {
		u, err := e.store.GetUserByUsername(name)
		if err != nil {
			t.Fatal(err)
		}
		*id = u.ID
	}
	return e
}

func (e *emailEnv) server(extra map[string]any) map[string]any {
	body := map[string]any{
		"host": "127.0.0.1", "port": e.smtp.port, "security": "starttls", "username": "cove", "from": "Cove <cove@example.com>",
		"server_url": "https://chat.example.com", "smtp_password": "smtp-secret", "password": testPassword,
	}
	for k, v := range extra {
		body[k] = v
	}
	return body
}

// call sends a request and returns the status and the body.
func (e *emailEnv) call(t *testing.T, method, path, token string, body any) (int, string) {
	t.Helper()
	resp := e.do(t, method, path, token, body)
	defer resp.Body.Close()
	data, _ := io.ReadAll(resp.Body)
	return resp.StatusCode, string(data)
}

func (e *emailEnv) want(t *testing.T, method, path, token string, body any, status int, contains string) string {
	t.Helper()
	got, data := e.call(t, method, path, token, body)
	if got != status || !strings.Contains(data, contains) {
		t.Fatalf("%s %s = %d %s, want %d with %q", method, path, got, data, status, contains)
	}
	return data
}

func (e *emailEnv) switchOn(t *testing.T) {
	t.Helper()
	e.want(t, "POST", "/api/admin/email/test", e.owner, e.server(map[string]any{"to": "test@example.com"}), 200, "sent_at")
	e.want(t, "PUT", "/api/admin/email", e.owner, e.server(map[string]any{"enabled": true}), 200, `"enabled":true`)
}

var sixDigits = regexp.MustCompile(`\b\d{6}\b`)

// addAddress adds and confirms an address for the holder of token.
func (e *emailEnv) addAddress(t *testing.T, token, address string) {
	t.Helper()
	e.want(t, "POST", "/api/me/email", token, map[string]string{"address": address, "password": testPassword}, 202, address)
	e.handler.WaitMail()
	mails := e.smtp.sent()
	_, plain, _ := parts(t, mails[len(mails)-1].data)
	e.want(t, "POST", "/api/me/email/confirm", token, map[string]string{"code": sixDigits.FindString(plain)}, 200, `"confirmed":true`)
}

func TestEmail_ServerSettings(t *testing.T) {
	t.Parallel()
	e := newEmailEnv(t)

	e.want(t, "GET", "/api/admin/email", e.member, nil, 403, "")
	mod := e.seedModerator(t, e.owner)
	e.want(t, "GET", "/api/admin/email", mod, nil, 403, "")
	e.want(t, "GET", "/api/admin/email", e.admin, nil, 200, `"has_password":false`)
	e.want(t, "PUT", "/api/admin/email", e.owner, e.server(map[string]any{"password": "wrong-password"}), 403, "")
	e.want(t, "PUT", "/api/admin/email", e.owner, e.server(map[string]any{"enabled": true}), 409, "email.errors.test_first")
	// The general settings cannot get around the test.
	e.want(t, "PATCH", "/api/admin/config", e.owner, map[string]any{"changes": map[string]any{"email.enabled": true}, "password": testPassword}, 400, "invalid_json")
	e.want(t, "PUT", "/api/admin/email", e.owner, e.server(map[string]any{"security": "none", "host": "mail.example.com"}), 400, "email.errors.security")
	e.want(t, "PUT", "/api/admin/email", e.owner, e.server(map[string]any{"from": "a@example.com\r\nBcc: b@example.com"}), 400, "email.errors.from")
	e.want(t, "PUT", "/api/admin/email", e.owner, e.server(map[string]any{"server_url": "javascript:alert(1)"}), 400, "email.errors.server_url")

	test := e.server(map[string]any{"to": "test@example.com"})
	e.smtp.set("", true)
	e.want(t, "POST", "/api/admin/email/test", e.owner, test, 502, "email.errors.auth")
	e.smtp.set("550", false)
	e.want(t, "POST", "/api/admin/email/test", e.owner, test, 502, "email.errors.refused")
	e.smtp.set("", false)
	e.want(t, "POST", "/api/admin/email/test", e.owner, e.server(map[string]any{"to": "test@example.com", "security": "tls"}), 502, "email.errors.tls")
	e.want(t, "POST", "/api/admin/email/test", e.owner, e.server(map[string]any{"to": "test@example.com", "port": 1}), 502, "email.errors.connect")

	e.switchOn(t)
	got := e.want(t, "GET", "/api/admin/email", e.admin, nil, 200, `"has_password":true`)
	if strings.Contains(got, "smtp-secret") || !strings.Contains(got, "tested_at") {
		t.Fatalf("settings answer: %s", got)
	}
	last := e.smtp.sent()[0]
	if !last.secure || last.auth != "\x00cove\x00smtp-secret" || last.to != "test@example.com" {
		t.Fatalf("test mail secure=%v to=%s", last.secure, last.to)
	}
	file, _ := os.ReadFile(e.configPath)
	if !strings.Contains(string(file), `server_url = "https://chat.example.com"`) || strings.Contains(string(file), "smtp-secret") {
		t.Fatalf("config file: %s", file)
	}
	e.want(t, "GET", "/api/version", "", nil, 200, "email_alerts")

	// The password stays with its server: another host has none.
	e.want(t, "PUT", "/api/admin/email", e.owner, map[string]any{"enabled": false, "password": testPassword}, 200, `"has_password":true`)
	e.want(t, "PUT", "/api/admin/email", e.owner, map[string]any{"host": "mail.example.com", "password": testPassword}, 200, `"has_password":false`)

	// Without allow_private this machine and the own network are closed.
	e.settings.SetEmail(config.EmailConfig{})
	e.want(t, "POST", "/api/admin/email/test", e.owner, test, 502, "email.errors.connect")
}

func TestEmail_Address(t *testing.T) {
	t.Parallel()
	e := newEmailEnv(t)
	add := map[string]string{"address": "me@example.com", "password": testPassword}
	e.want(t, "POST", "/api/me/email", e.member, add, 404, "email.errors.off")
	e.switchOn(t)

	e.want(t, "POST", "/api/me/email", e.member, map[string]string{"address": "me@example.com", "password": "nope-nope-nope"}, 403, "")
	for _, bad := range []string{"", "no-at", "a@b.com\r\nBcc: x@example.com", "Name <a@example.com>", "a@example.com,b@example.com"} {
		e.want(t, "POST", "/api/me/email", e.member, map[string]string{"address": bad, "password": testPassword}, 400, "email.errors.address")
	}
	e.want(t, "POST", "/api/me/email", e.member, add, 202, `"confirmed":false`)
	e.handler.WaitMail()
	mails := e.smtp.sent()
	_, plain, _ := parts(t, mails[len(mails)-1].data)
	code := sixDigits.FindString(plain)
	wrong := "000000"
	if code == wrong {
		wrong = "000001"
	}
	e.want(t, "PATCH", "/api/me/email", e.member, map[string]any{"enabled": true}, 409, "email.errors.unconfirmed")
	for range 5 {
		e.want(t, "POST", "/api/me/email/confirm", e.member, map[string]string{"code": wrong}, 400, "email.errors.code")
	}
	e.want(t, "POST", "/api/me/email/confirm", e.member, map[string]string{"code": code}, 400, "email.errors.code_expired")

	e.addAddress(t, e.member, "me@example.com")
	e.want(t, "PATCH", "/api/me/email", e.member, map[string]any{"wait_minutes": 30}, 400, "email.errors.wait")
	e.want(t, "PATCH", "/api/me/email", e.member, map[string]any{"wait_minutes": 240, "only_direct": false}, 200, `"wait_minutes":240,"only_direct":false`)

	// Nobody else sees it, admins included, and it is not stored in the clear.
	for _, path := range []string{"/api/me", "/api/admin/users", "/api/users/search?q=example"} {
		if _, body := e.call(t, "GET", path, e.admin, nil); strings.Contains(body, "me@example.com") {
			t.Fatalf("%s shows the address", path)
		}
	}
	e.want(t, "GET", "/api/me/email", e.admin, nil, 200, `"address":""`)
	rec, err := e.store.EmailRecord(e.memID)
	if err != nil || strings.Contains(string(rec.Address), "example.com") {
		t.Fatalf("record %v: the address is not sealed", err)
	}

	// The third code of the hour was the last one; the answer does not depend on the address.
	e.want(t, "POST", "/api/me/email", e.member, add, 202, "")
	e.want(t, "POST", "/api/me/email", e.member, add, 429, "email.errors.limit")
	e.handler.WaitMail()

	e.want(t, "DELETE", "/api/me/email", e.member, nil, 204, "")
	e.want(t, "GET", "/api/me/email", e.member, nil, 200, `"address":""`)
	e.addAddress(t, e.admin, "a@example.com")
	if err := e.store.DeleteUser(e.adminID); err != nil {
		t.Fatal(err)
	}
	if _, err := e.store.EmailRecord(e.adminID); err == nil {
		t.Fatal("the address outlived the account")
	}
}

func (e *emailEnv) message(t *testing.T, ch, sender string, change func(m *models.Message)) {
	t.Helper()
	m := &models.Message{ID: ksuid.New().String(), ChannelID: ch, SenderID: sender, Type: models.MessageTypeText,
		// after the join, whatever the clock's granularity
		Ciphertext: []byte("sealed"), SentAt: time.Now().UTC().Add(time.Second)}
	if change != nil {
		change(m)
	}
	if err := e.store.SaveMessage(m); err != nil {
		t.Fatal(err)
	}
}

func (e *emailEnv) channel(t *testing.T, name string) string {
	t.Helper()
	ch, err := e.store.CreateChannel(name, e.ownerID, true, []string{e.ownerID, e.memID, e.adminID}[:map[bool]int{true: 2, false: 3}[name == ""]], e.handler.KEK)
	if err != nil {
		t.Fatal(err)
	}
	return ch.ID
}

// pass runs the alerts as if it were `later` from now.
func (e *emailEnv) pass(later time.Duration) int {
	e.handler.Now = func() time.Time { return time.Now().Add(later) }
	defer func() { e.handler.Now = nil }()
	return e.handler.SendEmailAlerts(context.Background())
}

func TestEmail_AlertsAndStopLink(t *testing.T) {
	t.Parallel()
	e := newEmailEnv(t)
	e.switchOn(t)
	e.addAddress(t, e.member, "me@example.com")
	dm, group := e.channel(t, ""), e.channel(t, "Secret plans")
	before := len(e.smtp.sent())

	// A group message without a mention does not count while only_direct is on.
	e.message(t, group, e.ownerID, nil)
	if n := e.pass(2 * time.Hour); n != 0 {
		t.Fatalf("sent %d for a plain group message", n)
	}
	e.message(t, dm, e.ownerID, nil)
	e.message(t, dm, e.ownerID, nil)
	e.message(t, group, e.ownerID, func(m *models.Message) { m.Mentions = []string{e.memID} })
	if n := e.pass(30 * time.Minute); n != 0 {
		t.Fatalf("sent %d before the wait", n)
	}
	if n := e.pass(2 * time.Hour); n != 1 {
		t.Fatalf("sent %d, want 1", n)
	}
	// Once until they are back, whatever runs the next pass.
	if n := e.pass(10 * time.Hour); n != 0 {
		t.Fatalf("sent %d again", n)
	}
	mails := e.smtp.sent()
	if len(mails) != before+1 {
		t.Fatalf("mails = %d", len(mails)-before)
	}
	m := mails[before]
	header, plain, page := parts(t, m.data)
	if m.to != "me@example.com" || header.Get("Subject") != "You have 3 unread messages" ||
		header.Get("Auto-Submitted") != "auto-generated" || header.Get("List-Unsubscribe-Post") != "List-Unsubscribe=One-Click" {
		t.Fatalf("headers: %v", header)
	}
	if !strings.Contains(plain, "In 2 chats.") || !strings.Contains(plain, "https://chat.example.com") {
		t.Fatalf("body: %s", plain)
	}
	if strings.Contains(m.data, "Secret plans") || strings.Contains(plain, "owner") || strings.Contains(page, "<img") {
		t.Fatal("the mail says too much or loads something")
	}

	link, err := url.Parse(strings.Trim(header.Get("List-Unsubscribe"), "<>"))
	if err != nil || link.Path != "/api/email/stop" {
		t.Fatalf("stop link %q", header.Get("List-Unsubscribe"))
	}
	stop := link.RequestURI()
	// Opening the link changes nothing.
	e.want(t, "GET", stop, "", nil, 200, `<form method="post">`)
	e.want(t, "GET", "/api/me/email", e.member, nil, 200, `"enabled":true`)
	forged := "/api/email/stop?t=" + link.Query().Get("t") + "x"
	e.want(t, "POST", forged, "", nil, 404, "")
	// One click: the body mail providers send.
	resp, err := http.PostForm(e.srv.URL+stop, url.Values{"List-Unsubscribe": {"One-Click"}})
	if err != nil || resp.StatusCode != 200 {
		t.Fatalf("one click: %v %v", resp, err)
	}
	_ = resp.Body.Close()
	e.want(t, "GET", "/api/me/email", e.member, nil, 200, `"enabled":false`)
}

func TestEmail_WhoGetsNone(t *testing.T) {
	t.Parallel()
	e := newEmailEnv(t)
	e.switchOn(t)
	e.addAddress(t, e.member, "me@example.com")
	dm := e.channel(t, "")
	e.message(t, dm, e.ownerID, nil)

	status := func(s string) {
		u, err := e.store.GetUser(e.memID)
		if err != nil {
			t.Fatal(err)
		}
		u.StatusPreference = s
		if err := e.store.UpdateUser(u); err != nil {
			t.Fatal(err)
		}
	}
	status("dnd")
	if n := e.pass(2 * time.Hour); n != 0 {
		t.Fatal("sent in do not disturb")
	}
	status("")
	if err := e.store.BlockUser(e.memID, e.ownerID); err != nil {
		t.Fatal(err)
	}
	if n := e.pass(2 * time.Hour); n != 0 {
		t.Fatal("sent about a blocked person")
	}
}

func TestEmail_FailedSends(t *testing.T) {
	t.Parallel()
	e := newEmailEnv(t)
	e.switchOn(t)
	e.addAddress(t, e.member, "me@example.com")
	e.message(t, e.channel(t, ""), e.ownerID, nil)

	e.smtp.set("451", false) // try later
	if n := e.pass(2 * time.Hour); n != 0 {
		t.Fatal("counted a failed send")
	}
	e.smtp.set("", false)
	if n := e.pass(2*time.Hour + time.Minute); n != 0 {
		t.Fatal("retried at once")
	}
	if n := e.pass(2*time.Hour + 10*time.Minute); n != 1 {
		t.Fatal("did not retry")
	}

	rec, err := e.store.EmailRecord(e.memID)
	if err != nil {
		t.Fatal(err)
	}
	rec.LastSent = time.Time{}
	if err := e.store.PutEmailRecord(rec); err != nil {
		t.Fatal(err)
	}
	e.smtp.set("550", false)
	e.pass(3 * time.Hour)
	var got api.EmailResponse
	readJSON(t, e.do(t, "GET", "/api/me/email", e.member, nil), &got)
	if got.Enabled || got.Problem != "refused" {
		t.Fatalf("after a 550: %+v", got)
	}
}

// A mail server refusing us, not the address, switches nobody off and is not asked about everybody.
func TestEmail_ServerRefusal(t *testing.T) {
	t.Parallel()
	e := newEmailEnv(t)
	e.switchOn(t)
	e.addAddress(t, e.member, "me@example.com")
	e.addAddress(t, e.admin, "a@example.com")
	e.message(t, e.channel(t, "Team"), e.ownerID, func(m *models.Message) { m.Mentions = []string{e.memID, e.adminID} })

	before := e.smtp.rcptCount()
	e.smtp.set("554 5.7.1 Relay access denied:", false)
	if n := e.pass(2 * time.Hour); n != 0 {
		t.Fatal("counted a refused send")
	}
	if n := e.smtp.rcptCount() - before; n != 1 {
		t.Fatalf("tried %d people, want 1", n)
	}
	for _, token := range []string{e.member, e.admin} {
		e.want(t, "GET", "/api/me/email", token, nil, 200, `"enabled":true`)
	}
}

func TestEmail_OldFailuresAreForgotten(t *testing.T) {
	t.Parallel()
	e := newEmailEnv(t)
	e.switchOn(t)
	e.addAddress(t, e.member, "me@example.com")
	dm := e.channel(t, "")
	old := func() {
		long := time.Now().Add(-48 * time.Hour)
		if _, err := e.store.UpdateEmailRecord(e.memID, func(r *models.EmailRecord) error {
			r.Attempts, r.FailedSince, r.RetryAt = 5, long, long.Add(4*time.Hour)
			return nil
		}); err != nil {
			t.Fatal(err)
		}
	}
	record := func() *models.EmailRecord {
		r, err := e.store.EmailRecord(e.memID)
		if err != nil {
			t.Fatal(err)
		}
		return r
	}

	old()
	e.pass(time.Minute) // nothing is unread
	if r := record(); r.Attempts != 0 || !r.FailedSince.IsZero() || !r.RetryAt.IsZero() {
		t.Fatalf("kept with nothing due: %+v", r)
	}

	old()
	e.message(t, dm, e.ownerID, nil)
	e.smtp.set("451", false)
	e.pass(2 * time.Hour)
	if r := record(); r.Attempts != 1 || r.RetryAt.IsZero() {
		t.Fatalf("a single later failure gave up: %+v", r)
	}
}

func TestEmail_TestKeepsWhatWasSavedMeanwhile(t *testing.T) {
	t.Parallel()
	e := newEmailEnv(t)
	e.switchOn(t)
	e.smtp.mu.Lock()
	e.smtp.onData = func() {
		st, err := e.store.EmailServerState()
		if err == nil {
			st.Password = []byte("saved meanwhile")
			err = e.store.PutEmailServerState(st)
		}
		if err != nil {
			t.Error(err)
		}
	}
	e.smtp.mu.Unlock()
	e.want(t, "POST", "/api/admin/email/test", e.owner, e.server(map[string]any{"to": "test@example.com"}), 200, "sent_at")
	st, err := e.store.EmailServerState()
	if err != nil || string(st.Password) != "saved meanwhile" {
		t.Fatalf("password %q %v", st.Password, err)
	}
}

func (f *fakeSMTP) rcptCount() int {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.rcpts
}
