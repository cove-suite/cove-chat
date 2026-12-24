package main

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"errors"
	"html"
	"io"
	"log"
	"net"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"time"

	wruntime "github.com/wailsapp/wails/v2/pkg/runtime"
)

// App sign-in: passkeys (and later single sign-on) are tied to the server's web address, so the person signs in
// with their own browser and it comes back to a listener on this computer with a one-time code.

const appSignInTimeout = 5 * time.Minute

var (
	errSignInCancelled = errors.New("cancelled")
	errSignInTimedOut  = errors.New("timed out")
	errSignInAddress   = errors.New("the sign-in address must use https")
	errSignInServer    = errors.New("the address is not on this server")
)

type appSignInState struct {
	mu     sync.Mutex
	cancel context.CancelFunc
	// Replaced by tests; zero and nil mean the real ones.
	openURL func(string)
	timeout time.Duration
}

// AppSignIn opens signInURL in the person's browser and waits for it to come back. It returns the one-time "code"
// and the "verifier" that goes with it. A single sign-on address (to=app) must be on the server in use and gets the
// port as "port"; the passkey page gets it as "to". done is the line, in the app's language, shown in the browser afterwards.
// Only one runs at a time: a new call ends the one before it.
func (a *App) AppSignIn(signInURL, done string) (map[string]string, error) {
	target, err := appSignInAddress(signInURL)
	if err != nil {
		return nil, err
	}
	sso := target.Query().Get("to") == "app"
	if sso && !a.onServer(target) {
		return nil, errSignInServer
	}
	verifier, state := randomToken(32), randomToken(16)

	listener, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		return nil, err
	}
	port := listener.Addr().(*net.TCPAddr).Port

	timeout := a.signIn.timeout
	if timeout == 0 {
		timeout = appSignInTimeout
	}
	ctx, cancel := context.WithTimeout(context.Background(), timeout)
	defer cancel()
	a.signIn.mu.Lock()
	if a.signIn.cancel != nil {
		a.signIn.cancel()
	}
	a.signIn.cancel = cancel
	a.signIn.mu.Unlock()

	codes := make(chan string, 1)
	server := &http.Server{
		Handler:           appSignInHandler(state, done, codes),
		ReadHeaderTimeout: 5 * time.Second,
		ErrorLog:          log.New(io.Discard, "", 0),
	}
	go func() { _ = server.Serve(listener) }()
	defer func() {
		// Lets the page that answered reach the browser before the listener goes.
		grace, stop := context.WithTimeout(context.Background(), 2*time.Second)
		defer stop()
		if server.Shutdown(grace) != nil {
			_ = server.Close()
		}
	}()

	challenge := sha256.Sum256([]byte(verifier))
	query := target.Query()
	query.Set("challenge", base64.RawURLEncoding.EncodeToString(challenge[:]))
	query.Set("state", state)
	portName := "to"
	if sso {
		portName = "port"
	}
	query.Set(portName, strconv.Itoa(port))
	target.RawQuery = query.Encode()
	a.openInBrowser(target.String())

	select {
	case code := <-codes:
		return map[string]string{"code": code, "verifier": verifier}, nil
	case <-ctx.Done():
		if errors.Is(ctx.Err(), context.DeadlineExceeded) {
			return nil, errSignInTimedOut
		}
		return nil, errSignInCancelled
	}
}

// CancelAppSignIn stops waiting for the browser.
func (a *App) CancelAppSignIn() {
	a.signIn.mu.Lock()
	defer a.signIn.mu.Unlock()
	if a.signIn.cancel != nil {
		a.signIn.cancel()
		a.signIn.cancel = nil
	}
}

func (a *App) openInBrowser(address string) {
	if a.signIn.openURL != nil {
		a.signIn.openURL(address)
		return
	}
	wruntime.BrowserOpenURL(a.ctx, address)
}

// OpenServerPage opens a page of the server in use in the person's browser: linking, confirming or testing a
// sign-in provider. Nothing else is opened.
func (a *App) OpenServerPage(address string) error {
	target, err := appSignInAddress(address)
	if err != nil {
		return err
	}
	if !a.onServer(target) {
		return errSignInServer
	}
	a.openInBrowser(target.String())
	return nil
}

func (a *App) onServer(target *url.URL) bool {
	server, err := url.Parse(a.config.ServerURL)
	return err == nil && server.Host != "" && strings.EqualFold(server.Scheme, target.Scheme) && strings.EqualFold(server.Host, target.Host)
}

// appSignInAddress accepts https, and http only for this computer. The address comes from the server.
func appSignInAddress(raw string) (*url.URL, error) {
	u, err := url.Parse(raw)
	if err != nil || u.Host == "" || u.User != nil {
		return nil, errSignInAddress
	}
	host := u.Hostname()
	local := host == "localhost" || host == "127.0.0.1" || host == "::1" || strings.HasSuffix(host, ".localhost")
	if u.Scheme == "https" && host != "" || u.Scheme == "http" && local {
		return u, nil
	}
	return nil, errSignInAddress
}

// appSignInHandler answers only GET /done with the right state, and passes the first code on.
func appSignInHandler(state, done string, codes chan<- string) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet || r.URL.Path != "/done" {
			http.NotFound(w, r)
			return
		}
		query := r.URL.Query()
		code := query.Get("code")
		if subtle.ConstantTimeCompare([]byte(query.Get("state")), []byte(state)) != 1 || code == "" || len(code) > 128 {
			http.Error(w, "Bad request", http.StatusBadRequest)
			return
		}
		header := w.Header()
		header.Set("Content-Type", "text/html; charset=utf-8")
		header.Set("Cache-Control", "no-store")
		header.Set("Content-Security-Policy", "default-src 'none'")
		header.Set("Referrer-Policy", "no-referrer")
		header.Set("Connection", "close")
		_, _ = io.WriteString(w, `<!doctype html><meta charset="utf-8"><title>Cove</title><body><p dir="auto">`+html.EscapeString(done)+`</p>`)
		select {
		case codes <- code:
		default:
		}
	})
}

func randomToken(bytes int) string {
	buf := make([]byte, bytes)
	// Never fails since Go 1.24.
	_, _ = rand.Read(buf)
	return base64.RawURLEncoding.EncodeToString(buf)
}
