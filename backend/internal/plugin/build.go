package plugin

import (
	"archive/zip"
	"bytes"
	"context"
	"crypto/ed25519"
	"errors"
	"io/fs"
	"os"
	"path"
	"path/filepath"
	"strings"

	"cove/backend/internal/botpkg"
)

// PackDir builds a .coveplugin from a plugin folder laid out like the file. A bot or theme that is not there as a
// file may be there as a folder of the same name (bot/echo/ for bot/echo.covebot), which is packed first. key, when
// set, signs the plugin.
func PackDir(ctx context.Context, dir string, key ed25519.PrivateKey) ([]byte, error) {
	// Every name joined to dir comes from a manifest or pack.json that was validated first.
	read := func(name string) ([]byte, error) { return os.ReadFile(filepath.Join(dir, filepath.FromSlash(name))) }
	raw, err := read(FileManifest)
	if err != nil {
		return nil, err
	}
	m, err := ParseManifest(raw)
	if err != nil {
		return nil, err
	}
	files := map[string][]byte{FileManifest: raw}
	add := func(name string) error {
		b, err := read(name)
		if err == nil {
			files[name] = b
		}
		return err
	}
	for _, p := range m.Parts {
		switch p.Type {
		case PartBot, PartTheme:
			err = add(p.Path)
			if !errors.Is(err, fs.ErrNotExist) {
				break
			}
			sub := filepath.Join(dir, filepath.FromSlash(strings.TrimSuffix(p.Path, path.Ext(p.Path))))
			if p.Type == PartBot {
				files[p.Path], err = botpkg.PackDir(ctx, sub, nil)
			} else {
				files[p.Path], err = zipTheme(sub)
			}
		case PartStickers:
			base := "packs/" + packPathRe.FindStringSubmatch(p.Path)[1] + "/"
			if err = add(base + FilePack); err != nil {
				break
			}
			var pk *PackFile
			if pk, err = parsePack(files[base+FilePack]); err != nil {
				break
			}
			for _, it := range pk.Items {
				if err = add(base + it.File); err != nil {
					break
				}
			}
		case PartEmoji:
			if p.Path != "emoji" {
				err = add(p.Path)
				break
			}
			var entries []os.DirEntry
			if entries, err = os.ReadDir(filepath.Join(dir, "emoji")); err != nil {
				break
			}
			for _, e := range entries {
				if err = add("emoji/" + e.Name()); err != nil {
					break
				}
			}
		}
		if err != nil {
			return nil, err
		}
	}
	for _, n := range extraFiles {
		if err := add(n); err != nil && !errors.Is(err, fs.ErrNotExist) {
			return nil, err
		}
	}
	return botpkg.Pack(files, key)
}

func zipTheme(dir string) ([]byte, error) {
	names := []string{"theme.json"}
	entries, err := os.ReadDir(filepath.Join(dir, "assets"))
	if err != nil && !errors.Is(err, fs.ErrNotExist) {
		return nil, err
	}
	for _, e := range entries {
		names = append(names, "assets/"+e.Name())
	}
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	for _, n := range names {
		b, err := os.ReadFile(filepath.Join(dir, filepath.FromSlash(n)))
		if err != nil {
			return nil, err
		}
		w, err := zw.Create(n)
		if err != nil {
			return nil, err
		}
		if _, err := w.Write(b); err != nil {
			return nil, err
		}
	}
	if err := zw.Close(); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}
