//go:build linux

package urlscheme

import (
	"os"
	"os/exec"
	"path/filepath"
	"strings"
)

// Register writes ~/.local/share/applications/cove-link.desktop and makes it the handler of cove:// links.
func Register(exe string) error {
	data := os.Getenv("XDG_DATA_HOME")
	if data == "" {
		home, err := os.UserHomeDir()
		if err != nil {
			return err
		}
		data = filepath.Join(home, ".local", "share")
	}
	dir := filepath.Join(data, "applications")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return err
	}
	if strings.ContainsAny(exe, " \t\"'\\$`") {
		exe = `"` + strings.NewReplacer(`\`, `\\`, `"`, `\"`, "`", "\\`", "$", `\$`).Replace(exe) + `"`
	}
	if err := os.WriteFile(filepath.Join(dir, "cove-link.desktop"), []byte(desktopEntry(exe)), 0o644); err != nil {
		return err
	}
	return exec.Command("xdg-mime", "default", "cove-link.desktop", "x-scheme-handler/cove").Run()
}
