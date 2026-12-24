package sso

import (
	"errors"
	"net"
	"net/url"
	"strings"
)

// MaxIssuer bounds a stored issuer address.
const MaxIssuer = 512

// ErrIssuer is returned for an issuer address that cannot be used.
var ErrIssuer = errors.New("sso: the issuer must be an https address with a host name")

// CheckIssuer accepts https with a host name, and http://localhost in development. local reports the latter.
func CheckIssuer(issuer string, dev bool) (local bool, err error) {
	u, err := url.Parse(issuer)
	if err != nil || len(issuer) > MaxIssuer || u.User != nil || u.RawQuery != "" || u.ForceQuery || u.Fragment != "" || u.Opaque != "" {
		return false, ErrIssuer
	}
	host := strings.ToLower(strings.TrimSuffix(u.Hostname(), "."))
	switch {
	case u.Scheme == "http" && dev && host == "localhost":
		return true, nil
	case u.Scheme != "https", host == "", net.ParseIP(host) != nil, strings.Contains(host, "%"),
		host == "localhost", strings.HasSuffix(host, ".localhost"):
		return false, ErrIssuer
	}
	return false, nil
}
