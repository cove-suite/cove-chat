package main

import (
	"bytes"
	"encoding/binary"
	"errors"
	"image"
	"image/color"
	"image/draw"
	"image/png"
	"math"
)

// The unread badge, the same look as the web tab's: red with a white number and a thin white ring.
var (
	badgeRed   = color.NRGBA{0xED, 0x42, 0x45, 0xFF}
	badgeWhite = color.NRGBA{0xFF, 0xFF, 0xFF, 0xFF}
)

// badgeFont is a pixel font: whole-pixel digits stay sharp at icon sizes, where outline text turns to mush.
type badgeFont struct {
	w, h   int
	glyphs map[rune][]string
}

var (
	smallDigits = badgeFont{w: 3, h: 5, glyphs: map[rune][]string{
		'0': {"###", "#.#", "#.#", "#.#", "###"},
		'1': {".#.", "##.", ".#.", ".#.", "###"},
		'2': {"###", "..#", "###", "#..", "###"},
		'3': {"###", "..#", "###", "..#", "###"},
		'4': {"#.#", "#.#", "###", "..#", "..#"},
		'5': {"###", "#..", "###", "..#", "###"},
		'6': {"###", "#..", "###", "#.#", "###"},
		'7': {"###", "..#", "..#", ".#.", ".#."},
		'8': {"###", "#.#", "###", "#.#", "###"},
		'9': {"###", "#.#", "###", "..#", "###"},
		'+': {"...", ".#.", "###", ".#.", "..."},
	}}
	boldDigits = badgeFont{w: 5, h: 7, glyphs: map[rune][]string{
		'0': {".###.", "##.##", "##.##", "##.##", "##.##", "##.##", ".###."},
		'1': {"..##.", ".###.", "..##.", "..##.", "..##.", "..##.", ".####"},
		'2': {".###.", "##.##", "...##", "..##.", ".##..", "##...", "#####"},
		'3': {"####.", "...##", "...##", ".###.", "...##", "...##", "####."},
		'4': {"...##", "..###", ".#.##", "#..##", "#####", "...##", "...##"},
		'5': {"#####", "##...", "####.", "...##", "...##", "##.##", ".###."},
		'6': {".###.", "##...", "##...", "####.", "##.##", "##.##", ".###."},
		'7': {"#####", "...##", "...##", "..##.", "..##.", ".##..", ".##.."},
		'8': {".###.", "##.##", "##.##", ".###.", "##.##", "##.##", ".###."},
		'9': {".###.", "##.##", "##.##", ".####", "...##", "...##", ".###."},
		'+': {".....", "..#..", "..#..", "#####", "..#..", "..#..", "....."},
	}}
)

func (f badgeFont) width(text string, scale int) int { return (len(text)*(f.w+1) - 1) * scale }

// fitFont picks the tallest font and whole-number scale whose text fits; the bold one wins a tie.
func fitFont(text string, maxW, maxH int) (badgeFont, int) {
	best, scale := smallDigits, 1
	for _, f := range []badgeFont{smallDigits, boldDigits} {
		for s := 1; f.h*s <= maxH && f.width(text, s) <= maxW; s++ {
			if f.h*s >= best.h*scale {
				best, scale = f, s
			}
		}
	}
	return best, scale
}

// fillPill paints an antialiased pill (a circle when r is square) over img.
func fillPill(img *image.NRGBA, r image.Rectangle, c color.NRGBA) {
	rad := float64(min(r.Dx(), r.Dy())) / 2
	left, right := float64(r.Min.X)+rad, float64(r.Max.X)-rad
	top, bottom := float64(r.Min.Y)+rad, float64(r.Max.Y)-rad
	const n = 4 // samples per pixel side
	for y := r.Min.Y; y < r.Max.Y; y++ {
		for x := r.Min.X; x < r.Max.X; x++ {
			in := 0
			for sy := range n {
				for sx := range n {
					px, py := float64(x)+(float64(sx)+0.5)/n, float64(y)+(float64(sy)+0.5)/n
					if math.Hypot(px-min(max(px, left), right), py-min(max(py, top), bottom)) <= rad {
						in++
					}
				}
			}
			if in > 0 {
				over := c
				over.A = uint8(in * 255 / (n * n))
				draw.Draw(img, image.Rect(x, y, x+1, y+1), image.NewUniform(over), image.Point{}, draw.Over)
			}
		}
	}
}

func ringWidth(size int) int { return max(1, (size+8)/16) }

// drawBadge paints the ring, the red fill and the number into r; size is the icon's size, which sets the ring.
func drawBadge(img *image.NRGBA, r image.Rectangle, size int, text string) {
	ring := ringWidth(size)
	fillPill(img, r, badgeWhite)
	inner := r.Inset(ring)
	fillPill(img, inner, badgeRed)
	if text == "" {
		return
	}
	f, scale := fitFont(text, inner.Dx()*9/10, inner.Dy()*7/10)
	x0 := r.Min.X + (r.Dx()-f.width(text, scale))/2
	y0 := r.Min.Y + (r.Dy()-f.h*scale)/2
	for i, ch := range text {
		for gy, row := range f.glyphs[ch] {
			for gx, bit := range row {
				if bit == '#' {
					x, y := x0+(i*(f.w+1)+gx)*scale, y0+gy*scale
					draw.Draw(img, image.Rect(x, y, x+scale, y+scale), image.NewUniform(badgeWhite), image.Point{}, draw.Src)
				}
			}
		}
	}
}

// overlayBadge is the badge on its own, for the Windows taskbar overlay: the number fills the square.
func overlayBadge(size int, s unreadState) *image.NRGBA {
	img := image.NewNRGBA(image.Rect(0, 0, size, size))
	if s.empty() {
		return img
	}
	r := img.Bounds()
	if s.dot {
		r = r.Inset(size / 6)
	}
	drawBadge(img, r, size, s.label())
	return img
}

// badgedIcon is base (square) with the badge in its bottom-right corner.
func badgedIcon(base image.Image, s unreadState) *image.NRGBA {
	size := base.Bounds().Dx()
	img := image.NewNRGBA(image.Rect(0, 0, size, size))
	draw.Draw(img, img.Bounds(), base, base.Bounds().Min, draw.Src)
	if s.empty() {
		return img
	}
	text := s.label()
	h := (size*11 + 8) / 16
	w := h
	if text == "" {
		h = (size*7 + 8) / 16
		w = h
	} else {
		ring := ringWidth(size)
		f, scale := fitFont(text, size-2*ring, (h-2*ring)*7/10)
		w = min(size, max(h, f.width(text, scale)+2*ring+2*scale))
	}
	drawBadge(img, image.Rect(size-w, size-h, size, size), size, text)
	return img
}

// scaleDown shrinks a square image by averaging the pixels each new pixel covers.
func scaleDown(src image.Image, size int) *image.NRGBA {
	b := src.Bounds()
	dst := image.NewNRGBA(image.Rect(0, 0, size, size))
	for y := range size {
		for x := range size {
			var r, g, bl, a, n uint64
			for sy := y * b.Dy() / size; sy < (y+1)*b.Dy()/size; sy++ {
				for sx := x * b.Dx() / size; sx < (x+1)*b.Dx()/size; sx++ {
					cr, cg, cb, ca := src.At(b.Min.X+sx, b.Min.Y+sy).RGBA()
					r, g, bl, a, n = r+uint64(cr), g+uint64(cg), bl+uint64(cb), a+uint64(ca), n+1
				}
			}
			if n == 0 || a == 0 {
				continue
			}
			dst.SetNRGBA(x, y, color.NRGBA{uint8(r * 255 / a), uint8(g * 255 / a), uint8(bl * 255 / a), uint8(a / n >> 8)})
		}
	}
	return dst
}

func encodePNG(img image.Image) ([]byte, error) {
	var b bytes.Buffer
	err := png.Encode(&b, img)
	return b.Bytes(), err
}

// icoImage reads the PNG entry of the given size from an .ico (Cove's own icons store every size as PNG).
func icoImage(ico []byte, size int) (image.Image, error) {
	if len(ico) < 6 {
		return nil, errors.New("not an .ico")
	}
	for i := range int(binary.LittleEndian.Uint16(ico[4:6])) {
		e := 6 + 16*i
		if e+16 > len(ico) || int(ico[e]) != size {
			continue
		}
		n, off := int(binary.LittleEndian.Uint32(ico[e+8:])), int(binary.LittleEndian.Uint32(ico[e+12:]))
		if off < 0 || n < 0 || off+n > len(ico) {
			break
		}
		return png.Decode(bytes.NewReader(ico[off : off+n]))
	}
	return nil, errors.New("no image of that size in the .ico")
}

var trayIconSizes = []int{16, 20, 24, 32, 40, 48}

// badgedICO redraws a tray .ico with the badge at each size.
func badgedICO(ico []byte, s unreadState) ([]byte, error) {
	var images [][]byte
	for _, size := range trayIconSizes {
		base, err := icoImage(ico, size)
		if err != nil {
			return nil, err
		}
		data, err := encodePNG(badgedIcon(base, s))
		if err != nil {
			return nil, err
		}
		images = append(images, data)
	}
	out := []byte{0, 0, 1, 0, byte(len(images)), 0}
	offset := 6 + 16*len(images)
	for i, data := range images {
		size := byte(trayIconSizes[i])
		out = append(out, size, size, 0, 0, 1, 0, 32, 0)
		out = binary.LittleEndian.AppendUint32(out, uint32(len(data)))
		out = binary.LittleEndian.AppendUint32(out, uint32(offset))
		offset += len(data)
	}
	for _, data := range images {
		out = append(out, data...)
	}
	return out, nil
}
