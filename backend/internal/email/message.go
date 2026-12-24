package email

import (
	"bytes"
	"crypto/rand"
	"encoding/hex"
	"fmt"
	"html"
	"mime"
	"mime/multipart"
	"mime/quotedprintable"
	"net/mail"
	"net/textproto"
	"strings"
	"time"
)

// content is one mail before it is written out. Nothing in it comes from another person: no names, chat titles or
// message text, so there is nothing to inject and nothing private to leak.
type content struct {
	subject string
	// server is this server's name. The first line is the heading, the others are paragraphs; button and link add the
	// "Open Cove" button; why is the small print with stopLink.
	server   string
	lines    []string
	button   string
	link     string
	why      string
	stopText string
	stopLink string
	rtl      bool
}

func (c content) plain() string {
	var b strings.Builder
	for _, l := range c.lines {
		b.WriteString(l + "\r\n\r\n")
	}
	if c.link != "" {
		b.WriteString(c.button + ": " + c.link + "\r\n\r\n")
	}
	b.WriteString("-- \r\n" + c.server + "\r\n")
	if c.stopLink != "" {
		b.WriteString(c.why + "\r\n" + c.stopText + ": " + c.stopLink + "\r\n")
	}
	return b.String()
}

// html is the card from the design: the server's name, a heading, the text and the button. It has no images and loads
// nothing, so opening it tells nobody. Tables and inline styles, because mail apps drop the rest.
func (c content) html() string {
	dir, align := "ltr", "left"
	if c.rtl {
		dir, align = "rtl", "right"
	}
	const font = "font-family:-apple-system,'Segoe UI',Roboto,Tahoma,Arial,sans-serif;"
	esc := html.EscapeString
	var b strings.Builder
	p := func(style, inner string) {
		b.WriteString(`<p style="margin:0 0 16px;` + style + `">` + inner + "</p>")
	}
	b.WriteString(`<!DOCTYPE html><html dir="` + dir + `"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="color-scheme" content="light"></head>` +
		`<body style="margin:0;padding:0;background:#efe8dc"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#efe8dc"><tr><td align="center" style="padding:24px 12px">` +
		`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:440px;background:#f9f6f0;border:1px solid #ddd3c2;border-radius:12px"><tr><td dir="` + dir + `" align="` + align + `" style="padding:28px;` + font + `font-size:15px;line-height:23px;color:#16263b">`)
	p("font-weight:600", esc(c.server))
	for i, l := range c.lines {
		if i == 0 {
			b.WriteString(`<h1 style="margin:0 0 12px;font-size:22px;line-height:30px;font-weight:600;color:#16263b">` + esc(l) + "</h1>")
			continue
		}
		p("color:#4d5b6b", esc(l))
	}
	if c.link != "" {
		p("", `<a href="`+esc(c.link)+`" style="display:inline-block;padding:9px 16px;border-radius:8px;background:#2f5d8c;color:#ffffff;font-weight:600;text-decoration:none">`+esc(c.button)+"</a>")
	}
	if c.stopLink != "" {
		b.WriteString(`<p style="margin:20px 0 0;padding-top:14px;border-top:1px solid #ddd3c2;font-size:12px;line-height:18px;color:#4d5b6b">` + esc(c.why) +
			` <a href="` + esc(c.stopLink) + `" style="color:#2f5d8c;font-weight:600;text-decoration:none">` + esc(c.stopText) + "</a></p>")
	}
	b.WriteString("</td></tr></table></td></tr></table></body></html>")
	return b.String()
}

// build writes the whole message. from and to were checked (parseFrom, ValidAddress) and are serialised by
// net/mail; the subject is encoded; the only other header values are the server's own.
func (c content) build(from *mail.Address, to string, now time.Time) ([]byte, error) {
	var id [16]byte
	if _, err := rand.Read(id[:]); err != nil {
		return nil, err
	}
	var body bytes.Buffer
	mw := multipart.NewWriter(&body)
	for _, part := range []struct{ kind, text string }{{"text/plain", c.plain()}, {"text/html", c.html()}} {
		w, err := mw.CreatePart(textproto.MIMEHeader{
			"Content-Type":              {part.kind + "; charset=utf-8"},
			"Content-Transfer-Encoding": {"quoted-printable"},
		})
		if err != nil {
			return nil, err
		}
		q := quotedprintable.NewWriter(w)
		if _, err := q.Write([]byte(part.text)); err != nil {
			return nil, err
		}
		if err := q.Close(); err != nil {
			return nil, err
		}
	}
	if err := mw.Close(); err != nil {
		return nil, err
	}
	var out bytes.Buffer
	header := func(name, value string) { fmt.Fprintf(&out, "%s: %s\r\n", name, value) }
	header("From", from.String())
	header("To", (&mail.Address{Address: to}).String())
	header("Subject", mime.QEncoding.Encode("utf-8", c.subject))
	header("Date", now.UTC().Format(time.RFC1123Z))
	header("Message-ID", "<"+hex.EncodeToString(id[:])+from.Address[strings.LastIndexByte(from.Address, '@'):]+">")
	header("Auto-Submitted", "auto-generated")
	if c.stopLink != "" {
		header("List-Unsubscribe", "<"+c.stopLink+">")
		header("List-Unsubscribe-Post", "List-Unsubscribe=One-Click")
	}
	header("MIME-Version", "1.0")
	header("Content-Type", `multipart/alternative; boundary="`+mw.Boundary()+`"`)
	out.WriteString("\r\n")
	out.Write(body.Bytes())
	return out.Bytes(), nil
}
