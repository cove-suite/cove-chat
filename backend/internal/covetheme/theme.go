// Package covetheme checks .covetheme files on the server with the same accept and refuse rules as the web and
// Android clients (docs/covetheme-format.md). It only reads; clients parse and apply the file themselves.
package covetheme

import (
	"bytes"
	"encoding/binary"
	"encoding/json"
	"errors"
	"math"
	"regexp"
	"slices"
	"strings"
	"unicode/utf16"

	"golang.org/x/text/unicode/norm"
)

const (
	maxJSONBytes       = 64 << 10
	maxImageBytes      = 2 << 20
	maxTotalImageBytes = 8 << 20
	maxImageSide       = 4096
	minContrast        = 3
)

// Error is a refused theme. Code matches the web parser's issue codes.
type Error struct{ Code, Detail string }

func (e *Error) Error() string { return "theme: " + e.Code + " " + e.Detail }

func fail(code, detail string) error { return &Error{code, detail} }

// Code returns the issue code of err, or "" when err is nil.
func Code(err error) string {
	var e *Error
	if errors.As(err, &e) {
		return e.Code
	}
	return ""
}

// Theme is what the server keeps about an accepted theme.
type Theme struct {
	ID      string
	Name    map[string]string
	Author  string
	License string
	Base    string
}

var (
	idRe    = regexp.MustCompile(`^[a-z0-9]+(?:[._-][a-z0-9]+)*$`)
	assetRe = regexp.MustCompile(`^assets/[A-Za-z0-9][A-Za-z0-9._-]{0,63}\.(png|jpe?g|webp)$`)

	// builtinIDs are the clients' own themes; a file may not take their place.
	builtinIDs = []string{"cove", "telegram", "violet-night", "skyline", "crimson", "nord", "catppuccin", "dracula", "solarized", "gruvbox", "amoled-black", "paper"}
	patterns   = []string{"animals", "space", "games", "sweets", "travel", "nature", "food", "music", "tech", "weather"}
	coreTokens = []string{
		"background", "foreground", "card", "card-foreground", "popover", "popover-foreground", "primary",
		"primary-foreground", "secondary", "secondary-foreground", "muted", "muted-foreground", "accent",
		"accent-foreground", "destructive", "destructive-foreground", "border", "input", "ring",
	}
	optionalTokens = []string{
		"mention-background", "mention-foreground", "mention-border", "success", "success-foreground", "warning",
		"warning-foreground", "overlay", "overlay-foreground", "link", "message-own", "message-own-foreground",
		"message-incoming", "message-incoming-foreground", "message-incoming-border", "message-own-border", "tick",
	}
	pairs = [][2]string{
		{"foreground", "background"}, {"card-foreground", "card"}, {"popover-foreground", "popover"},
		{"primary-foreground", "primary"}, {"secondary-foreground", "secondary"}, {"muted-foreground", "background"},
		{"muted-foreground", "muted"}, {"accent-foreground", "accent"}, {"destructive-foreground", "destructive"},
	}
)

// Parse checks the whole file and returns the theme.
func Parse(data []byte) (*Theme, error) {
	files, err := readZip(data)
	if err != nil {
		return nil, err
	}
	assets := map[string]bool{}
	var doc []byte
	found := false
	total := 0
	for _, f := range files {
		if f.name == "theme.json" {
			doc, found = f.data, true
			continue
		}
		if !strings.HasPrefix(f.name, "assets/") {
			continue // never read
		}
		m := assetRe.FindStringSubmatch(f.name)
		if m == nil {
			return nil, fail("invalid_asset_name", f.name)
		}
		if len(f.data) > maxImageBytes {
			return nil, fail("image_too_large", f.name)
		}
		kind, w, h := sniff(f.data)
		if kind == "" || w < 1 || h < 1 {
			return nil, fail("invalid_image", f.name)
		}
		if kind != strings.Replace(m[1], "jpg", "jpeg", 1) {
			return nil, fail("image_type_mismatch", f.name)
		}
		if w > maxImageSide || h > maxImageSide {
			return nil, fail("image_dimensions", f.name)
		}
		if total += len(f.data); total > maxTotalImageBytes {
			return nil, fail("assets_too_large", "")
		}
		assets[f.name] = true
	}
	if !found {
		return nil, fail("missing_theme_json", "")
	}
	if len(doc) > maxJSONBytes {
		return nil, fail("json_too_large", "")
	}
	var v any
	if err := json.Unmarshal(bytes.TrimPrefix(doc, []byte("\ufeff")), &v); err != nil {
		return nil, fail("invalid_json", "")
	}
	return validate(v, assets)
}

// text is the trimmed NFC form of a display string; false when it is empty, too long (counted as the clients count,
// in UTF-16 units) or holds control or bidi characters.
func text(v any, maxLen int) (string, bool) {
	s, ok := v.(string)
	if !ok {
		return "", false
	}
	s = trimJS(norm.NFC.String(s))
	if s == "" || len(utf16.Encode([]rune(s))) > maxLen {
		return "", false
	}
	for _, r := range s {
		if r <= 0x1f || r >= 0x7f && r <= 0x9f || r == 0x200e || r == 0x200f || r >= 0x202a && r <= 0x202e ||
			r >= 0x2066 && r <= 0x2069 || r == 0xfeff {
			return "", false
		}
	}
	return s, true
}

func tokens(v any) (map[string]color, error) {
	in, ok := v.(map[string]any)
	if !ok {
		return nil, fail("invalid_tokens", "")
	}
	out := map[string]color{}
	for name, val := range in {
		if !slices.Contains(coreTokens, name) && !slices.Contains(optionalTokens, name) {
			continue
		}
		c, ok := parseColor(val)
		if !ok {
			return nil, fail("invalid_token_value", name)
		}
		out[name] = c
	}
	for _, name := range coreTokens {
		if _, ok := out[name]; !ok {
			return nil, fail("missing_token", name)
		}
	}
	for _, p := range pairs {
		if contrast(out[p[0]], out[p[1]]) < minContrast {
			return nil, fail("low_contrast", p[0]+"/"+p[1])
		}
	}
	return out, nil
}

func validate(v any, assets map[string]bool) (*Theme, error) {
	doc, ok := v.(map[string]any)
	if !ok {
		return nil, fail("invalid_json", "")
	}
	if doc["format"] != "cove-theme" {
		return nil, fail("not_a_theme", "")
	}
	ver, ok := doc["version"].(float64)
	if !ok || ver != math.Trunc(ver) || ver < 1 {
		return nil, fail("invalid_version", "")
	}
	if ver > 1 {
		return nil, fail("unsupported_version", "")
	}
	t := &Theme{Name: map[string]string{}}
	t.ID, _ = doc["id"].(string)
	if len(t.ID) < 3 || len(t.ID) > 64 || !idRe.MatchString(t.ID) || slices.Contains(builtinIDs, t.ID) {
		return nil, fail("invalid_id", "")
	}
	names, ok := doc["name"].(map[string]any)
	if !ok {
		return nil, fail("invalid_name", "")
	}
	for _, lang := range []string{"en", "fa", "ar", "ru", "tr"} {
		if s, ok := text(names[lang], 40); ok {
			t.Name[lang] = s
		} else if lang == "en" {
			return nil, fail("invalid_name", "en")
		}
	}
	t.Author, _ = text(doc["author"], 60)
	t.License, _ = text(doc["license"], 40)
	t.Base, _ = doc["base"].(string)
	if t.Base != "dark" && t.Base != "light" {
		return nil, fail("invalid_base", "")
	}
	main, err := tokens(doc["tokens"])
	if err != nil {
		return nil, err
	}
	foregrounds := []color{main["foreground"]}
	if l, has := doc["light"]; has && t.Base == "dark" {
		light, err := tokens(l)
		if err != nil {
			return nil, err
		}
		foregrounds = append(foregrounds, light["foreground"])
	}
	chat, has := doc["chat"]
	if !has {
		return t, nil
	}
	c, ok := chat.(map[string]any)
	if !ok {
		return nil, fail("invalid_chat", "")
	}
	bg, has := c["background"]
	if !has {
		return t, nil
	}
	return t, checkBackground(bg, assets, foregrounds)
}

func checkBackground(v any, assets map[string]bool, foregrounds []color) error {
	bg, ok := v.(map[string]any)
	if !ok {
		return fail("invalid_chat_background", "")
	}
	var surfaces []color
	switch bg["type"] {
	case "none":
	case "pattern":
		if p, _ := bg["pattern"].(string); !slices.Contains(patterns, p) {
			return fail("invalid_chat_background", "pattern")
		}
	case "color":
		c, ok := parseColor(bg["color"])
		if !ok {
			return fail("invalid_color", "chat.background.color")
		}
		surfaces = []color{c}
	case "gradient":
		colors := []any{bg["from"], bg["to"]}
		if mid, ok := bg["mid"].([]any); ok {
			colors = append(colors, mid[:min(2, len(mid))]...)
		}
		for _, x := range colors {
			c, ok := parseColor(x)
			if !ok {
				return fail("invalid_color", "chat.background")
			}
			surfaces = append(surfaces, c)
		}
	case "image":
		if a, _ := bg["asset"].(string); !assets[a] {
			return fail("missing_asset", "")
		}
	default:
		return fail("invalid_chat_background", "type")
	}
	for _, s := range surfaces {
		for _, f := range foregrounds {
			if contrast(f, s) < minContrast {
				return fail("low_contrast", "chat-background")
			}
		}
	}
	return nil
}

// sniff reads the type and pixel size of a PNG, JPEG or WebP from its header; "" for anything else.
func sniff(b []byte) (kind string, w, h int) {
	be, le := binary.BigEndian, binary.LittleEndian
	switch {
	case len(b) >= 24 && bytes.HasPrefix(b, []byte("\x89PNG\r\n\x1a\n")) && string(b[12:16]) == "IHDR":
		return "png", int(be.Uint32(b[16:])), int(be.Uint32(b[20:]))
	case len(b) >= 4 && b[0] == 0xff && b[1] == 0xd8 && b[2] == 0xff:
		for o := 2; o+4 <= len(b); {
			if b[o] != 0xff {
				break
			}
			m := b[o+1]
			if m == 0xff {
				o++
				continue
			}
			n := int(be.Uint16(b[o+2:]))
			if m >= 0xc0 && m <= 0xcf && m != 0xc4 && m != 0xc8 && m != 0xcc {
				if o+9 > len(b) {
					break
				}
				return "jpeg", int(be.Uint16(b[o+7:])), int(be.Uint16(b[o+5:]))
			}
			if n < 2 {
				break
			}
			o += 2 + n
		}
	case len(b) >= 25 && string(b[:4]) == "RIFF" && string(b[8:12]) == "WEBP":
		switch string(b[12:16]) {
		case "VP8X":
			if len(b) >= 30 {
				return "webp", int(le.Uint32(b[24:])&0xffffff) + 1, int(le.Uint32(b[26:])>>8) + 1
			}
		case "VP8L":
			if b[20] == 0x2f {
				bits := le.Uint32(b[21:])
				return "webp", int(bits&0x3fff) + 1, int(bits>>14&0x3fff) + 1
			}
		case "VP8 ":
			if len(b) >= 30 && b[23] == 0x9d && b[24] == 0x01 && b[25] == 0x2a {
				return "webp", int(le.Uint16(b[26:]) & 0x3fff), int(le.Uint16(b[28:]) & 0x3fff)
			}
		}
	}
	return "", 0, 0
}
