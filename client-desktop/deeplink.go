package main

import (
	"errors"
	"net/url"
	"regexp"
	"strings"
	"sync"
	"time"

	wruntime "github.com/wailsapp/wails/v2/pkg/runtime"

	"cove/desktop/internal/urlscheme"
)

// Links to a chat: cove://open?server=<origin>&path=<path>. Any program and any web page can make one, so the address
// is hostile input: it is checked here, only the two parsed values are kept, and the web UI gets no more than the path.

// deepLinkEvent tells the web UI that a link is waiting; it takes it with TakeDeepLink.
const deepLinkEvent = "deeplink"

const (
	maxDeepLink = 2048
	// A link nobody could take (not signed in, locked) is forgotten rather than opened days later.
	deepLinkLife = 10 * time.Minute
)

var (
	deepLinkPath = regexp.MustCompile(`^/c/[A-Za-z0-9_-]{1,128}(/m/[A-Za-z0-9_-]{1,128}|/call)?$`)
	deepLinkHost = regexp.MustCompile(`^[A-Za-z0-9._:\[\]-]{1,255}$`)
	errDeepLink  = errors.New("not a link to a chat")
)

type deepLink struct {
	server *url.URL
	path   string
}

type deepLinks struct {
	mu      sync.Mutex
	pending *deepLink
	at      time.Time
}

// parseDeepLink accepts exactly cove://open with one server origin and one link path, and nothing else.
func parseDeepLink(raw string) (deepLink, error) {
	var none deepLink
	if len(raw) > maxDeepLink {
		return none, errDeepLink
	}
	u, err := url.Parse(raw)
	// Windows may add the slash in "cove://open/?...".
	if err != nil || u.Scheme != "cove" || u.Host != "open" || u.User != nil || u.Opaque != "" || u.Fragment != "" || (u.Path != "" && u.Path != "/") {
		return none, errDeepLink
	}
	q, err := url.ParseQuery(u.RawQuery)
	if err != nil || len(q) != 2 || len(q["server"]) != 1 || len(q["path"]) != 1 {
		return none, errDeepLink
	}
	server, err := url.Parse(q.Get("server"))
	if err != nil || (server.Scheme != "http" && server.Scheme != "https") || !deepLinkHost.MatchString(server.Host) || server.Hostname() == "" ||
		server.User != nil || server.Opaque != "" || server.RawQuery != "" || server.ForceQuery || server.Fragment != "" || (server.Path != "" && server.Path != "/") {
		return none, errDeepLink
	}
	path := q.Get("path")
	if !deepLinkPath.MatchString(path) {
		return none, errDeepLink
	}
	return deepLink{server: server, path: path}, nil
}

// receiveDeepLink keeps a valid link and brings the window forward. Before the window exists it is only kept.
func (a *App) receiveDeepLink(raw string) {
	link, err := parseDeepLink(raw)
	if err != nil {
		return
	}
	a.links.mu.Lock()
	a.links.pending, a.links.at = &link, time.Now()
	a.links.mu.Unlock()
	if a.ctx != nil {
		a.showWindow()
		wruntime.EventsEmit(a.ctx, deepLinkEvent)
	}
}

// receiveArgs looks for a link among the arguments of a start (Windows and Linux hand it over this way).
func (a *App) receiveArgs(args []string) {
	for _, arg := range args {
		if strings.HasPrefix(arg, "cove:") {
			a.receiveDeepLink(arg)
			return
		}
	}
}

// launchedByLink reports whether the system started this process to open a link (see urlscheme.OpenFlag). Nothing else
// on such a command line is obeyed: a crafted link could try to add arguments.
func launchedByLink(args []string) bool { return len(args) > 0 && args[0] == urlscheme.OpenFlag }

// TakeDeepLink hands the waiting link to the signed-in web UI, once. It holds "path" when the link is for the server
// in use, "other_host" when it is for another one, and nothing when no link is waiting.
func (a *App) TakeDeepLink() map[string]string {
	a.links.mu.Lock()
	link, at := a.links.pending, a.links.at
	a.links.pending = nil
	a.links.mu.Unlock()
	switch {
	case link == nil || time.Since(at) > deepLinkLife:
		return map[string]string{}
	case !a.onServer(link.server):
		return map[string]string{"other_host": link.server.Host}
	}
	return map[string]string{"path": link.path}
}
