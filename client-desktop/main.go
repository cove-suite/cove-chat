package main

import (
	"context"
	"embed"
	"log"
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"time"

	"github.com/wailsapp/wails/v2"
	"github.com/wailsapp/wails/v2/pkg/options"
	"github.com/wailsapp/wails/v2/pkg/options/assetserver"
	"github.com/wailsapp/wails/v2/pkg/options/mac"
	"github.com/wailsapp/wails/v2/pkg/options/windows"
	wailsruntime "github.com/wailsapp/wails/v2/pkg/runtime"

	"cove/desktop/internal/popup"
	"cove/desktop/internal/updater"
	"cove/desktop/internal/urlscheme"
)

// frontend/dist is embedded at build time via `wails build`.
// In this monorepo layout, we use a symlink 'frontend' pointing to '../client-web'.
//
//go:embed all:frontend/dist
var assets embed.FS

func main() {
	// The notification popups run in a second, minimal copy of this program (Wails allows one window per process).
	byLink := launchedByLink(os.Args[1:])
	if !byLink && slices.Contains(os.Args[1:], popup.Flag) {
		runPopupProcess()
		return
	}
	// After an update the new copy is started while the old one is still closing; wait for it so the
	// single-instance lock below is free instead of the new copy handing over to a dying process.
	if pid, ok := updater.ParseRelaunchArg(os.Args[1:]); ok && !byLink {
		updater.WaitForExit(pid, 15*time.Second)
	}
	app := NewApp()
	// A cove:// link that started the app (Windows, Linux) waits until the web UI takes it.
	app.receiveArgs(os.Args[1:])
	registerLinkScheme()
	// Calls on air-gapped servers: events need the Wails context, which only exists after startup.
	var mediaCtx context.Context
	mediaBridge := NewMediaBridge(func(event string, data ...any) {
		if mediaCtx != nil {
			wailsruntime.EventsEmit(mediaCtx, event, data...)
		}
	})

	// The last theme background the web UI reported, so a light theme does not start on a dark flash.
	windowBg := savedWindowBackground()

	err := wails.Run(&options.App{
		Title:            "Cove",
		Width:            1280,
		Height:           820,
		MinWidth:         800,
		MinHeight:        600,
		BackgroundColour: &windowBg,

		AssetServer: &assetserver.Options{
			Assets: assets,
		},

		// Lifecycle hooks
		OnStartup: func(ctx context.Context) {
			mediaCtx = ctx
			app.Startup(ctx)
			installTerminateHook(app) // macOS: Dock > Quit must quit, not hide (see terminate_darwin.go)
		},
		OnShutdown: app.Shutdown,

		// Closing hides to the tray (see window.go); only the tray's Quit really exits.
		OnBeforeClose: app.beforeClose,
		StartHidden:   !byLink && startedHidden() && runtime.GOOS != "darwin",
		SingleInstanceLock: &options.SingleInstanceLock{
			UniqueId: "com.cove.chat.desktop",
			OnSecondInstanceLaunch: func(data options.SecondInstanceData) {
				app.showWindow()
				app.receiveArgs(data.Args)
			},
		},
		OnDomReady: app.DomReady,
		Menu:       app.appMenu(),

		// Expose App struct methods to the frontend via window.go.*
		Bind: []any{app, &PopupApp{}, mediaBridge},

		// The web UI draws its own title bar (see DesktopTitleBar) so the window reads as one surface, like
		// Telegram. Windows and Linux therefore run frameless; macOS keeps its native traffic lights inset into
		// that bar via the transparent full-size title bar below.
		Frameless: runtime.GOOS != "darwin",
		Windows: &windows.Options{
			Theme:                windows.SystemDefault,
			WebviewIsTransparent: false,
			WindowIsTranslucent:  false,
			ZoomFactor:           1.0,
			// Keep the web view's storage (localStorage, IndexedDB with cached keys) in the app data folder with the
			// rest of the user's data, instead of a folder named after the executable.
			WebviewUserDataPath: filepath.Join(dataDir(), "webview"),
		},

		// macOS specific
		Mac: &mac.Options{
			TitleBar: &mac.TitleBar{
				TitlebarAppearsTransparent: true,
				HideTitle:                  true,
				HideToolbarSeparator:       true,
				FullSizeContent:            true,
				// A toolbar makes macOS centre the traffic lights in a taller title area (about 52px) instead of
				// pinning them to the top edge, so they line up with the 48px headers drawn by the web UI.
				UseToolbar: true,
			},
			WebviewIsTransparent: true,
			WindowIsTranslucent:  true,
			// cove:// links (the scheme is in Info.plist), both at first start and while running.
			OnUrlOpen: app.receiveDeepLink,
		},
	})
	if err != nil {
		log.Fatalf("Wails run error: %v", err)
	}
}

// registerLinkScheme points cove:// links at this program. Only release builds do it, so a development build does not
// take the links away from the installed app.
func registerLinkScheme() {
	if buildVersion == "" {
		return
	}
	go func() {
		if exe, err := os.Executable(); err == nil {
			if err := urlscheme.Register(exe); err != nil {
				log.Printf("cove:// links not registered: %v", err)
			}
		}
	}()
}
