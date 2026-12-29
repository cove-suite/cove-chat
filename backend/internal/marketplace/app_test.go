package marketplace

import (
	"encoding/json"
	"strings"
	"testing"
)

func appEntry(definition string) Entry {
	e := Entry{
		ID: "org.example.board", Name: "Board", Username: "board", Short: "A task board", Author: "Example",
		Version: "1.0.0", Category: "productivity", Avatar: "board.png", Kind: KindApp,
	}
	if err := json.Unmarshal([]byte(definition), &e.Definition); err != nil {
		panic(err)
	}
	return e
}

func TestAppEntries(t *testing.T) {
	t.Parallel()
	for _, path := range []string{"/cove/connect", "/", "/a_b-c.d/e", "/" + strings.Repeat("a", 199)} {
		e := appEntry(`{"connect_path":"` + path + `"}`)
		if err := e.Validate(); err != nil {
			t.Errorf("%q refused: %v", path, err)
		}
	}
	for _, path := range []string{"", "cove", "//evil.example", "/a//b", "/a/../b", "/..", "https://evil.example",
		"/a?x=1", "/a#b", "/a b", "/a%2e", `/a\\b`, "/a@b", "/a:1", "/" + strings.Repeat("a", 200)} {
		e := appEntry(`{"connect_path":"` + path + `"}`)
		if err := e.Validate(); err == nil {
			t.Errorf("%q accepted", path)
		}
	}
	for _, extra := range []string{
		`"config":[{"key":"a","type":"string","label":"A"}]`, `"commands":[{"name":"a","description":"A","reply":"a"}]`,
		`"template":"hi"`, `"schedule":{"mode":"recurring"}`,
	} {
		e := appEntry(`{"connect_path":"/c",` + extra + `}`)
		if err := e.Validate(); err == nil {
			t.Errorf("accepted with %s", extra)
		}
	}
	// Other kinds take no connect_path, and a package's rules cannot be an app: the engine does not run one.
	welcome := appEntry(`{"template":"hi","connect_path":"/c"}`)
	welcome.Kind = KindWelcome
	if err := welcome.Validate(); err == nil {
		t.Error("a welcome bot with a connect_path was accepted")
	}
	if err := ValidateRules(KindApp, &Definition{ConnectPath: "/c"}); err == nil {
		t.Error("rules of kind app were accepted")
	}
}
