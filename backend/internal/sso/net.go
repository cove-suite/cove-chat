// Package sso holds what single sign-on needs around the OpenID Connect libraries: the guarded connection to a
// provider, the sealed state of one sign-in and the cleaning of names.
package sso

import (
	"context"
	"crypto/tls"
	"crypto/x509"
	"errors"
	"fmt"
	"net"
	"net/http"
	"net/netip"
	"time"

	"cove/backend/internal/federation"
)

const (
	requestTimeout = 10 * time.Second
	maxResponse    = 1 << 20
)

// ErrBlockedAddress is returned for a provider address that must not be connected to.
var ErrBlockedAddress = errors.New("sso: the address is not allowed (private, loopback or reserved)")

// Net is how providers are reached. The fields are hooks for tests; the zero value uses the system resolver,
// dialer and certificate roots. The address check is not replaceable.
type Net struct {
	Lookup func(ctx context.Context, host string) ([]netip.Addr, error)
	// Dial connects to an address that passed the check.
	Dial    func(ctx context.Context, network, address string) (net.Conn, error)
	RootCAs *x509.CertPool
}

// Policy says what one provider may be.
type Policy struct {
	// AllowPrivate opens private networks (not loopback or link-local).
	AllowPrivate bool
	// DevLocalhost allows http://localhost and loopback, for the name "localhost" only.
	DevLocalhost bool
}

// Client makes the HTTP client for one provider. The address is checked when it is dialled, after name resolution,
// so a name that changes between two requests gains nothing. Redirects are followed only on the same host.
func (n *Net) Client(p Policy) *http.Client {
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
		hooks.Dial = (&net.Dialer{Timeout: requestTimeout}).DialContext
	}
	transport := &http.Transport{
		Proxy:             nil,
		DisableKeepAlives: true,
		ForceAttemptHTTP2: true,
		DialContext: func(ctx context.Context, network, address string) (net.Conn, error) {
			host, port, err := net.SplitHostPort(address)
			if err != nil {
				return nil, err
			}
			var ips []netip.Addr
			if ip, perr := netip.ParseAddr(host); perr == nil {
				ips = []netip.Addr{ip}
			} else if ips, err = hooks.Lookup(ctx, host); err != nil {
				return nil, err
			}
			last := ErrBlockedAddress
			for _, ip := range ips {
				ip = ip.Unmap()
				local := p.DevLocalhost && host == "localhost" && ip.IsLoopback()
				if !local && federation.BlockedAddress(ip, p.AllowPrivate) {
					continue
				}
				c, err := hooks.Dial(ctx, network, net.JoinHostPort(ip.String(), port))
				if err == nil {
					return c, nil
				}
				last = err
			}
			return nil, last
		},
		TLSClientConfig:        &tls.Config{MinVersion: tls.VersionTLS12, RootCAs: hooks.RootCAs},
		TLSHandshakeTimeout:    requestTimeout,
		ResponseHeaderTimeout:  requestTimeout,
		MaxResponseHeaderBytes: 16 << 10,
	}
	return &http.Client{
		Transport: guarded{transport, p},
		Timeout:   requestTimeout,
		CheckRedirect: func(req *http.Request, via []*http.Request) error {
			first := via[0]
			if len(via) > 3 || first.Method != http.MethodGet || req.URL.Scheme != first.URL.Scheme || req.URL.Host != first.URL.Host {
				return errors.New("sso: redirect refused")
			}
			return nil
		},
	}
}

// guarded refuses plain HTTP and caps the size of every answer.
type guarded struct {
	next   http.RoundTripper
	policy Policy
}

func (g guarded) RoundTrip(r *http.Request) (*http.Response, error) {
	if !g.policy.secure(r.URL.Scheme, r.URL.Hostname()) {
		return nil, fmt.Errorf("sso: %s addresses are not allowed", r.URL.Scheme)
	}
	res, err := g.next.RoundTrip(r)
	if err != nil {
		return nil, err
	}
	res.Body = http.MaxBytesReader(nil, res.Body, maxResponse)
	return res, nil
}

func (p Policy) secure(scheme, host string) bool {
	return scheme == "https" || scheme == "http" && p.DevLocalhost && host == "localhost"
}
