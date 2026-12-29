//go:build windows

package urlscheme

import "golang.org/x/sys/windows/registry"

// Register writes HKCU\Software\Classes\cove; no admin rights needed.
func Register(exe string) error {
	const key = `Software\Classes\cove`
	for _, v := range []struct{ path, name, value string }{
		{key, "", "URL:Cove"},
		{key, "URL Protocol", ""},
		{key + `\shell\open\command`, "", windowsCommand(exe)},
	} {
		k, _, err := registry.CreateKey(registry.CURRENT_USER, v.path, registry.SET_VALUE)
		if err != nil {
			return err
		}
		err = k.SetStringValue(v.name, v.value)
		k.Close()
		if err != nil {
			return err
		}
	}
	return nil
}
