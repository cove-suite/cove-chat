package plugin

import (
	"archive/zip"
	"bytes"
	"context"
	"crypto/ed25519"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"image"
	"image/png"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"cove/backend/internal/botpkg"
)

func tiny(t *testing.T) []byte {
	t.Helper()
	var buf bytes.Buffer
	if err := png.Encode(&buf, image.NewRGBA(image.Rect(0, 0, 8, 8))); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

func base(t *testing.T) map[string][]byte {
	t.Helper()
	return map[string][]byte{
		FileManifest:           []byte(`{"schema":1,"id":"test.p.q","name":"P","version":"1.0.0","description":"D","author":"A","parts":[{"type":"emoji","path":"emoji"},{"type":"stickers","path":"packs/pals"}]}`),
		"emoji/yay.png":        tiny(t),
		"packs/pals/pack.json": []byte(`{"name":"Pals","items":[{"file":"a.png"}]}`),
		"packs/pals/a.png":     tiny(t),
	}
}

func sums(files map[string][]byte) []byte {
	var b strings.Builder
	for n, body := range files {
		if n != FileChecksums && n != FileSignature && !strings.HasSuffix(n, "/") {
			s := sha256.Sum256(body)
			b.WriteString(hex.EncodeToString(s[:]) + "  " + n + "\n")
		}
	}
	return []byte(b.String())
}

type entry struct {
	name  string
	body  []byte
	mode  fs.FileMode
	attrs uint32
	store bool
}

// zipped adds correct checksums, so a test reaches the check it is about.
func zipped(files map[string][]byte, extra ...entry) []byte {
	all := map[string][]byte{}
	for n, b := range files {
		all[n] = b
	}
	for _, e := range extra {
		all[e.name] = e.body
	}
	var entries []entry
	for n, b := range files {
		entries = append(entries, entry{name: n, body: b})
	}
	entries = append(entries, extra...)
	if _, ok := files[FileChecksums]; !ok {
		entries = append(entries, entry{name: FileChecksums, body: sums(all)})
	}
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	for _, e := range entries {
		h := &zip.FileHeader{Name: e.name, Method: zip.Deflate}
		if e.store {
			h.Method = zip.Store
		}
		if e.mode != 0 {
			h.SetMode(e.mode)
		}
		if e.attrs != 0 {
			h.ExternalAttrs = e.attrs
		}
		w, _ := zw.CreateHeader(h)
		_, _ = w.Write(e.body)
	}
	_ = zw.Close()
	return buf.Bytes()
}

func code(err error) string {
	var pe *Error
	var be *botpkg.Error
	switch {
	case errors.As(err, &pe):
		return pe.Code
	case errors.As(err, &be):
		return "bot_" + be.Code
	case err != nil:
		return err.Error()
	}
	return ""
}

func TestReadRefusesHostileFiles(t *testing.T) {
	good := zipped(base(t))
	if p, err := Read(good, Options{}); err != nil || len(p.Emoji) != 1 || len(p.Packs) != 1 || p.Signed {
		t.Fatalf("good plugin: %v", err)
	}
	set := func(name string, body []byte) []byte {
		f := base(t)
		f[name] = body
		return zipped(f)
	}
	add := func(e entry) []byte { return zipped(base(t), e) }
	manifest := func(from, to string) []byte {
		return set(FileManifest, []byte(strings.Replace(string(base(t)[FileManifest]), from, to, 1)))
	}
	nested := zipped(map[string][]byte{"a": []byte("x")})
	many := base(t)
	for i := range MaxFiles {
		many["x/"+strings.Repeat("a", i%100+1)+hex.EncodeToString([]byte{byte(i), byte(i >> 8)})] = nil
	}
	changed := base(t)
	wrongSums := sums(changed)
	changed["emoji/yay.png"] = append(changed["emoji/yay.png"], 0)
	changed[FileChecksums] = wrongSums
	unlisted := base(t)
	unlisted[FileChecksums] = sums(map[string][]byte{FileManifest: unlisted[FileManifest]})

	for name, c := range map[string]struct {
		data []byte
		code string
	}{
		"not a zip":        {[]byte("nope"), CodeBadZip},
		"too large":        {make([]byte, MaxPackedBytes+1), CodeTooLarge},
		"parent path":      {add(entry{name: "../evil"}), CodeUnsafePath},
		"inner parent":     {add(entry{name: "packs/../../evil"}), CodeUnsafePath},
		"absolute":         {add(entry{name: "/etc/passwd"}), CodeUnsafePath},
		"drive":            {add(entry{name: "C:/x"}), CodeUnsafePath},
		"backslash":        {add(entry{name: `a\b`}), CodeUnsafePath},
		"symlink":          {add(entry{name: "LICENSE", body: []byte("/etc/passwd"), mode: fs.ModeSymlink | 0o777}), CodeUnsafePath},
		"symlink from dos": {add(entry{name: "LICENSE", body: []byte("x"), attrs: 0o120777 << 16}), CodeUnsafePath},
		"device":           {add(entry{name: "LICENSE", attrs: 0o020666 << 16}), CodeUnsafePath},
		"duplicate":        {add(entry{name: "Emoji/YAY.png"}), CodeUnsafePath},
		"too many":         {zipped(many), CodeTooManyFiles},
		"bomb":             {add(entry{name: "README.md", body: make([]byte, 100<<10), store: false}), ""},
		"big text":         {add(entry{name: "README.md", body: make([]byte, maxTextBytes+1), store: true}), CodeTooLarge},
		"ratio bomb":       {add(entry{name: "packs/pals/b.png", body: make([]byte, 3<<20)}), CodeZipBomb},
		"nested zip":       {add(entry{name: "README.md", body: nested}), CodeNestedArchive},
		"nested gzip":      {set("packs/pals/a.png", []byte("\x1f\x8b\x08rest")), CodeNestedArchive},
		"extra file":       {add(entry{name: "run.sh", body: []byte("echo")}), CodeUnknownFile},
		"checksum":         {zipped(changed), CodeChecksumMismatch},
		"unlisted":         {zipped(unlisted), CodeChecksumMismatch},
		"no manifest":      {zipped(map[string][]byte{"README.md": []byte("x")}), CodeMissingFile},
		"unknown field":    {manifest(`"schema":1`, `"schema":1,"run":"x"`), CodeManifestInvalid},
		"trailing data":    {set(FileManifest, append(base(t)[FileManifest], []byte("{}")...)), CodeManifestInvalid},
		"schema":           {manifest(`"schema":1`, `"schema":2`), CodeManifestInvalid},
		"id":               {manifest(`test.p.q`, `../x`), CodeManifestInvalid},
		"part path":        {manifest(`packs/pals`, `packs/../pals`), CodeManifestInvalid},
		"part type":        {manifest(`"emoji","path"`, `"script","path"`), CodeManifestInvalid},
		"part twice":       {manifest(`{"type":"emoji","path":"emoji"}`, `{"type":"emoji","path":"emoji"},{"type":"emoji","path":"emoji"}`), CodeManifestInvalid},
		"two bots":         {manifest(`{"type":"emoji","path":"emoji"}`, `{"type":"bot","path":"bot/a.covebot"},{"type":"bot","path":"bot/b.covebot"}`), CodeManifestInvalid},
		"missing part":     {manifest(`{"type":"emoji","path":"emoji"}`, `{"type":"theme","path":"themes/a.covetheme"}`), CodeMissingFile},
		"bad bot":          {zipped(map[string][]byte{FileManifest: []byte(`{"schema":1,"id":"test.p.q","name":"P","version":"1.0.0","description":"D","author":"A","parts":[{"type":"bot","path":"bot/a.covebot"}]}`), "bot/a.covebot": []byte("junk")}), "bot_bad_zip"},
		"bad theme":        {zipped(map[string][]byte{FileManifest: []byte(`{"schema":1,"id":"test.p.q","name":"P","version":"1.0.0","description":"D","author":"A","parts":[{"type":"theme","path":"themes/a.covetheme"}]}`), "themes/a.covetheme": []byte("junk")}), CodeThemeInvalid},
		"pack field":       {set("packs/pals/pack.json", []byte(`{"name":"P","items":[{"file":"a.png"}],"x":1}`)), CodePackInvalid},
		"pack path":        {set("packs/pals/pack.json", []byte(`{"name":"P","items":[{"file":"../../emoji/yay.png"}]}`)), CodePackInvalid},
		"not an image":     {set("packs/pals/a.png", []byte("hello")), CodeImageInvalid},
		"svg":              {set("emoji/x.svg", []byte("<svg/>")), CodeImageInvalid},
		"emoji name":       {set("emoji/Bad Name.png", tiny(t)), CodeImageInvalid},
	} {
		if name == "bomb" { // small and compressible: allowed
			if _, err := Read(c.data, Options{}); err != nil {
				t.Errorf("%s: %v", name, err)
			}
			continue
		}
		if _, err := Read(c.data, Options{}); code(err) != c.code {
			t.Errorf("%s: got %q, want %q", name, code(err), c.code)
		}
	}
}

func TestSignature(t *testing.T) {
	pub, key, _ := ed25519.GenerateKey(nil)
	other, _, _ := ed25519.GenerateKey(nil)
	files := base(t)
	signed, err := botpkg.Pack(base(t), key)
	if err != nil {
		t.Fatal(err)
	}
	p, err := Read(signed, Options{PublicKey: pub, RequireSignature: true})
	if err != nil || !p.Signed || p.Official {
		t.Fatalf("signed: %v", err)
	}
	if _, err := Read(signed, Options{PublicKey: other}); code(err) != CodeBadSignature {
		t.Fatalf("other key: %v", err)
	}
	if _, err := Read(zipped(files), Options{PublicKey: pub, RequireSignature: true}); code(err) != CodeUnsigned {
		t.Fatalf("unsigned: %v", err)
	}
	// The signature covers the list of every file, so a changed or added file breaks it.
	files[FileChecksums] = sums(base(t))
	files[FileSignature] = []byte(base64.StdEncoding.EncodeToString(ed25519.Sign(key, []byte("something else"))))
	if _, err := Read(zipped(files), Options{PublicKey: pub}); code(err) != CodeBadSignature {
		t.Fatalf("forged: %v", err)
	}
}

func TestPackDir(t *testing.T) {
	dir := t.TempDir()
	write := func(name string, body []byte) {
		p := filepath.Join(dir, filepath.FromSlash(name))
		_ = os.MkdirAll(filepath.Dir(p), 0o755)
		if err := os.WriteFile(p, body, 0o644); err != nil {
			t.Fatal(err)
		}
	}
	for n, b := range base(t) {
		write(n, b)
	}
	write("notes.txt", []byte("left out"))
	data, err := PackDir(context.Background(), dir, nil)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := Read(data, Options{}); err != nil {
		t.Fatal(err)
	}
	var m Manifest
	_ = json.Unmarshal(base(t)[FileManifest], &m)
	m.Parts[1].Path = "packs/../.."
	raw, _ := json.Marshal(m)
	write(FileManifest, raw)
	if _, err := PackDir(context.Background(), dir, nil); code(err) != CodeManifestInvalid {
		t.Fatalf("path outside the folder: %v", err)
	}
}
