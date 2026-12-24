package passkey

import (
	"slices"
	"testing"
)

func TestRelying(t *testing.T) {
	for _, c := range []struct {
		origins string
		dev     bool
		id      string
		want    []string
	}{
		{"https://chat.example.com", false, "chat.example.com", []string{"https://chat.example.com"}},
		{"https://Chat.Example.com:443/", false, "chat.example.com", []string{"https://chat.example.com"}},
		{"http://localhost:5173, https://a.test:8443,https://b.test,https://a.test", false, "a.test", []string{"https://a.test:8443", "https://a.test"}},
		{"http://localhost:5173", true, "localhost", []string{"http://localhost:5173"}},
		{"http://localhost:5173", false, "", nil},
		{"http://chat.example.com", true, "", nil},
		{"https://192.168.1.10,https://[::1]", true, "", nil},
		{"*", true, "", nil},
		{"https://user@chat.example.com,https://chat.example.com/app,chat.example.com", false, "", nil},
		{"", true, "", nil},
	} {
		rp, ok := Relying(c.origins, c.dev)
		if rp.ID != c.id || ok != (c.id != "") || !slices.Equal(rp.Origins, c.want) {
			t.Errorf("Relying(%q, %v) = %+v %v", c.origins, c.dev, rp, ok)
		}
	}
}
