//go:build darwin && cgo

package main

/*
#cgo CFLAGS: -x objective-c
#cgo LDFLAGS: -framework Cocoa
#include <stdlib.h>
#import <Cocoa/Cocoa.h>

static void coveSetDockBadge(const char *label) {
    NSString *text = [[NSString alloc] initWithUTF8String:label];
    dispatch_async(dispatch_get_main_queue(), ^{
        [[NSApp dockTile] setBadgeLabel:([text length] > 0 ? text : nil)];
    });
}
*/
import "C"

import "unsafe"

// showUnread sets the Dock badge; macOS has no tray icon here (see internal/tray).
func showUnread(s unreadState) {
	label := s.label()
	if s.dot {
		label = "•"
	}
	c := C.CString(label)
	defer C.free(unsafe.Pointer(c))
	C.coveSetDockBadge(c)
}
