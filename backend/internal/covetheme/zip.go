package covetheme

import (
	"bytes"
	"compress/flate"
	"encoding/binary"
	"hash/crc32"
	"io"
	"sort"
	"strings"
	"unicode/utf8"
)

// The archive is read by hand, like the web and Android readers: everything in the central directory is checked
// before anything is inflated, and entries may not share bytes.

const (
	maxArchiveBytes = 10 << 20
	maxEntries      = 20
	maxEntryBytes   = 4 << 20
	maxTotalBytes   = 20 << 20
	maxRatio        = 100
	ratioFloorBytes = maxJSONBytes
	maxNameBytes    = 200

	eocdSig = 0x06054b50
	cenSig  = 0x02014b50
	locSig  = 0x04034b50
)

type zipEntry struct {
	name                          string
	method, crc, compressed, size int
	offset                        int
	dir                           bool
}

type zipFile struct {
	name string
	data []byte
}

func safeName(name string) bool {
	if name == "" || len(name) > maxNameBytes || !utf8.ValidString(name) {
		return false
	}
	for _, r := range name {
		if r < 0x20 || r == 0x7f || r == '\\' {
			return false
		}
	}
	if strings.HasPrefix(name, "/") || (len(name) > 1 && name[1] == ':' && isLetter(name[0])) {
		return false
	}
	for _, seg := range strings.Split(strings.TrimSuffix(name, "/"), "/") {
		if seg == "" || seg == "." || seg == ".." {
			return false
		}
	}
	return true
}

func isLetter(c byte) bool { return c >= 'a' && c <= 'z' || c >= 'A' && c <= 'Z' }

func readZip(b []byte) ([]zipFile, error) {
	if len(b) > maxArchiveBytes {
		return nil, fail("zip_too_large", "")
	}
	if len(b) < 22 {
		return nil, fail("zip_invalid", "")
	}
	le := binary.LittleEndian
	u16 := func(o int) int { return int(le.Uint16(b[o:])) }
	u32 := func(o int) int { return int(le.Uint32(b[o:])) }

	eocd := -1
	for i := len(b) - 22; i >= max(0, len(b)-22-0xffff); i-- {
		if le.Uint32(b[i:]) == eocdSig {
			eocd = i
			break
		}
	}
	if eocd < 0 {
		return nil, fail("zip_invalid", "")
	}
	total, cdSize, cdOffset := u16(eocd+10), u32(eocd+12), u32(eocd+16)
	switch {
	case total == 0xffff || cdSize == 0xffffffff || cdOffset == 0xffffffff:
		return nil, fail("zip_unsupported", "zip64")
	case u16(eocd+4) != 0 || u16(eocd+6) != 0 || u16(eocd+8) != total:
		return nil, fail("zip_unsupported", "multi-disk")
	case total > maxEntries:
		return nil, fail("zip_too_many_entries", "")
	case cdOffset+cdSize > eocd:
		return nil, fail("zip_invalid", "")
	}

	var central []zipEntry
	p := cdOffset
	for i := 0; i < total; i++ {
		if p+46 > eocd || le.Uint32(b[p:]) != cenSig {
			return nil, fail("zip_invalid", "")
		}
		madeBy, flags := u16(p+4), u16(p+8)
		e := zipEntry{method: u16(p + 10), crc: u32(p + 16), compressed: u32(p + 20), size: u32(p + 24), offset: u32(p + 42)}
		nameLen, extraLen, commentLen := u16(p+28), u16(p+30), u16(p+32)
		attrs := u32(p + 38)
		if nameLen > maxNameBytes {
			return nil, fail("zip_unsafe_path", "")
		}
		if p+46+nameLen+extraLen+commentLen > eocd {
			return nil, fail("zip_invalid", "")
		}
		e.name = string(b[p+46 : p+46+nameLen])
		switch {
		case !safeName(e.name):
			return nil, fail("zip_unsafe_path", "")
		case flags&1 != 0 || flags&0x40 != 0:
			return nil, fail("zip_encrypted", "")
		case madeBy>>8 == 3 && (attrs>>16)&0o170000 == 0o120000:
			return nil, fail("zip_symlink", e.name)
		case e.method != 0 && e.method != 8:
			return nil, fail("zip_unsupported", "method")
		case e.compressed == 0xffffffff || e.size == 0xffffffff || e.offset == 0xffffffff:
			return nil, fail("zip_unsupported", "zip64")
		}
		e.dir = strings.HasSuffix(e.name, "/")
		central = append(central, e)
		p += 46 + nameLen + extraLen + commentLen
	}

	seen := map[string]bool{}
	sum := 0
	for _, e := range central {
		key := strings.ToLower(e.name)
		if seen[key] {
			return nil, fail("zip_duplicate", e.name)
		}
		seen[key] = true
		if e.dir {
			continue
		}
		if e.size > maxEntryBytes {
			return nil, fail("zip_bomb", e.name)
		}
		if sum += e.size; sum > maxTotalBytes {
			return nil, fail("zip_bomb", "")
		}
		if e.size > ratioFloorBytes && float64(e.size)/float64(max(1, e.compressed)) > maxRatio {
			return nil, fail("zip_bomb", e.name)
		}
	}

	type span struct {
		start, end, data int
		e                zipEntry
	}
	var spans []span
	for _, e := range central {
		if e.dir {
			continue
		}
		if e.offset+30 > cdOffset || le.Uint32(b[e.offset:]) != locSig {
			return nil, fail("zip_invalid", e.name)
		}
		data := e.offset + 30 + u16(e.offset+26) + u16(e.offset+28)
		end := data + e.compressed
		if data > cdOffset || end > cdOffset {
			return nil, fail("zip_invalid", e.name)
		}
		spans = append(spans, span{e.offset, end, data, e})
	}
	sort.Slice(spans, func(i, j int) bool { return spans[i].start < spans[j].start })
	for i := 1; i < len(spans); i++ {
		if spans[i].start < spans[i-1].end {
			return nil, fail("zip_overlap", "")
		}
	}

	out := make([]zipFile, 0, len(spans))
	for _, s := range spans {
		raw := b[s.data:s.end]
		var data []byte
		if s.e.method == 0 {
			if s.e.compressed != s.e.size {
				return nil, fail("zip_corrupt", s.e.name)
			}
			data = raw
		} else {
			var err error
			data, err = io.ReadAll(io.LimitReader(flate.NewReader(bytes.NewReader(raw)), int64(s.e.size)+1))
			if err != nil || len(data) != s.e.size {
				return nil, fail("zip_corrupt", s.e.name)
			}
		}
		if int(crc32.ChecksumIEEE(data)) != s.e.crc {
			return nil, fail("zip_corrupt", s.e.name)
		}
		out = append(out, zipFile{s.e.name, data})
	}
	return out, nil
}
