package covetheme

import (
	"math"
	"regexp"
	"strconv"
	"strings"
	"unicode"
)

const space = `[\s\v\p{Z}\x{FEFF}]`

var (
	tripletRe = regexp.MustCompile(`^(\d{1,3}(?:\.\d{1,2})?)` + space + `+(\d{1,3}(?:\.\d{1,2})?)%` + space + `+(\d{1,3}(?:\.\d{1,2})?)%$`)
	hexRe     = regexp.MustCompile(`^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$`)
)

// color is a parsed theme colour, rounded to one decimal like the clients' canonical "H S% L%" form.
type color struct{ h, s, l float64 }

func round1(n float64) float64 { return math.Floor(n*10+0.5) / 10 }

func trimJS(s string) string {
	return strings.TrimFunc(s, func(r rune) bool { return unicode.IsSpace(r) || r == 0xfeff })
}

func parseColor(v any) (color, bool) {
	s, ok := v.(string)
	if !ok {
		return color{}, false
	}
	s = trimJS(s)
	if hexRe.MatchString(s) {
		h := s[1:]
		if len(h) == 3 {
			h = string([]byte{h[0], h[0], h[1], h[1], h[2], h[2]})
		}
		n, _ := strconv.ParseUint(h, 16, 32)
		c := hexToHSL(float64(n>>16&0xff)/255, float64(n>>8&0xff)/255, float64(n&0xff)/255)
		return color{round1(c.h), round1(c.s), round1(c.l)}, true
	}
	m := tripletRe.FindStringSubmatch(s)
	if m == nil {
		return color{}, false
	}
	part := func(i int, hi float64) float64 {
		n, _ := strconv.ParseFloat(m[i], 64)
		return round1(min(n, hi))
	}
	return color{part(1, 360), part(2, 100), part(3, 100)}, true
}

func hexToHSL(r, g, b float64) color {
	hi, lo := max(r, g, b), min(r, g, b)
	l := (hi + lo) / 2
	if hi == lo {
		return color{0, 0, l * 100}
	}
	d := hi - lo
	s := d / (hi + lo)
	if l > 0.5 {
		s = d / (2 - hi - lo)
	}
	var h float64
	switch hi {
	case r:
		h = (g - b) / d
		if g < b {
			h += 6
		}
	case g:
		h = (b-r)/d + 2
	default:
		h = (r-g)/d + 4
	}
	return color{h * 60, s * 100, l * 100}
}

func (c color) luminance() float64 {
	h, s, l := math.Mod(c.h, 360), c.s/100, c.l/100
	a := s * min(l, 1-l)
	f := func(n float64) float64 {
		k := math.Mod(n+h/30, 12)
		v := math.Floor((l-a*max(-1, min(k-3, 9-k, 1)))*255+0.5) / 255
		if v <= 0.03928 {
			return v / 12.92
		}
		return math.Pow((v+0.055)/1.055, 2.4)
	}
	return 0.2126*f(0) + 0.7152*f(8) + 0.0722*f(4)
}

func contrast(a, b color) float64 {
	x, y := a.luminance(), b.luminance()
	return (max(x, y) + 0.05) / (min(x, y) + 0.05)
}
