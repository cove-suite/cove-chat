// Package plugin reads and builds .coveplugin files: one zip that brings a bot, themes, sticker packs and custom
// emoji to a server (docs/plugins.md). Nothing in it is trusted. The outer archive has its own limits, which are
// checked before the bot and theme readers see their own files, and no name from the file is ever used as a path.
package plugin

import (
	"archive/zip"
	"bytes"
	"crypto/ed25519"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/url"
	"path"
	"regexp"
	"slices"
	"strings"
	"unicode"
	"unicode/utf8"

	"cove/backend/internal/botpkg"
	"cove/backend/internal/covetheme"
	"cove/backend/internal/marketplace"
	"cove/backend/internal/packs"
)

// File names inside a plugin.
const (
	FileManifest  = "plugin.json"
	FilePack      = "pack.json"
	FileChecksums = botpkg.FileChecksums
	FileSignature = botpkg.FileSignature
	// Ext is the file extension.
	Ext = ".coveplugin"
)

// Kinds of part.
const (
	PartBot      = "bot"
	PartTheme    = "theme"
	PartStickers = "stickers"
	PartEmoji    = "emoji"
)

// Limits of the outer file and of what it holds.
const (
	MaxPackedBytes    = 48 << 20
	MaxUnpackedBytes  = 96 << 20
	MaxFiles          = 1000
	MaxThemes         = 10
	MaxStickerPacks   = 10
	MaxEmoji          = 200
	MaxImageBytes     = 4 << 20
	maxImageSide      = 4096
	maxThemeBytes     = 10 << 20
	maxManifestBytes  = 64 << 10
	maxPackJSONBytes  = 256 << 10
	maxTextBytes      = 128 << 10
	maxChecksumsBytes = 256 << 10
	maxSigBytes       = 1 << 10
	maxRatio          = 200
	minBombBytes      = 1 << 20
)

// Codes of an Error; the admin screen translates them.
const (
	CodeBadZip           = "bad_zip"
	CodeTooLarge         = "too_large"
	CodeTooManyFiles     = "too_many_files"
	CodeUnsafePath       = "unsafe_path"
	CodeZipBomb          = "zip_bomb"
	CodeNestedArchive    = "nested_archive"
	CodeUnknownFile      = "unknown_file"
	CodeMissingFile      = "missing_file"
	CodeManifestInvalid  = "manifest_invalid"
	CodePackInvalid      = "pack_invalid"
	CodeImageInvalid     = "image_invalid"
	CodeThemeInvalid     = "theme_invalid"
	CodeChecksumMismatch = "checksum_mismatch"
	CodeBadSignature     = "bad_signature"
	CodeUnsigned         = "unsigned"
)

// Error is a refused plugin.
type Error struct{ Code, Detail string }

func (e *Error) Error() string { return "plugin: " + e.Code + ": " + e.Detail }

func fail(code, format string, args ...any) error { return &Error{code, fmt.Sprintf(format, args...)} }

// Manifest is plugin.json. Unknown fields are an error.
type Manifest struct {
	Schema      int    `json:"schema"`
	ID          string `json:"id"`
	Name        string `json:"name"`
	Version     string `json:"version"`
	Description string `json:"description"`
	Author      string `json:"author"`
	License     string `json:"license,omitempty"`
	Homepage    string `json:"homepage,omitempty"`
	Cove        string `json:"cove,omitempty"`
	Parts       []Part `json:"parts"`
}

// Part names one thing the plugin brings.
type Part struct {
	Type string `json:"type"`
	ID   string `json:"id,omitempty"`
	Path string `json:"path"`
}

// PackFile is packs/<id>/pack.json.
type PackFile struct {
	Name        string `json:"name"`
	Description string `json:"description,omitempty"`
	License     string `json:"license,omitempty"`
	Attribution string `json:"attribution,omitempty"`
	Items       []struct {
		File  string `json:"file"`
		Emoji string `json:"emoji,omitempty"`
	} `json:"items"`
}

// Image is one sticker or custom emoji, checked by its magic bytes and not yet re-encoded.
type Image struct {
	// Name is the file name of a sticker, or the shortcode of a custom emoji.
	Name string
	// Emoji is what a sticker stands for.
	Emoji string
	Data  []byte
}

// Pack is a sticker pack of the plugin.
type Pack struct {
	Key, Name, Description, License, Attribution string
	Items                                        []Image
}

// Theme is a theme of the plugin: its details and the .covetheme file itself.
type Theme struct {
	covetheme.Theme
	Data   []byte
	SHA256 string
}

// Package is a plugin that passed every check.
type Package struct {
	Manifest    *Manifest
	ManifestRaw []byte
	// Bot is nil when the plugin has none.
	Bot    *botpkg.Package
	Themes []Theme
	Packs  []Pack
	Emoji  []Image
	// SHA256 is the digest of the whole file.
	SHA256           string
	Signed           bool
	SignaturePresent bool
	// Official is true when the outer signature verified against one of Cove's own publisher keys.
	Official bool
}

// Options say how to read a plugin.
type Options struct {
	PublicKey        ed25519.PublicKey
	RequireSignature bool
	// Bot are the options of the bot's own reader. Signing is required of the outer file only.
	Bot botpkg.Options
}

var (
	idRe        = regexp.MustCompile(`^[a-z0-9]+(\.[a-z0-9][a-z0-9-]*)+$`)
	semverRe    = regexp.MustCompile(`^\d{1,6}\.\d{1,6}\.\d{1,6}$`)
	botPathRe   = regexp.MustCompile(`^bot/[A-Za-z0-9][A-Za-z0-9_.-]{0,60}\.covebot$`)
	themePathRe = regexp.MustCompile(`^themes/[A-Za-z0-9][A-Za-z0-9_.-]{0,60}\.covetheme$`)
	packPathRe  = regexp.MustCompile(`^packs/([a-z0-9][a-z0-9_-]{0,39})(/pack\.json)?$`)
	emojiPathRe = regexp.MustCompile(`^emoji/([a-z0-9_]{2,32})\.(png|webp)$`)
	itemFileRe  = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9_.-]{0,60}\.(png|jpg|jpeg|gif|webp)$`)
)

// extraFiles may be in any plugin and are not installed.
var extraFiles = []string{"README.md", "LICENSE", "LICENSE.md", "CHANGELOG.md"}

func text(s string, max int, required bool) bool {
	if s == "" {
		return !required
	}
	return utf8.ValidString(s) && utf8.RuneCountInString(s) <= max && strings.TrimSpace(s) != "" &&
		!strings.ContainsFunc(s, func(r rune) bool {
			return unicode.IsControl(r) && r != '\n' || r >= 0x202a && r <= 0x202e || r >= 0x2066 && r <= 0x2069
		})
}

func strict(raw []byte, into any) error {
	dec := json.NewDecoder(bytes.NewReader(raw))
	dec.DisallowUnknownFields()
	if err := dec.Decode(into); err != nil {
		return err
	}
	if _, err := dec.Token(); !errors.Is(err, io.EOF) {
		return errors.New("data after the JSON object")
	}
	return nil
}

// ParseManifest decodes and validates plugin.json.
func ParseManifest(raw []byte) (*Manifest, error) {
	bad := func(format string, args ...any) (*Manifest, error) {
		return nil, fail(CodeManifestInvalid, format, args...)
	}
	if len(raw) > maxManifestBytes {
		return bad("plugin.json is too large")
	}
	var m Manifest
	if err := strict(raw, &m); err != nil {
		return bad("plugin.json is not valid: %s", err.Error())
	}
	switch {
	case m.Schema != 1:
		return bad("schema: must be 1")
	case !idRe.MatchString(m.ID) || len(m.ID) > 80:
		return bad("id: must look like dev.example.name")
	case !text(m.Name, 40, true) || strings.Contains(m.Name, "\n"):
		return bad("name: must be 1-40 characters")
	case !semverRe.MatchString(m.Version):
		return bad("version: must be like 1.2.3")
	case !text(m.Description, 280, true):
		return bad("description: must be 1-280 characters")
	case !text(m.Author, 60, true) || strings.Contains(m.Author, "\n"):
		return bad("author: must be 1-60 characters")
	case !text(m.License, 60, false):
		return bad("license: at most 60 characters")
	case m.Cove != "" && !semverRe.MatchString(m.Cove):
		return bad("cove: must be a server version like 0.12.0")
	case len(m.Parts) == 0 || len(m.Parts) > 1+MaxThemes+MaxStickerPacks+MaxEmoji:
		return bad("parts: needs between 1 and %d entries", 1+MaxThemes+MaxStickerPacks+MaxEmoji)
	}
	if m.Homepage != "" {
		u, err := url.Parse(m.Homepage)
		if err != nil || u.Scheme != "https" || u.Hostname() == "" || u.User != nil || len(m.Homepage) > 200 {
			return bad("homepage: must be an https address")
		}
	}
	count, seen := map[string]int{}, map[string]bool{}
	for i, p := range m.Parts {
		var ok bool
		switch p.Type {
		case PartBot:
			ok = botPathRe.MatchString(p.Path)
		case PartTheme:
			ok = themePathRe.MatchString(p.Path)
		case PartStickers:
			match := packPathRe.FindStringSubmatch(p.Path)
			ok = match != nil && (p.ID == "" || p.ID == match[1])
		case PartEmoji:
			match := emojiPathRe.FindStringSubmatch(p.Path)
			ok = p.Path == "emoji" && p.ID == "" || match != nil && (p.ID == "" || p.ID == match[1])
		default:
			return bad("parts[%d].type: must be bot, theme, stickers or emoji", i)
		}
		if !ok {
			return bad("parts[%d]: the path or id does not fit a %s part", i, p.Type)
		}
		key := strings.ToLower(strings.TrimSuffix(p.Path, "/"+FilePack))
		if seen[key] {
			return bad("parts[%d]: %q is listed twice", i, p.Path)
		}
		seen[key] = true
		count[p.Type]++
	}
	if count[PartBot] > 1 || count[PartTheme] > MaxThemes || count[PartStickers] > MaxStickerPacks || count[PartEmoji] > MaxEmoji {
		return bad("parts: at most 1 bot, %d themes, %d sticker packs and %d emoji", MaxThemes, MaxStickerPacks, MaxEmoji)
	}
	return &m, nil
}

// Read checks a whole .coveplugin file.
func Read(data []byte, opt Options) (*Package, error) {
	if len(data) > MaxPackedBytes {
		return nil, fail(CodeTooLarge, "the plugin is larger than %d MB", MaxPackedBytes>>20)
	}
	files, err := readOuter(data)
	if err != nil {
		return nil, err
	}
	sum := sha256.Sum256(data)
	pkg := &Package{SHA256: hex.EncodeToString(sum[:])}
	if err := verify(pkg, files, opt); err != nil {
		return nil, err
	}
	raw, ok := files[FileManifest]
	if !ok {
		return nil, fail(CodeMissingFile, "%s is missing", FileManifest)
	}
	if pkg.Manifest, err = ParseManifest(raw); err != nil {
		return nil, err
	}
	pkg.ManifestRaw = raw

	used := map[string]bool{FileManifest: true, FileChecksums: true, FileSignature: true}
	for _, n := range extraFiles {
		used[n] = true
	}
	take := func(name string) ([]byte, error) {
		b, ok := files[name]
		if !ok {
			return nil, fail(CodeMissingFile, "%q is missing", name)
		}
		used[name] = true
		return b, nil
	}
	image := func(name string) ([]byte, error) {
		b, err := take(name)
		if err != nil {
			return nil, err
		}
		info, err := packs.Inspect(b)
		ext := strings.TrimPrefix(strings.ToLower(path.Ext(name)), ".")
		if ext == "jpg" {
			ext = "jpeg"
		}
		if err != nil || info.Format != ext || info.Width < 1 || info.Height < 1 || info.Width > maxImageSide || info.Height > maxImageSide {
			return nil, fail(CodeImageInvalid, "%q is not a usable image", name)
		}
		return b, nil
	}
	themeIDs, emojiNames := map[string]bool{}, map[string]bool{}
	addEmoji := func(file string) error {
		match := emojiPathRe.FindStringSubmatch(file)
		if match == nil {
			return fail(CodeImageInvalid, "%q is not an emoji file (emoji/<name>.png or .webp)", file)
		}
		if emojiNames[match[1]] || len(pkg.Emoji) >= MaxEmoji {
			return fail(CodeManifestInvalid, "emoji %q is there twice, or there are more than %d", match[1], MaxEmoji)
		}
		b, err := image(file)
		if err != nil {
			return err
		}
		emojiNames[match[1]] = true
		pkg.Emoji = append(pkg.Emoji, Image{Name: match[1], Data: b})
		return nil
	}

	for _, p := range pkg.Manifest.Parts {
		switch p.Type {
		case PartBot:
			b, err := take(p.Path)
			if err != nil {
				return nil, err
			}
			bo := opt.Bot
			bo.RequireSignature = false
			if pkg.Bot, err = botpkg.Read(b, bo); err != nil {
				return nil, err
			}
			if p.ID != "" && p.ID != pkg.Bot.Manifest.ID {
				return nil, fail(CodeManifestInvalid, "the bot's id is %q, not %q", pkg.Bot.Manifest.ID, p.ID)
			}
		case PartTheme:
			b, err := take(p.Path)
			if err != nil {
				return nil, err
			}
			th, err := covetheme.Parse(b)
			if err != nil {
				return nil, fail(CodeThemeInvalid, "%s: %s", p.Path, covetheme.Code(err))
			}
			if p.ID != "" && p.ID != th.ID || themeIDs[th.ID] {
				return nil, fail(CodeManifestInvalid, "theme id %q does not match its part, or is there twice", th.ID)
			}
			themeIDs[th.ID] = true
			s := sha256.Sum256(b)
			pkg.Themes = append(pkg.Themes, Theme{Theme: *th, Data: b, SHA256: hex.EncodeToString(s[:])})
		case PartStickers:
			key := packPathRe.FindStringSubmatch(p.Path)[1]
			dir := "packs/" + key + "/"
			b, err := take(dir + FilePack)
			if err != nil {
				return nil, err
			}
			pk, err := parsePack(b)
			if err != nil {
				return nil, fail(CodePackInvalid, "%s%s: %s", dir, FilePack, err.Error())
			}
			out := Pack{Key: key, Name: pk.Name, Description: pk.Description, License: pk.License, Attribution: pk.Attribution}
			for _, it := range pk.Items {
				img, err := image(dir + it.File)
				if err != nil {
					return nil, err
				}
				out.Items = append(out.Items, Image{Name: it.File, Emoji: it.Emoji, Data: img})
			}
			pkg.Packs = append(pkg.Packs, out)
		case PartEmoji:
			if p.Path != "emoji" {
				if err := addEmoji(p.Path); err != nil {
					return nil, err
				}
				continue
			}
			var names []string
			for n := range files {
				if strings.HasPrefix(n, "emoji/") {
					names = append(names, n)
				}
			}
			slices.Sort(names)
			for _, n := range names {
				if err := addEmoji(n); err != nil {
					return nil, err
				}
			}
		}
	}
	for name := range files {
		if !used[name] {
			return nil, fail(CodeUnknownFile, "%q is not part of the plugin", name)
		}
	}
	return pkg, nil
}

func parsePack(raw []byte) (*PackFile, error) {
	if len(raw) > maxPackJSONBytes {
		return nil, errors.New("too large")
	}
	var p PackFile
	if err := strict(raw, &p); err != nil {
		return nil, err
	}
	if !text(p.Name, 50, true) || !text(p.Description, 200, false) || !text(p.License, 100, false) || !text(p.Attribution, 500, false) || strings.Contains(p.Name, "\n") {
		return nil, errors.New("name (1-50), description (200), license (100) or attribution (500) is wrong")
	}
	if len(p.Items) == 0 {
		return nil, errors.New("items is empty")
	}
	seen := map[string]bool{}
	for _, it := range p.Items {
		low := strings.ToLower(it.File)
		if !itemFileRe.MatchString(it.File) || seen[low] {
			return nil, fmt.Errorf("item file %q is not a plain image name, or is there twice", it.File)
		}
		seen[low] = true
		if it.Emoji != "" && !StickerEmoji(it.Emoji) {
			return nil, fmt.Errorf("item %q: emoji must be a single emoji", it.File)
		}
	}
	return &p, nil
}

// StickerEmoji accepts the emoji a sticker stands for, with the rule of the pack upload screen.
func StickerEmoji(s string) bool {
	n := utf8.RuneCountInString(s)
	if n == 0 || n > 16 || !utf8.ValidString(s) {
		return false
	}
	for _, r := range s {
		keycap := r == '#' || r == '*' || r >= '0' && r <= '9'
		if unicode.IsControl(r) || unicode.IsSpace(r) || unicode.IsLetter(r) || r < 0x80 && !keycap {
			return false
		}
	}
	return true
}

func fileLimit(name string) int64 {
	switch {
	case name == FileManifest:
		return maxManifestBytes
	case name == FileChecksums:
		return maxChecksumsBytes
	case name == FileSignature:
		return maxSigBytes
	case botPathRe.MatchString(name):
		return MaxPackedBytes
	case themePathRe.MatchString(name):
		return maxThemeBytes
	case strings.HasSuffix(name, "/"+FilePack):
		return maxPackJSONBytes
	case itemFileRe.MatchString(path.Base(name)):
		return MaxImageBytes
	}
	return maxTextBytes
}

func safeName(name string) bool {
	if name == "" || len(name) > 120 || strings.HasPrefix(name, "/") || strings.ContainsAny(name, "\\:") || path.Clean(name) != name {
		return false
	}
	for _, r := range name {
		if r < 0x20 || r > 0x7e {
			return false
		}
	}
	for _, seg := range strings.Split(name, "/") {
		if seg == "" || seg == "." || seg == ".." {
			return false
		}
	}
	return true
}

var archiveMagic = []string{"PK\x03\x04", "PK\x05\x06", "PK\x07\x08", "\x1f\x8b", "7z\xbc\xaf\x27\x1c", "Rar!\x1a\x07", "\xfd7zXZ\x00", "BZh", "\x28\xb5\x2f\xfd"}

func isArchive(b []byte) bool {
	for _, m := range archiveMagic {
		if bytes.HasPrefix(b, []byte(m)) {
			return true
		}
	}
	return len(b) > 262 && string(b[257:262]) == "ustar"
}

// readOuter reads every entry through a limit, whatever its header claims.
func readOuter(data []byte) (map[string][]byte, error) {
	zr, err := zip.NewReader(bytes.NewReader(data), int64(len(data)))
	if err != nil {
		return nil, fail(CodeBadZip, "not a zip file")
	}
	if len(zr.File) > MaxFiles {
		return nil, fail(CodeTooManyFiles, "more than %d files", MaxFiles)
	}
	files := make(map[string][]byte, len(zr.File))
	seen := map[string]bool{}
	var total int64
	for _, f := range zr.File {
		name := f.Name
		isDir := strings.HasSuffix(name, "/")
		if !safeName(strings.TrimSuffix(name, "/")) {
			return nil, fail(CodeUnsafePath, "%q is not a safe file name", name)
		}
		// The Unix file type, whatever system the header says made it: links and devices are refused.
		kind := f.ExternalAttrs >> 16 & 0o170000
		want := uint32(0o100000)
		if isDir {
			want = 0o040000
		}
		if kind != 0 && kind != want || !isDir && !f.Mode().IsRegular() || f.Flags&1 != 0 {
			return nil, fail(CodeUnsafePath, "%q is not a plain file", name)
		}
		fold := strings.ToLower(strings.TrimSuffix(name, "/"))
		if seen[fold] {
			return nil, fail(CodeUnsafePath, "%q appears twice", name)
		}
		seen[fold] = true
		if isDir {
			if f.UncompressedSize64 != 0 {
				return nil, fail(CodeUnsafePath, "%q is a folder with content", name)
			}
			continue
		}
		max := fileLimit(name)
		if f.UncompressedSize64 > uint64(max) {
			return nil, fail(CodeTooLarge, "%q is larger than %d KB", name, max>>10)
		}
		rc, err := f.Open()
		if err != nil {
			return nil, fail(CodeBadZip, "cannot open %q", name)
		}
		body, err := io.ReadAll(io.LimitReader(rc, max+1))
		_ = rc.Close()
		if err != nil {
			return nil, fail(CodeBadZip, "cannot read %q", name)
		}
		if int64(len(body)) > max {
			return nil, fail(CodeZipBomb, "%q unpacks to more than it says", name)
		}
		if f.CompressedSize64 > 0 && len(body) > minBombBytes && uint64(len(body))/f.CompressedSize64 > maxRatio {
			return nil, fail(CodeZipBomb, "%q is compressed suspiciously well", name)
		}
		if total += int64(len(body)); total > MaxUnpackedBytes {
			return nil, fail(CodeZipBomb, "the plugin unpacks to more than %d MB", MaxUnpackedBytes>>20)
		}
		if !botPathRe.MatchString(name) && !themePathRe.MatchString(name) && isArchive(body) {
			return nil, fail(CodeNestedArchive, "%q is an archive", name)
		}
		files[name] = body
	}
	return files, nil
}

// verify checks checksums.sha256, which every plugin has and which lists every other file, and its signature.
func verify(pkg *Package, files map[string][]byte, opt Options) error {
	sums, ok := files[FileChecksums]
	if !ok {
		return fail(CodeMissingFile, "%s is missing", FileChecksums)
	}
	listed := map[string]string{}
	for _, line := range strings.Split(strings.ReplaceAll(string(sums), "\r\n", "\n"), "\n") {
		if strings.TrimSpace(line) == "" {
			continue
		}
		digest, name, ok := strings.Cut(line, "  ")
		if !ok || len(digest) != 64 {
			return fail(CodeChecksumMismatch, "%s has a line that is not 'sha256  file'", FileChecksums)
		}
		if _, dup := listed[name]; dup {
			return fail(CodeChecksumMismatch, "%q is listed twice", name)
		}
		listed[name] = strings.ToLower(digest)
	}
	for name, body := range files {
		if name == FileChecksums || name == FileSignature {
			continue
		}
		s := sha256.Sum256(body)
		if listed[name] != hex.EncodeToString(s[:]) {
			return fail(CodeChecksumMismatch, "%q does not match %s", name, FileChecksums)
		}
		delete(listed, name)
	}
	for name := range listed {
		return fail(CodeChecksumMismatch, "%q is listed but not in the plugin", name)
	}
	sig, hasSig := files[FileSignature]
	pkg.SignaturePresent = hasSig
	switch {
	case !hasSig:
	case marketplace.VerifyOfficial(sums, sig):
		pkg.Official, pkg.Signed = true, true
	case opt.PublicKey != nil:
		if err := marketplace.Verify(opt.PublicKey, sums, sig); err != nil {
			return fail(CodeBadSignature, "the signature does not match this server's trusted key")
		}
		pkg.Signed = true
	}
	if opt.RequireSignature && !pkg.Signed {
		return fail(CodeUnsigned, "this server only accepts signed plugins")
	}
	return nil
}
