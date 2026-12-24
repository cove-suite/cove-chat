package api

import (
	"net/http"

	"cove/backend/internal/apistd"
	"cove/backend/internal/logger"
)

// VersionResponse represents the standard server response for the version API. version and udp_port predate the
// API standard and stay so old clients keep working; the rest is additive (docs/api-standard.md).
type VersionResponse struct {
	Version string `json:"version" example:"V1.0.0"`
	UDPPort int    `json:"udp_port" example:"9090"`
	// APIVersion is the integer client/server contract version, bumped only on breaking changes.
	APIVersion int `json:"api_version" example:"2"`
	// MinClientVersion is the oldest client semver the admin supports; empty when none is set.
	MinClientVersion string `json:"min_client_version" example:"0.9.0"`
	// Capabilities names the optional features this server supports; clients gate UI on these, not on versions.
	Capabilities []string `json:"capabilities" example:"invite_messages,whisper,webrtc_sfu"`
	// AppSignInURL is the page desktop and Android apps open in the browser to sign in; only with `passkeys`.
	AppSignInURL string `json:"app_sign_in_url,omitempty" example:"https://chat.example.com/app-sign-in"`
	// SignIn says how people can sign in. Missing (an older server) means password only.
	SignIn SignInMethods `json:"sign_in"`
	// MapsAttribution is the credit line clients draw on every map; present only while the `maps` capability is.
	MapsAttribution string `json:"maps_attribution,omitempty" example:"© OpenStreetMap"`
	// MapsAreaCache is true while the server warms its tile cache around shared places (`[maps] area_cache`); clients then
	// report the places they see (`POST /api/maps/area`) and keep the surrounding radius and zoom range for offline.
	MapsAreaCache bool `json:"maps_area_cache,omitempty" example:"true"`
	// MapsAreaRadiusKM and MapsAreaMaxZoom describe the warmed area, so a client keeping maps offline uses the same bounds.
	MapsAreaRadiusKM int `json:"maps_area_radius_km,omitempty" example:"2"`
	MapsAreaMaxZoom  int `json:"maps_area_max_zoom,omitempty" example:"16"`
	// MapsCacheDays is how long a tile stays valid, in days; clients refresh their own tile cache on the same schedule.
	MapsCacheDays int `json:"maps_cache_days,omitempty" example:"7"`
}

// SignInMethods is what the sign-in screen offers besides passkeys.
type SignInMethods struct {
	// Password is false while password sign-in is off; the owner can still use one.
	Password bool             `json:"password"`
	SSO      []SSOButtonEntry `json:"sso"`
}

// SSOButtonEntry is one "Continue with <name>" button.
type SSOButtonEntry struct {
	ID   string `json:"id"`
	Name string `json:"name" example:"Keycloak"`
}

func (h *Handler) signInMethods() SignInMethods {
	out := SignInMethods{Password: true, SSO: []SSOButtonEntry{}}
	list, err := h.enabledProviders()
	var off bool
	if err == nil {
		off, err = h.passwordsOff()
	}
	if err != nil {
		logger.Warnf("api: read the sign-in providers: %v", err)
		return out
	}
	out.Password = !off
	for _, p := range list {
		out.SSO = append(out.SSO, SSOButtonEntry{ID: p.ID, Name: p.Name})
	}
	return out
}

// GetVersion godoc
//
//	@Summary     Get the current server build version
//	@Description Returns the semantic version of the Cove backend currently running, the API version,
//	@Description the minimum supported client version and the capabilities the server advertises.
//	@Description In `voice.mode = "raw_udp"` the capabilities include `raw_udp_voice` and `raw_udp_media` (calls over the encrypted
//	@Description UDP media protocol, native clients only; see docs/udp-media.md) and omit `webrtc_sfu`.
//	@Description **Access:** Public.
//	@Tags        system
//	@Produce     json
//	@Success     200 {object} VersionResponse
//	@Router      /api/version [get]
func (h *Handler) GetVersion(w http.ResponseWriter, r *http.Request) {
	res := VersionResponse{
		Version:          appVersion,
		UDPPort:          h.UDPPort,
		APIVersion:       apistd.APIVersion,
		MinClientVersion: h.MinClientVersion,
		Capabilities:     h.capabilities(),
		SignIn:           h.signInMethods(),
	}
	var info apistd.ServerInfo
	h.FillMapsInfo(&info)
	res.MapsAttribution, res.MapsCacheDays = info.MapsAttribution, info.MapsCacheDays
	res.MapsAreaCache, res.MapsAreaRadiusKM, res.MapsAreaMaxZoom = info.MapsAreaCache, info.MapsAreaRadiusKM, info.MapsAreaMaxZoom
	if rp, ok := h.passkeyRP(); ok {
		res.AppSignInURL = rp.Origins[0] + "/app-sign-in"
	}
	writeJSON(w, http.StatusOK, res)
}

// FillMapsInfo adds the maps fields clients read from /api/version and the WebSocket hello; nothing while maps are off.
func (h *Handler) FillMapsInfo(info *apistd.ServerInfo) {
	m := h.maps()
	if !m.Enabled {
		return
	}
	info.MapsAttribution = m.Attribution
	info.MapsCacheDays = m.CacheDays
	if m.AreaCache {
		info.MapsAreaCache, info.MapsAreaRadiusKM, info.MapsAreaMaxZoom = true, m.AreaRadiusKM, m.AreaMaxZoom
	}
}

// capabilities lists the optional features switched on right now.
func (h *Handler) capabilities() []string {
	caps := apistd.CapabilitiesForMode(h.VoiceMode)
	if !h.whisperEnabled() {
		caps = apistd.WithoutCapability(caps, apistd.CapWhisper)
	}
	return append(caps, h.OptionalCapabilities()...)
}

// OptionalCapabilities lists the features that depend on this server's settings. /api/version and the WebSocket hello
// both use it: a client replaces the first list with the second, so a feature missing from one would disappear.
func (h *Handler) OptionalCapabilities() []string {
	var caps []string
	if h.maps().Enabled {
		caps = append(caps, apistd.CapMaps)
	}
	if h.safety().SOSEnabled {
		caps = append(caps, apistd.CapSOS)
	}
	if h.Federation.Enabled() {
		caps = append(caps, apistd.CapFederation)
	}
	if h.PasskeysAvailable() {
		caps = append(caps, apistd.CapPasskeys)
	}
	if h.EmailAlertsAvailable() {
		caps = append(caps, apistd.CapEmailAlerts)
	}
	if h.ServerRoomAvailable() {
		caps = append(caps, apistd.CapServerRoom)
	}
	if cfg := h.botSettings(); cfg.Enabled && cfg.Uploads.Enabled {
		caps = append(caps, apistd.CapBotUploads)
		if cfg.Uploads.CodeEnabled {
			caps = append(caps, apistd.CapBotCode)
		}
	}
	return append(caps, apistd.CapPlugins)
}
