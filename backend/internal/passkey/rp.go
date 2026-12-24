// Package passkey holds what passkey sign-in needs around the WebAuthn library: the relying party the config
// describes and the sealed state of one ceremony.
package passkey

import (
	"net"
	"net/url"
	"strings"

	"github.com/go-webauthn/webauthn/protocol"
	"github.com/go-webauthn/webauthn/webauthn"
)

// RP is the relying party: the host passkeys are tied to and the web addresses that may use them.
type RP struct {
	ID string
	// Origins lists the accepted origins; the first one is the address apps open in the browser.
	Origins []string
}

// Relying reads the relying party from server.frontend_origin (a comma-separated list), never from a request. The
// first usable entry decides the host; ok is false when there is none.
func Relying(frontendOrigins string, dev bool) (rp RP, ok bool) {
	for _, entry := range strings.Split(frontendOrigins, ",") {
		origin, host, usable := parseOrigin(strings.TrimSpace(entry), dev)
		if !usable {
			continue
		}
		if rp.ID == "" {
			rp.ID = host
		}
		if host == rp.ID {
			rp.Origins = append(rp.Origins, origin)
		}
	}
	return rp, rp.ID != ""
}

// parseOrigin accepts https with a host name, and http://localhost in development. It returns the origin the way a
// browser writes it: lower case, without the default port.
func parseOrigin(entry string, dev bool) (origin, host string, ok bool) {
	u, err := url.Parse(entry)
	if err != nil || u.User != nil || (u.Path != "" && u.Path != "/") || u.RawQuery != "" || u.Fragment != "" {
		return "", "", false
	}
	scheme := strings.ToLower(u.Scheme)
	host = strings.ToLower(u.Hostname())
	if host == "" || net.ParseIP(host) != nil || strings.Contains(host, "*") || protocol.ValidateRPID(host) != nil {
		return "", "", false
	}
	port := u.Port()
	switch {
	case scheme == "https":
		if port == "443" {
			port = ""
		}
	case scheme == "http" && dev && host == "localhost":
		if port == "80" {
			port = ""
		}
	default:
		return "", "", false
	}
	origin = scheme + "://" + host
	if port != "" {
		origin += ":" + port
	}
	return origin, host, true
}

// Library returns the WebAuthn library set up for this relying party: no attestation, a passkey stored on the
// authenticator, and user verification always.
func (rp RP) Library() (*webauthn.WebAuthn, error) {
	required := true
	return webauthn.New(&webauthn.Config{
		RPID:                  rp.ID,
		RPDisplayName:         "Cove",
		RPOrigins:             rp.Origins,
		AttestationPreference: protocol.PreferNoAttestation,
		AuthenticatorSelection: protocol.AuthenticatorSelection{
			RequireResidentKey: &required,
			ResidentKey:        protocol.ResidentKeyRequirementRequired,
			UserVerification:   protocol.VerificationRequired,
		},
		// Some password managers add extension results nobody asked for. Cove uses no extension.
		ExtensionsUnsolicitedOutputPolicy: protocol.UnsolicitedOutputPolicyIgnore,
	})
}
