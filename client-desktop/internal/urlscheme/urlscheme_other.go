//go:build !windows && !linux

package urlscheme

// Register does nothing: the macOS app bundle declares the scheme (wails.json "protocols").
func Register(string) error { return nil }
