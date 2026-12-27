package api

import (
	"sync"

	"cove/backend/internal/captcha"
	"cove/backend/internal/config"
)

// SettingsInit seeds Settings from the loaded config.
type SettingsInit struct {
	RegistrationMode    string
	MaxFileSizeMB       int
	MaxVideoSizeMB      int
	MaxVideoDurationSec int
	// Uploads and SignupsPerIPPerDay are the space and sign-up limits; zero values mean no limit.
	Uploads            config.UploadsConfig
	SignupsPerIPPerDay int
	CaptchaEnabled     bool
	CaptchaDifficulty  string
	// RetentionMessagesDays is the server-wide message retention in days; 0 keeps messages for ever.
	RetentionMessagesDays int
	// Emoji and Packs are the live emoji-style and sticker-pack settings (zero values mean the config defaults).
	Emoji config.EmojiConfig
	Packs config.PacksConfig
	// Bots is the live Bot API policy (zero value means the safe defaults).
	Bots config.BotsConfig
	// Marketplace is the live Bot Marketplace configuration (zero value means the defaults).
	Marketplace config.MarketplaceConfig
	// Maps is the live maps proxy configuration (zero value means the defaults).
	Maps config.MapsConfig
	// Safety is the live SOS configuration (zero value means the defaults: SOS on, no help channel).
	Safety config.SafetyConfig
	// SafetySet says Safety was given; without it the defaults apply.
	SafetySet bool
	// PasskeysDisabled, RequireProtection and ProtectionDays are the live sign-in rules. The zero value is passkeys
	// on and nobody required; ProtectionDays counts only when RequireProtection is given.
	PasskeysDisabled  bool
	RequireProtection string
	ProtectionDays    int
	// PasswordSignInDisabled and SSOAllowPrivate are the live single sign-on settings.
	PasswordSignInDisabled bool
	SSOAllowPrivate        bool
	// ServerRoom and ServerRoomMax are the live open room settings; a zero size means the config default.
	ServerRoom    bool
	ServerRoomMax int
	// Email is the live mail server of the email alerts.
	Email config.EmailConfig
	// WhisperDisabled switches Whisper off (the zero value keeps it on, so older callers are unaffected).
	WhisperDisabled bool
}

// Settings holds the configuration values that can change while the server
// runs (edited from the admin panel). Request handlers read them through the
// accessors, so a change applies to the very next request without a restart.
// Everything else in config.toml still needs a restart.
type Settings struct {
	mu   sync.RWMutex
	init SettingsInit
}

// NewSettings creates the live settings. An empty or unknown registration
// mode falls back to "open", matching the config default.
func NewSettings(init SettingsInit) *Settings {
	switch init.RegistrationMode {
	case config.RegistrationOpen, config.RegistrationInviteOnly, config.RegistrationClosed:
	default:
		init.RegistrationMode = config.RegistrationOpen
	}
	if init.Maps.TileURL == "" {
		init.Maps = config.DefaultMaps()
	}
	if init.RequireProtection == "" {
		init.RequireProtection, init.ProtectionDays = config.ProtectNobody, config.DefaultProtectionDays
	}
	if !init.SafetySet {
		init.Safety = config.DefaultSafety()
	}
	return &Settings{init: init}
}

// SignIn returns whether passkeys are switched on, who must protect their account and in how many days.
func (s *Settings) SignIn() (passkeys bool, require string, days int) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return !s.init.PasskeysDisabled, s.init.RequireProtection, s.init.ProtectionDays
}

// SetSignIn replaces the sign-in rules. It reports whether passkeys were switched, and whether what counts as
// covered or protected changed.
func (s *Settings) SetSignIn(passkeys bool, require string, days int) (passkeysChanged, rulesChanged bool) {
	if require == "" {
		require = config.ProtectNobody
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	passkeysChanged = s.init.PasskeysDisabled == passkeys
	rulesChanged = passkeysChanged || s.init.RequireProtection != require
	s.init.PasskeysDisabled, s.init.RequireProtection, s.init.ProtectionDays = !passkeys, require, days
	return passkeysChanged, rulesChanged
}

// SSO returns whether the password switch is on and whether providers may be in the private network.
func (s *Settings) SSO() (passwordSignIn, allowPrivate bool) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return !s.init.PasswordSignInDisabled, s.init.SSOAllowPrivate
}

// SetSSO replaces the single sign-on settings.
func (s *Settings) SetSSO(passwordSignIn, allowPrivate bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.init.PasswordSignInDisabled, s.init.SSOAllowPrivate = !passwordSignIn, allowPrivate
}

// ServerRoom returns whether the open room is on and how many people fit in it.
func (s *Settings) ServerRoom() (on bool, limit int) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	limit = s.init.ServerRoomMax
	if limit == 0 {
		limit = config.DefaultServerRoomMax
	}
	return s.init.ServerRoom, limit
}

// SetServerRoom replaces the open room settings and reports whether it was switched on or off.
func (s *Settings) SetServerRoom(on bool, limit int) (toggled bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	toggled = s.init.ServerRoom != on
	s.init.ServerRoom, s.init.ServerRoomMax = on, limit
	return toggled
}

// Email returns the live mail server settings.
func (s *Settings) Email() config.EmailConfig {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.init.Email
}

// SetEmail replaces the mail server settings and reports whether email alerts were switched on or off.
func (s *Settings) SetEmail(e config.EmailConfig) (toggled bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	toggled = s.init.Email.Enabled != e.Enabled
	s.init.Email = e
	return toggled
}

// email is the mail server configuration the handlers use; a Handler built without live settings has it off.
func (h *Handler) email() config.EmailConfig {
	if h.Settings == nil {
		return config.EmailConfig{}
	}
	return h.Settings.Email()
}

// Maps returns the live maps proxy configuration.
func (s *Settings) Maps() config.MapsConfig {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.init.Maps
}

// SetMaps replaces the maps configuration and reports whether anything clients read changed (on or off, the credit
// line, the offline-area settings or the cache lifetime). An invalid configuration is ignored.
func (s *Settings) SetMaps(m config.MapsConfig) (toggled bool) {
	if config.ValidateMaps(m) != nil {
		return false
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	old := s.init.Maps
	toggled = old.Enabled != m.Enabled || old.Attribution != m.Attribution || old.CacheDays != m.CacheDays ||
		old.AreaCache != m.AreaCache || old.AreaRadiusKM != m.AreaRadiusKM || old.AreaMaxZoom != m.AreaMaxZoom
	s.init.Maps = m
	return toggled
}

// maps is the maps configuration the handlers use; a Handler built without live settings gets the defaults.
func (h *Handler) maps() config.MapsConfig {
	if h.Settings == nil {
		return config.DefaultMaps()
	}
	return h.Settings.Maps()
}

// Safety returns the live SOS configuration.
func (s *Settings) Safety() config.SafetyConfig {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.init.Safety
}

// SetSafety replaces the SOS configuration and reports whether SOS was turned on or off by the change. An invalid
// configuration is ignored.
func (s *Settings) SetSafety(c config.SafetyConfig) (toggled bool) {
	if config.ValidateSafety(c) != nil {
		return false
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	toggled = s.init.Safety.SOSEnabled != c.SOSEnabled
	s.init.Safety = c
	return toggled
}

// safety is the SOS configuration the handlers use; a Handler built without live settings gets the defaults.
func (h *Handler) safety() config.SafetyConfig {
	if h.Settings == nil {
		return config.DefaultSafety()
	}
	return h.Settings.Safety()
}

// RegistrationMode returns "open", "invite_only" or "closed".
func (s *Settings) RegistrationMode() string {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.init.RegistrationMode
}

// SetRegistrationMode updates the mode; invalid values are ignored and reported.
func (s *Settings) SetRegistrationMode(mode string) bool {
	switch mode {
	case config.RegistrationOpen, config.RegistrationInviteOnly, config.RegistrationClosed:
	default:
		return false
	}
	s.mu.Lock()
	s.init.RegistrationMode = mode
	s.mu.Unlock()
	return true
}

// Captcha returns whether sign-up needs a solved challenge and how large the search range is.
func (s *Settings) Captcha() (enabled bool, maxNumber int) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.init.CaptchaEnabled, captcha.MaxNumberFor(s.init.CaptchaDifficulty)
}

// SetCaptcha updates the sign-up check; an unknown difficulty is ignored and the previous one kept.
func (s *Settings) SetCaptcha(enabled bool, difficulty string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.init.CaptchaEnabled = enabled
	if captcha.ValidDifficulty(difficulty) {
		s.init.CaptchaDifficulty = difficulty
	}
}

// Limits returns the upload and video limits currently in force.
func (s *Settings) Limits() (maxFileMB, maxVideoMB, maxVideoSec int) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.init.MaxFileSizeMB, s.init.MaxVideoSizeMB, s.init.MaxVideoDurationSec
}

// SetLimits replaces the upload and video limits; non-positive values are ignored.
func (s *Settings) SetLimits(maxFileMB, maxVideoMB, maxVideoSec int) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if maxFileMB > 0 {
		s.init.MaxFileSizeMB = maxFileMB
	}
	if maxVideoMB > 0 {
		s.init.MaxVideoSizeMB = maxVideoMB
	}
	if maxVideoSec > 0 {
		s.init.MaxVideoDurationSec = maxVideoSec
	}
}

// Uploads returns the space limits of uploaded files and the sign-ups allowed per internet address a day.
func (s *Settings) Uploads() (config.UploadsConfig, int) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.init.Uploads, s.init.SignupsPerIPPerDay
}

// SetUploads replaces the upload space limits and the daily sign-up cap.
func (s *Settings) SetUploads(u config.UploadsConfig, signupsPerIP int) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.init.Uploads, s.init.SignupsPerIPPerDay = u, signupsPerIP
}

// registrationMode is the mode the handlers use; handlers built without
// Settings (older tests, tools) behave as an open server.
func (h *Handler) registrationMode() string {
	if h.Settings == nil {
		return config.RegistrationOpen
	}
	return h.Settings.RegistrationMode()
}

// limits returns the upload/video limits: live settings when present,
// otherwise the values the Handler was built with.
func (h *Handler) limits() (maxFileMB, maxVideoMB, maxVideoSec int) {
	if h.Settings != nil {
		return h.Settings.Limits()
	}
	return h.MaxFileSizeMB, h.MaxVideoSizeMB, h.MaxVideoDurationSec
}

// Bots returns the live Bot API policy; a Settings built without one reports the safe defaults.
func (s *Settings) Bots() config.BotsConfig {
	s.mu.RLock()
	defer s.mu.RUnlock()
	if s.init.Bots.Creation == "" {
		return config.DefaultBots()
	}
	return s.init.Bots
}

// Marketplace returns the live Bot Marketplace configuration; a Settings built without one reports the defaults.
func (s *Settings) Marketplace() config.MarketplaceConfig {
	s.mu.RLock()
	defer s.mu.RUnlock()
	if s.init.Marketplace.URL == "" {
		return config.DefaultMarketplace()
	}
	return s.init.Marketplace
}

// SetMarketplace replaces the Bot Marketplace configuration. An invalid one is ignored.
func (s *Settings) SetMarketplace(m config.MarketplaceConfig) {
	if config.ValidateMarketplace(m) != nil {
		return
	}
	s.mu.Lock()
	s.init.Marketplace = m
	s.mu.Unlock()
}

// RetentionDays returns the server-wide message retention in days (0 = keep for ever).
func (s *Settings) RetentionDays() int {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.init.RetentionMessagesDays
}

// SetRetentionDays changes the server-wide retention. Values outside 0..36500 are ignored.
func (s *Settings) SetRetentionDays(days int) {
	if days < 0 || days > 36500 {
		return
	}
	s.mu.Lock()
	s.init.RetentionMessagesDays = days
	s.mu.Unlock()
}

// SetBots replaces the Bot API policy. An invalid policy is ignored so a bad value never opens the API wider.
func (s *Settings) SetBots(b config.BotsConfig) {
	if config.ValidateBots(b) != nil {
		return
	}
	s.mu.Lock()
	s.init.Bots = b
	s.mu.Unlock()
}

// retentionDays is the server-wide retention the handlers report: the live setting when there is one, otherwise the
// value the Handler was built with.
func (h *Handler) retentionDays() int {
	if h.Settings == nil {
		return h.RetentionMessagesDays
	}
	return h.Settings.RetentionDays()
}

// botSettings is the policy the handlers use; a Handler built without live settings gets the defaults.
func (h *Handler) botSettings() config.BotsConfig {
	if h.Settings == nil {
		return config.DefaultBots()
	}
	return h.Settings.Bots()
}

// WhisperEnabled reports whether Whisper (end-to-end encrypted secret chats) is switched on.
func (s *Settings) WhisperEnabled() bool {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return !s.init.WhisperDisabled
}

// SetWhisperEnabled switches Whisper on or off and reports whether the value changed.
func (s *Settings) SetWhisperEnabled(on bool) (changed bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	changed = s.init.WhisperDisabled == on
	s.init.WhisperDisabled = !on
	return changed
}

// whisperEnabled is what the handlers use; a Handler built without live settings has Whisper on.
func (h *Handler) whisperEnabled() bool {
	return h.Settings == nil || h.Settings.WhisperEnabled()
}
