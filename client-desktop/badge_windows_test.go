//go:build windows

package main

import (
	"runtime"
	"testing"
	"unsafe"

	"golang.org/x/sys/windows"
)

func TestWindowsCanLoadTheOverlayIcon(t *testing.T) {
	for _, size := range []int{16, 20, 24, 32, 48} {
		h := overlayIcon(size, unreadState{count: 100})
		if h == 0 {
			t.Errorf("size %d: Windows could not load the overlay", size)
			continue
		}
		procDestroyIcon.Call(h)
	}
}

// On a window that is never shown: the COM calls run, and a new taskbar button asks for the overlay again.
func TestTaskbarOverlayCalls(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	class, _ := windows.UTF16PtrFromString("STATIC")
	h, _, _ := user32.NewProc("CreateWindowExW").Call(0, uintptr(unsafe.Pointer(class)), 0, 0, 0, 0, 0, 0, 0, 0, 0, 0)
	if h == 0 {
		t.Skip("no window station")
	}
	defer user32.NewProc("DestroyWindow").Call(h)

	list, err := newTaskbarList()
	if err != nil {
		t.Skipf("no taskbar in this session: %v", err)
	}
	taskbarShown.s = unreadState{count: 3}
	setOverlay(list, windows.HWND(h))
	taskbarShown.s = unreadState{}
	setOverlay(list, windows.HWND(h))

	taskbarOnce.Do(func() {}) // keep the real overlay thread out of this test
	watchTaskbarButton(windows.HWND(h))
	procSendMessageW.Call(h, uintptr(msgTaskbarButtonCreated), 0, 0)
	select {
	case <-taskbarWake:
	default:
		t.Error("a new taskbar button did not ask for the overlay")
	}
}
