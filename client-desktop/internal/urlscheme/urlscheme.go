// Package urlscheme registers this program as the handler of cove:// links for the current user. Windows and Linux
// have no installer to do it; macOS reads it from the app bundle's Info.plist.
package urlscheme

import "fmt"

// OpenFlag comes before the link in the registered command, so the app knows nothing else there is meant for it.
const OpenFlag = "--open-link"

// windowsCommand is the registry command for a cove:// link.
func windowsCommand(exe string) string { return `"` + exe + `" ` + OpenFlag + ` "%1"` }

// desktopEntry is the freedesktop entry for exe, given already quoted for an Exec line.
func desktopEntry(quotedExe string) string {
	return fmt.Sprintf("[Desktop Entry]\nType=Application\nName=Cove\nExec=%s %s %%u\nTerminal=false\nNoDisplay=true\nMimeType=x-scheme-handler/cove;\n",
		quotedExe, OpenFlag)
}
