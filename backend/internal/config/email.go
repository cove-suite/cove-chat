package config

import (
	"fmt"
	"slices"
)

// EmailConfig is the mail server the offline email alerts are sent through (docs/email.md). It is changed in Server
// admin through /api/admin/email, which keeps the password sealed in the database and wants a test first;
// allow_private is an ordinary setting of the config panel.
type EmailConfig struct {
	Enabled  bool   `toml:"enabled"`
	Host     string `toml:"host"`
	Port     int    `toml:"port"`
	Security string `toml:"security"`
	Username string `toml:"username"`
	From     string `toml:"from"`
	// ServerURL is the address people open Cove at; the emails link to it.
	ServerURL string `toml:"server_url"`
	// AllowPrivate lets the mail server be in the own network or on this machine.
	AllowPrivate bool `toml:"allow_private"`
}

// The ways of securing the connection to the mail server. EmailPlain is for a mail server on this machine only.
const (
	EmailStartTLS = "starttls"
	EmailTLS      = "tls"
	EmailPlain    = "none"
)

// DefaultEmail is switched off, with the usual submission port.
func DefaultEmail() EmailConfig { return EmailConfig{Port: 587, Security: EmailStartTLS} }

func validateEmailConfig(e EmailConfig) error {
	if e.Security != "" && !slices.Contains([]string{EmailStartTLS, EmailTLS, EmailPlain}, e.Security) {
		return fmt.Errorf("config: email.security must be starttls, tls or none")
	}
	if e.Port < 0 || e.Port > 65535 {
		return fmt.Errorf("config: email.port is out of range")
	}
	return nil
}
