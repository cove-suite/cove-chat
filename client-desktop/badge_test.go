package main

import (
	"bytes"
	"image"
	"image/png"
	"os"
	"path/filepath"
	"strconv"
	"testing"
)

func TestNormalUnreadAndLabels(t *testing.T) {
	for _, c := range []struct {
		count int
		dot   bool
		label string
		want  unreadState
	}{
		{0, false, "", unreadState{}},
		{-3, false, "", unreadState{}},
		{0, true, "", unreadState{dot: true}},
		{1, true, "1", unreadState{count: 1}},
		{99, false, "99", unreadState{count: 99}},
		{100, false, "99+", unreadState{count: 100}},
		{5000, false, "99+", unreadState{count: 100}},
	} {
		got := normalUnread(c.count, c.dot)
		if got != c.want || got.label() != c.label {
			t.Errorf("normalUnread(%d, %v) = %+v %q, want %+v %q", c.count, c.dot, got, got.label(), c.want, c.label)
		}
		if got.empty() != (got.description() == "") {
			t.Errorf("%+v: description %q", got, got.description())
		}
	}
}

func TestSetUnreadShowsOnlyChangesAndClears(t *testing.T) {
	a, _ := testApp(t)
	var shown []unreadState
	a.unread.show = func(s unreadState) { shown = append(shown, s) }
	a.SetUnread(0, false, "")
	a.SetUnread(3, false, "")
	a.SetUnread(3, true, "")
	a.SetUnread(150, false, "")
	a.SetUnread(200, false, "")
	a.ClearSession()
	a.SetUnread(0, true, "")
	a.SaveServerURL("https://other.example")
	a.SetUnread(2, false, "")
	a.SaveServerURL("https://other.example") // the same server keeps the badge
	a.Lock()
	want := []unreadState{{count: 3}, {count: 100}, {}, {dot: true}, {}, {count: 2}, {}}
	if len(shown) != len(want) {
		t.Fatalf("shown = %+v, want %+v", shown, want)
	}
	for i := range want {
		if shown[i] != want[i] {
			t.Errorf("shown[%d] = %+v, want %+v", i, shown[i], want[i])
		}
	}
}

func TestScreenReaderTextComesFromTheApp(t *testing.T) {
	a, _ := testApp(t)
	var last unreadState
	a.unread.show = func(s unreadState) { last = s }
	a.SetUnread(2, false, "پیام‌ها: 2")
	if last.description() != "پیام‌ها: 2" {
		t.Errorf("description = %q", last.description())
	}
}

func TestLockedAppShowsNothing(t *testing.T) {
	a, _ := testApp(t)
	var last unreadState
	a.unread.show = func(s unreadState) { last = s }
	if err := a.SetPasscode("", "correct horse 42"); err != nil {
		t.Fatal(err)
	}
	a.SetUnread(4, false, "")
	a.Lock()
	a.SetUnread(4, false, "")
	if !last.empty() {
		t.Errorf("a locked app shows %+v", last)
	}
}

func red(img image.Image) (n int) {
	b := img.Bounds()
	for y := b.Min.Y; y < b.Max.Y; y++ {
		for x := b.Min.X; x < b.Max.X; x++ {
			r, g, bl, a := img.At(x, y).RGBA()
			if r>>8 == 0xED && g>>8 == 0x42 && bl>>8 == 0x45 && a == 0xffff {
				n++
			}
		}
	}
	return n
}

func TestBadgeDrawing(t *testing.T) {
	for _, size := range []int{16, 20, 24, 32, 48} {
		for _, s := range []unreadState{{dot: true}, {count: 1}, {count: 12}, {count: 100}} {
			img := overlayBadge(size, s)
			if red(img) == 0 {
				t.Errorf("size %d %+v: nothing red", size, s)
			}
			if _, _, _, a := img.At(0, 0).RGBA(); a != 0 {
				t.Errorf("size %d %+v: the corner is not transparent", size, s)
			}
			if f, scale := fitFont(s.label(), size, size); s.label() != "" && f.width(s.label(), scale) > size {
				t.Errorf("size %d %+v: text wider than the icon", size, s)
			}
		}
		if red(overlayBadge(size, unreadState{})) != 0 {
			t.Errorf("size %d: a clean state drew something", size)
		}
	}
	for _, f := range []badgeFont{smallDigits, boldDigits} {
		for ch, rows := range f.glyphs {
			if len(rows) != f.h {
				t.Errorf("glyph %c has %d rows", ch, len(rows))
			}
			for _, row := range rows {
				if len(row) != f.w {
					t.Errorf("glyph %c row %q", ch, row)
				}
			}
		}
	}
}

func TestBadgedICOKeepsEverySize(t *testing.T) {
	for _, light := range []bool{true, false} {
		ico, err := badgedICO(iconForTheme(light), unreadState{count: 7})
		if err != nil {
			t.Fatal(err)
		}
		for _, size := range trayIconSizes {
			img, err := icoImage(ico, size)
			if err != nil || img.Bounds().Dx() != size || red(img) == 0 {
				t.Errorf("light=%v size %d: %v", light, size, err)
			}
		}
	}
}

// Writes sample pictures for a person to look at when COVE_BADGE_SAMPLES names a folder.
func TestWriteBadgeSamples(t *testing.T) {
	dir := os.Getenv("COVE_BADGE_SAMPLES")
	if dir == "" {
		t.Skip("set COVE_BADGE_SAMPLES to write sample pictures")
	}
	if err := os.MkdirAll(dir, 0o700); err != nil {
		t.Fatal(err)
	}
	write := func(name string, img image.Image) {
		var b bytes.Buffer
		if err := png.Encode(&b, img); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(dir, name+".png"), b.Bytes(), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	states := map[string]unreadState{"dot": {dot: true}}
	for _, n := range []int{1, 9, 12, 99, 100} {
		s := unreadState{count: n}
		name := strconv.Itoa(n)
		if n == 100 {
			name = "99plus"
		}
		states[name] = s
	}
	for name, s := range states {
		for _, size := range []int{16, 20, 32} {
			write("overlay-"+name+"-"+strconv.Itoa(size), overlayBadge(size, s))
		}
		for theme, light := range map[string]bool{"light": true, "dark": false} {
			for _, size := range []int{16, 32} {
				base, err := icoImage(iconForTheme(light), size)
				if err != nil {
					t.Fatal(err)
				}
				write("tray-"+theme+"-"+name+"-"+strconv.Itoa(size), badgedIcon(base, s))
			}
		}
	}
}
