//go:build windows

package main

import (
	"fmt"
	"log"
	"runtime"
	"sync"
	"syscall"
	"time"
	"unsafe"

	"golang.org/x/sys/windows"

	"cove/desktop/internal/tray"
)

var (
	ole32                   = windows.NewLazySystemDLL("ole32.dll")
	procCoInitializeEx      = ole32.NewProc("CoInitializeEx")
	procCoCreateInstance    = ole32.NewProc("CoCreateInstance")
	procCreateIconFromRes   = user32.NewProc("CreateIconFromResourceEx")
	procDestroyIcon         = user32.NewProc("DestroyIcon")
	procRegisterMessage     = user32.NewProc("RegisterWindowMessageW")
	procCallWindowProc      = user32.NewProc("CallWindowProcW")
	procGetDpiForWindow     = user32.NewProc("GetDpiForWindow")
	clsidTaskbarList        = windows.GUID{Data1: 0x56FDF344, Data2: 0xFD6D, Data3: 0x11D0, Data4: [8]byte{0x95, 0x8A, 0x00, 0x60, 0x97, 0xC9, 0xA0, 0x90}}
	iidTaskbarList3         = windows.GUID{Data1: 0xEA1AFB91, Data2: 0x9E28, Data3: 0x4B86, Data4: [8]byte{0x90, 0xE9, 0x9E, 0x9F, 0x8A, 0x5E, 0xEF, 0xAF}}
	gwlpWndProc             = ^uintptr(3) // -4
	taskbarWake             = make(chan struct{}, 1)
	taskbarOnce             sync.Once
	taskbarShown            unreadShared
	oldWndProc              uintptr
	msgTaskbarButtonCreated uint32
)

// unreadShared is the state the taskbar thread draws next.
type unreadShared struct {
	mu sync.Mutex
	s  unreadState
}

// taskbarList is the COM object; only the methods used are named.
type taskbarList struct{ vtbl *[21]uintptr }

const (
	vtblHrInit         = 3
	vtblSetOverlayIcon = 18
)

// windowsTrayIcon is the tray icon for the theme, with the badge when there is one.
func windowsTrayIcon(light bool, s unreadState) []byte {
	ico := iconForTheme(light)
	if s.empty() {
		return ico
	}
	badged, err := badgedICO(ico, s)
	if err != nil {
		log.Printf("badge: tray icon: %v", err)
		return ico
	}
	return badged
}

// showUnread draws the state on the tray icon and on the taskbar button.
func showUnread(s unreadState) {
	tray.SetIcon(windowsTrayIcon(systemUsesLightTheme(), s))
	taskbarShown.mu.Lock()
	taskbarShown.s = s
	taskbarShown.mu.Unlock()
	refreshTaskbarOverlay()
}

// refreshTaskbarOverlay puts the overlay on again: after a change, and when the window comes back from the tray.
func refreshTaskbarOverlay() {
	taskbarOnce.Do(func() { go runTaskbarOverlay() })
	select {
	case taskbarWake <- struct{}{}:
	default:
	}
}

// runTaskbarOverlay owns the COM object on one thread.
func runTaskbarOverlay() {
	runtime.LockOSThread()
	list, err := newTaskbarList()
	if err != nil {
		log.Printf("badge: %v", err)
		return
	}
	var hwnd windows.HWND
	for range taskbarWake {
		for tries := 0; hwnd == 0 && tries < 20; tries++ {
			if hwnd = findAppWindow(); hwnd != 0 {
				watchTaskbarButton(hwnd)
			} else {
				time.Sleep(500 * time.Millisecond)
			}
		}
		if hwnd != 0 {
			setOverlay(list, hwnd)
		}
	}
}

// newTaskbarList creates the taskbar's COM object for the calling thread, which the caller keeps locked.
func newTaskbarList() (*taskbarList, error) {
	const apartmentThreaded, inProcessServer = 2, 1
	procCoInitializeEx.Call(0, apartmentThreaded)
	var list *taskbarList
	hr, _, _ := procCoCreateInstance.Call(uintptr(unsafe.Pointer(&clsidTaskbarList)), 0, inProcessServer,
		uintptr(unsafe.Pointer(&iidTaskbarList3)), uintptr(unsafe.Pointer(&list)))
	if int32(hr) < 0 || list == nil {
		return nil, fmt.Errorf("no taskbar list (0x%x)", uint32(hr))
	}
	if hr, _, _ = syscall.SyscallN(list.vtbl[vtblHrInit], uintptr(unsafe.Pointer(list))); int32(hr) < 0 {
		return nil, fmt.Errorf("taskbar list did not start (0x%x)", uint32(hr))
	}
	return list, nil
}

// watchTaskbarButton asks for the overlay again whenever Windows creates the taskbar button anew: Explorer
// restarted, or the window returned from the tray.
func watchTaskbarButton(hwnd windows.HWND) {
	name, err := windows.UTF16PtrFromString("TaskbarButtonCreated")
	if err != nil {
		return
	}
	m, _, _ := procRegisterMessage.Call(uintptr(unsafe.Pointer(name)))
	old, _, _ := procGetWindowLongPtr.Call(uintptr(hwnd), gwlpWndProc)
	if m == 0 || old == 0 {
		return
	}
	msgTaskbarButtonCreated, oldWndProc = uint32(m), old
	procSetWindowLongPtr.Call(uintptr(hwnd), gwlpWndProc, syscall.NewCallback(taskbarWndProc))
}

func taskbarWndProc(hwnd, msg, wparam, lparam uintptr) uintptr {
	if uint32(msg) == msgTaskbarButtonCreated {
		refreshTaskbarOverlay()
	}
	r, _, _ := procCallWindowProc.Call(oldWndProc, hwnd, msg, wparam, lparam)
	return r
}

// overlayIcon turns the badge into an HICON at the taskbar's small-icon size; the caller destroys it.
func overlayIcon(size int, s unreadState) uintptr {
	data, err := encodePNG(overlayBadge(size, s))
	if err != nil {
		return 0
	}
	h, _, _ := procCreateIconFromRes.Call(uintptr(unsafe.Pointer(&data[0])), uintptr(len(data)), 1, 0x00030000, uintptr(size), uintptr(size), 0)
	return h
}

// setOverlay fails quietly while the window has no taskbar button (hidden to the tray).
func setOverlay(list *taskbarList, hwnd windows.HWND) {
	taskbarShown.mu.Lock()
	s := taskbarShown.s
	taskbarShown.mu.Unlock()
	var icon uintptr
	var desc *uint16
	if !s.empty() {
		size := 16
		if procGetDpiForWindow.Find() == nil {
			if dpi, _, _ := procGetDpiForWindow.Call(uintptr(hwnd)); dpi != 0 {
				size = int(dpi) * 16 / 96
			}
		}
		if icon = overlayIcon(size, s); icon == 0 {
			return
		}
		defer procDestroyIcon.Call(icon)
		desc, _ = windows.UTF16PtrFromString(s.description())
	}
	syscall.SyscallN(list.vtbl[vtblSetOverlayIcon], uintptr(unsafe.Pointer(list)), uintptr(hwnd), icon, uintptr(unsafe.Pointer(desc)))
	runtime.KeepAlive(desc)
}
