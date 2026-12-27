package quota

import "golang.org/x/sys/windows"

// FreeSpace returns the bytes this process may still write to the disk that holds path.
func FreeSpace(path string) (int64, bool) {
	p, err := windows.UTF16PtrFromString(path)
	if err != nil {
		return 0, false
	}
	var free uint64
	if err := windows.GetDiskFreeSpaceEx(p, &free, nil, nil); err != nil {
		return 0, false
	}
	return int64(free), true
}
