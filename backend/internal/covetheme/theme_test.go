package covetheme

import (
	"archive/zip"
	"bytes"
	"encoding/binary"
	"encoding/json"
	"maps"
	"strings"
	"testing"
)

// The cases follow client-web/src/domains/themes/utils/covetheme.test.ts and its fixtures.

func makePNG(w, h, extra int) []byte {
	b := append([]byte("\x89PNG\r\n\x1a\n\x00\x00\x00\x0dIHDR"), make([]byte, 13+extra)...)
	binary.BigEndian.PutUint32(b[16:], uint32(w))
	binary.BigEndian.PutUint32(b[20:], uint32(h))
	return b
}

var testJPEG = []byte{0xff, 0xd8, 0xff, 0xc0, 0x00, 0x0b, 8, 0, 10, 0, 10, 1, 1, 0x11, 0, 0xff, 0xd9}

func coreTheme() map[string]any {
	return map[string]any{
		"background": "0 0% 10%", "foreground": "0 0% 95%", "card": "0 0% 14%", "card-foreground": "0 0% 95%",
		"popover": "0 0% 8%", "popover-foreground": "0 0% 95%", "primary": "13 59% 63%", "primary-foreground": "0 0% 5%",
		"secondary": "0 0% 14%", "secondary-foreground": "0 0% 95%", "muted": "0 0% 14%", "muted-foreground": "0 0% 70%",
		"accent": "0 0% 20%", "accent-foreground": "0 0% 95%", "destructive": "355 83% 66%",
		"destructive-foreground": "0 0% 5%", "border": "0 0% 25%", "input": "0 0% 25%", "ring": "13 59% 63%",
	}
}

func themeJSON(over map[string]any) []byte {
	doc := map[string]any{"format": "cove-theme", "version": 1, "id": "test-theme",
		"name": map[string]any{"en": "Test theme", "fa": "پوسته"}, "author": "Someone", "base": "dark", "tokens": coreTheme()}
	maps.Copy(doc, over)
	b, _ := json.Marshal(doc)
	return b
}

func zipOf(files map[string][]byte) []byte {
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	for n, b := range files {
		w, _ := zw.CreateHeader(&zip.FileHeader{Name: n, Method: map[bool]uint16{true: zip.Store, false: zip.Deflate}[len(b) > 64<<10 && bytes.HasPrefix(b, []byte("{"))]})
		_, _ = w.Write(b)
	}
	_ = zw.Close()
	return buf.Bytes()
}

func with(k string, v any) map[string]any {
	t := coreTheme()
	t[k] = v
	return t
}

func TestParse(t *testing.T) {
	plain := func(over map[string]any) []byte { return zipOf(map[string][]byte{"theme.json": themeJSON(over)}) }
	bg := func(v map[string]any) []byte { return plain(map[string]any{"chat": map[string]any{"background": v}}) }
	asset := func(name string, data []byte) []byte {
		return zipOf(map[string][]byte{name: data, "theme.json": themeJSON(map[string]any{
			"chat": map[string]any{"background": map[string]any{"type": "image", "asset": name}}})})
	}
	cases := []struct {
		name, code string
		data       []byte
	}{
		{"minimal", "", plain(nil)},
		{"hex token", "", plain(map[string]any{"tokens": with("background", "#101010")})},
		{"unknown keys dropped", "", plain(map[string]any{"script": "alert(1)", "tokens": with("radius", "0")})},
		{"image", "", asset("assets/bg.png", makePNG(1200, 800, 0))},
		{"big side ok", "", asset("assets/bg.png", makePNG(4096, 4096, 0))},
		{"jpeg", "", asset("assets/bg.jpg", testJPEG)},
		{"ignored entry", "", zipOf(map[string][]byte{"theme.json": themeJSON(nil), "script.js": []byte("x")})},
		{"missing preview", "", plain(map[string]any{"preview": "assets/none.png"})},
		{"pattern", "", bg(map[string]any{"type": "pattern", "pattern": "space"})},
		{"gradient", "", bg(map[string]any{"type": "gradient", "from": "10 20% 15%", "to": "#102030", "angle": 400})},
		{"format", "not_a_theme", plain(map[string]any{"format": "other"})},
		{"future", "unsupported_version", plain(map[string]any{"version": 2})},
		{"string version", "invalid_version", plain(map[string]any{"version": "1"})},
		{"bad id", "invalid_id", plain(map[string]any{"id": "../x"})},
		{"built-in id", "invalid_id", plain(map[string]any{"id": "nord"})},
		{"no english name", "invalid_name", plain(map[string]any{"name": map[string]any{"fa": "x"}})},
		{"bidi name", "invalid_name", plain(map[string]any{"name": map[string]any{"en": "Evil\u202ename"}})},
		{"long name", "invalid_name", plain(map[string]any{"name": map[string]any{"en": strings.Repeat("x", 41)}})},
		{"base", "invalid_base", plain(map[string]any{"base": "sepia"})},
		{"css value", "invalid_token_value", plain(map[string]any{"tokens": with("background", "url(x)")})},
		{"unreadable", "low_contrast", plain(map[string]any{"tokens": with("foreground", "0 0% 11%")})},
		{"unreadable light", "low_contrast", plain(map[string]any{"light": with("foreground", "0 0% 11%")})},
		{"unreadable chat colour", "low_contrast", bg(map[string]any{"type": "color", "color": "0 0% 90%"})},
		{"not json", "invalid_json", zipOf(map[string][]byte{"theme.json": []byte("{nope")})},
		{"array", "invalid_json", zipOf(map[string][]byte{"theme.json": []byte("[1]")})},
		{"huge json", "json_too_large", plain(map[string]any{"pad": strings.Repeat("abcdefgh", 9000)})},
		{"no json", "missing_theme_json", zipOf(map[string][]byte{"assets/a.png": makePNG(1, 1, 0)})},
		{"svg as png", "invalid_image", asset("assets/bg.png", []byte("<svg/>"))},
		{"nested zip", "invalid_image", asset("assets/bg.png", zipOf(map[string][]byte{"a": []byte("x")}))},
		{"svg name", "invalid_asset_name", asset("assets/bg.svg", []byte("<svg/>"))},
		{"nested dir", "invalid_asset_name", zipOf(map[string][]byte{"theme.json": themeJSON(nil), "assets/a/b.png": makePNG(1, 1, 0)})},
		{"type mismatch", "image_type_mismatch", asset("assets/bg.png", testJPEG)},
		{"too wide", "image_dimensions", asset("assets/bg.png", makePNG(4097, 100, 0))},
		{"missing asset", "missing_asset", bg(map[string]any{"type": "image", "asset": "../x.png"})},
		{"traversal", "zip_unsafe_path", zipOf(map[string][]byte{"theme.json": themeJSON(nil), "../x": []byte("x")})},
		{"backslash", "zip_unsafe_path", zipOf(map[string][]byte{"theme.json": themeJSON(nil), `a\b`: []byte("x")})},
		{"duplicate", "zip_duplicate", zipOf(map[string][]byte{"theme.json": themeJSON(nil), "Theme.json": []byte("{}")})},
		{"bomb", "zip_bomb", zipOf(map[string][]byte{"theme.json": themeJSON(nil), "x": make([]byte, 3<<20)})},
		{"not a zip", "zip_invalid", []byte("hello, this is not a zip file")},
	}
	for _, c := range cases {
		th, err := Parse(c.data)
		if Code(err) != c.code {
			t.Errorf("%s: got %v, want code %q", c.name, err, c.code)
		}
		if c.code == "" && (th == nil || th.ID != "test-theme") {
			t.Errorf("%s: theme = %+v", c.name, th)
		}
	}
}
