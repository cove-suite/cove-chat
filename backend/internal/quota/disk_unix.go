//go:build !windows

package quota

import "golang.org/x/sys/unix"

// FreeSpace returns the bytes an ordinary process may still write to the disk that holds path.
func FreeSpace(path string) (int64, bool) {
	var st unix.Statfs_t
	if err := unix.Statfs(path, &st); err != nil {
		return 0, false
	}
	return int64(st.Bavail) * int64(st.Bsize), true //nolint:unconvert // the field types differ per platform
}
