package bots

import (
	"encoding/json"
	"os"
	"testing"

	"cove/backend/internal/models"
)

func TestCommandLabelSharedCases(t *testing.T) {
	t.Parallel()
	raw, err := os.ReadFile("../../../docs/command-label-cases.json")
	if err != nil {
		t.Fatal(err)
	}
	var cases struct {
		Fold    []struct{ In, Out string }
		Valid   []string
		Invalid []string
	}
	if err := json.Unmarshal(raw, &cases); err != nil {
		t.Fatal(err)
	}
	if len(cases.Fold) == 0 || len(cases.Valid) == 0 || len(cases.Invalid) == 0 {
		t.Fatal("a case list is empty")
	}
	for _, c := range cases.Fold {
		if got := FoldCommandName(c.In); got != c.Out {
			t.Errorf("fold(%+q) = %+q, want %+q", c.In, got, c.Out)
		}
		if got := FoldCommandName(c.Out); got != c.Out {
			t.Errorf("fold(%+q) is not stable: %+q", c.Out, got)
		}
	}
	for _, s := range cases.Valid {
		if !ValidLabelName(s) {
			t.Errorf("%+q should be valid", s)
		}
	}
	for _, s := range cases.Invalid {
		if ValidLabelName(s) {
			t.Errorf("%+q should be invalid", s)
		}
	}
}

func TestValidateCommandLabels(t *testing.T) {
	t.Parallel()
	cmd := func(name string, labels map[string]models.CommandLabel) *models.BotCommand {
		return &models.BotCommand{Name: name, Description: "d", Labels: labels}
	}
	fa := func(name string) map[string]models.CommandLabel {
		return map[string]models.CommandLabel{"fa": {Name: name}}
	}
	ok := [][]*models.BotCommand{
		{cmd("task", fa("کار")), cmd("list", fa("فهرست"))},
		{cmd("task", map[string]models.CommandLabel{"en": {Name: "Task"}, "tr": {Description: "Görev ekle"}})},
		// The same word in two languages is no clash.
		{cmd("task", fa("کار")), cmd("list", map[string]models.CommandLabel{"ar": {Name: "کار"}})},
	}
	for i, set := range ok {
		if err := ValidateCommands(set); err != nil {
			t.Errorf("set %d refused: %v", i, err)
		}
	}
	refused := map[string][]*models.BotCommand{
		"unknown language":       {cmd("task", map[string]models.CommandLabel{"de": {Name: "a"}})},
		"empty label":            {cmd("task", map[string]models.CommandLabel{"fa": {}})},
		"bad name":               {cmd("task", fa("two words"))},
		"long description":       {cmd("task", map[string]models.CommandLabel{"fa": {Description: string(make([]rune, 101))}})},
		"another command's name": {cmd("task", nil), cmd("list", fa("TASK"))},
		"name defined later":     {cmd("list", fa("task")), cmd("task", nil)},
		"same folded label":      {cmd("task", fa("يك")), cmd("list", fa("یک"))},
	}
	for why, set := range refused {
		if err := ValidateCommands(set); err == nil {
			t.Errorf("%s: accepted", why)
		}
	}
	c := cmd("task", map[string]models.CommandLabel{})
	if err := ValidateCommand(c); err != nil || c.Labels != nil {
		t.Errorf("empty labels: %v %v", err, c.Labels)
	}
}
