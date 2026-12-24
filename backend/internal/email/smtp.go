// Package email sends Cove's two kinds of mail (the confirmation code and the "you have unread messages" alert)
// through the server's mail server, and decides who gets an alert (docs/email.md).
package email

import (
	"context"
	"crypto/tls"
	"crypto/x509"
	"errors"
	"net"
	"net/netip"
	"net/smtp"
	"net/textproto"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"

	"cove/backend/internal/config"
	"cove/backend/internal/federation"
)

const sendTimeout = 30 * time.Second

// The ways a send fails, which is all anybody is told. ErrRecipient is the mail server refusing that address for
// good, ErrServer the server refusing to take mail from us at all; errors.Is also reports ErrRefused for both.
var (
	ErrConnect   = errors.New("email: could not connect to the mail server")
	ErrTLS       = errors.New("email: could not secure the connection")
	ErrAuth      = errors.New("email: the mail server did not accept the sign-in")
	ErrRefused   = errors.New("email: the mail server refused the message")
	ErrRecipient = errors.New("email: the mail server refused the address")
	ErrServer    = errors.New("email: the mail server is refusing mail")
	// ErrMaybeSent is a connection lost after the whole message was handed over, so it must not be sent again.
	ErrMaybeSent = errors.New("email: no answer after the message was sent")
)

// Net is how the mail server is reached. The fields are hooks for tests; the address check is not replaceable.
type Net struct {
	Lookup  func(ctx context.Context, host string) ([]netip.Addr, error)
	Dial    func(ctx context.Context, network, address string) (net.Conn, error)
	RootCAs *x509.CertPool
}

// dial connects to the configured server, checking the address it resolved to and not the name, so a name that
// changes between two looks gains nothing. With allow_private the own network and this machine are open; link-local
// and other special addresses never are. An unencrypted connection only goes to this machine.
func (n *Net) dial(ctx context.Context, c config.EmailConfig) (net.Conn, error) {
	var hooks Net
	if n != nil {
		hooks = *n
	}
	if hooks.Lookup == nil {
		hooks.Lookup = func(ctx context.Context, host string) ([]netip.Addr, error) {
			return net.DefaultResolver.LookupNetIP(ctx, "ip", host)
		}
	}
	if hooks.Dial == nil {
		hooks.Dial = (&net.Dialer{Timeout: 10 * time.Second}).DialContext
	}
	var ips []netip.Addr
	if ip, err := netip.ParseAddr(c.Host); err == nil {
		ips = []netip.Addr{ip}
	} else if ips, err = hooks.Lookup(ctx, c.Host); err != nil {
		return nil, ErrConnect
	}
	for _, ip := range ips {
		ip = ip.Unmap()
		if federation.BlockedAddress(ip, c.AllowPrivate) && (!c.AllowPrivate || !ip.IsLoopback()) {
			continue
		}
		if c.Security == config.EmailPlain && !ip.IsLoopback() {
			continue
		}
		conn, err := hooks.Dial(ctx, "tcp", net.JoinHostPort(ip.String(), strconv.Itoa(c.Port)))
		if err == nil {
			return conn, nil
		}
	}
	return nil, ErrConnect
}

// enhancedCode is the RFC 3463 status a mail server puts in front of its words.
var enhancedCode = regexp.MustCompile(`^([245])\.(\d{1,3})\.(\d{1,3})\b`)

// notTheAddress are words of a refusal that is about us, relaying or policy.
var notTheAddress = []string{"relay", "policy", "block", "denied", "not allowed", "not permitted", "authenticat",
	"client", "host", "sender", "spam", "reputation", "rbl", "dnsbl"}

// refusedRcpt sorts the answer to RCPT TO. Only a clear no to that very address is ErrRecipient, because it switches
// the person's alerts off; servers also refuse the client or relaying at this step.
func refusedRcpt(err error) error {
	var p *textproto.Error
	if !errors.As(err, &p) || p.Code < 500 && p.Code != 421 {
		return ErrRefused // for now, or for this address for now
	}
	recipient := false
	if m := enhancedCode.FindStringSubmatch(p.Msg); m != nil {
		// 5.1.x is about the address; 5.1.7 and 5.1.8 are about the sender's.
		recipient = m[1] == "5" && m[2] == "1" && m[3] != "7" && m[3] != "8"
	} else if p.Code == 550 || p.Code == 551 || p.Code == 553 {
		text := strings.ToLower(p.Msg)
		recipient = !slices.ContainsFunc(notTheAddress, func(w string) bool { return strings.Contains(text, w) })
	}
	if recipient && p.Code >= 500 {
		return errors.Join(ErrRecipient, ErrRefused)
	}
	return errors.Join(ErrServer, ErrRefused)
}

// deliver hands one finished message to the mail server. from and to are bare addresses.
func (n *Net) deliver(ctx context.Context, c config.EmailConfig, password, from, to string, msg []byte) error {
	ctx, cancel := context.WithTimeout(ctx, sendTimeout)
	defer cancel()
	conn, err := n.dial(ctx, c)
	if err != nil {
		return err
	}
	defer conn.Close()
	deadline, _ := ctx.Deadline()
	_ = conn.SetDeadline(deadline)

	tlsConfig := &tls.Config{ServerName: c.Host, MinVersion: tls.VersionTLS12}
	if n != nil {
		tlsConfig.RootCAs = n.RootCAs
	}
	if c.Security == config.EmailTLS {
		secured := tls.Client(conn, tlsConfig)
		if err := secured.HandshakeContext(ctx); err != nil {
			return ErrTLS
		}
		conn = secured
	}
	client, err := smtp.NewClient(conn, c.Host)
	if err != nil {
		return ErrConnect
	}
	defer func() { _ = client.Close() }()
	if err := client.Hello("localhost"); err != nil {
		return ErrConnect
	}
	if c.Security == config.EmailStartTLS {
		if ok, _ := client.Extension("STARTTLS"); !ok {
			return ErrTLS // never fall back to sending in the clear
		}
		if err := client.StartTLS(tlsConfig); err != nil {
			return ErrTLS
		}
	}
	if c.Username != "" {
		// PlainAuth itself refuses an unencrypted connection to anything but this machine.
		if err := client.Auth(smtp.PlainAuth("", c.Username, password, c.Host)); err != nil {
			return ErrAuth
		}
	}
	if err := client.Mail(from); err != nil {
		return errors.Join(ErrServer, ErrRefused)
	}
	if err := client.Rcpt(to); err != nil {
		return refusedRcpt(err)
	}
	w, err := client.Data()
	if err != nil {
		return ErrRefused
	}
	if _, err := w.Write(msg); err != nil {
		return ErrConnect
	}
	if err := w.Close(); err != nil {
		var p *textproto.Error
		if errors.As(err, &p) {
			return ErrRefused
		}
		return ErrMaybeSent
	}
	_ = client.Quit()
	return nil
}
