package config

import (
	"fmt"
	"unicode/utf8"
)

// SafetyConfig controls SOS and emergency contacts. Both keys are editable from the admin panel and applied live.
// With SOSEnabled false the /api/safety endpoints answer 404 sos_disabled and the `sos` capability is gone; nothing is
// deleted, so turning it on again brings every emergency contact back.
type SafetyConfig struct {
	SOSEnabled bool `toml:"sos_enabled"`
	// HelpChannelID is a channel (for example a campus or company safety team) every SOS is also posted in. Empty means
	// SOS goes only to the person's accepted emergency contacts. It must be a channel of this server.
	HelpChannelID string `toml:"help_channel_id"`
}

// DefaultSafety has SOS on and no help channel.
func DefaultSafety() SafetyConfig { return SafetyConfig{SOSEnabled: true} }

// MaxHelpChannelIDLen bounds the help channel id.
const MaxHelpChannelIDLen = 64

// ValidateSafety checks a safety configuration.
func ValidateSafety(s SafetyConfig) error {
	if utf8.RuneCountInString(s.HelpChannelID) > MaxHelpChannelIDLen {
		return fmt.Errorf("config: safety.help_channel_id is too long")
	}
	return nil
}
