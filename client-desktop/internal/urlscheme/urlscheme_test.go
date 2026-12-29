package urlscheme

import (
	"strings"
	"testing"
)

func TestCommands(t *testing.T) {
	if got := windowsCommand(`C:\Program Files\Cove\Cove.exe`); got != `"C:\Program Files\Cove\Cove.exe" --open-link "%1"` {
		t.Error(got)
	}
	entry := desktopEntry("/opt/cove/Cove")
	for _, want := range []string{"Exec=/opt/cove/Cove --open-link %u\n", "MimeType=x-scheme-handler/cove;\n"} {
		if !strings.Contains(entry, want) {
			t.Errorf("missing %q in %q", want, entry)
		}
	}
}
