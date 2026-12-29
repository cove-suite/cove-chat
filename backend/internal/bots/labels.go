package bots

import (
	"strings"
	"unicode"
	"unicode/utf8"

	"golang.org/x/text/unicode/norm"

	"cove/backend/internal/models"
)

// Command names and descriptions in other languages (docs/bots-api.md section 8). The folding and name rules are
// shared with the clients through docs/command-label-cases.json.

const (
	maxLabelNameRunes = 32
	zwnj              = '\u200c'
)

// LabelLanguages are the languages a command can carry a label in.
var LabelLanguages = []string{"en", "fa", "ar", "ru", "tr"}

var labelLetters = strings.NewReplacer(
	"\u064a", "\u06cc", // Arabic yeh
	"\u0649", "\u06cc", // alef maksura
	"\u0643", "\u06a9", // Arabic kaf
)

// FoldCommandName is the form in which command names are compared: NFC, lower case (a dotted capital I becomes i),
// Arabic yeh, alef maksura and kaf as their Persian letters, and no zero width non-joiner.
func FoldCommandName(s string) string {
	// NFC comes before the letter mapping, so that a yeh followed by a hamza is first composed into one letter.
	s = norm.NFC.String(strings.ReplaceAll(s, string(zwnj), ""))
	return norm.NFC.String(labelLetters.Replace(strings.ToLower(s)))
}

// ValidLabelName reports whether name can be a command's name in another language: 1 to 32 letters, marks, digits,
// `_`, `-` or zero width non-joiners, the last neither first, last nor doubled. Invisible characters that Unicode
// files under letters or marks are refused too.
func ValidLabelName(name string) bool {
	if n := utf8.RuneCountInString(name); !utf8.ValidString(name) || n < 1 || n > maxLabelNameRunes {
		return false
	}
	prev := rune(0)
	for i, r := range name {
		switch {
		case r == zwnj:
			if i == 0 || prev == zwnj || i+utf8.RuneLen(r) == len(name) {
				return false
			}
		case r == '_' || r == '-':
		case unicode.In(r, unicode.Other_Default_Ignorable_Code_Point, unicode.Variation_Selector):
			return false
		case !unicode.IsLetter(r) && !unicode.IsMark(r) && !unicode.IsDigit(r):
			return false
		}
		prev = r
	}
	return true
}

func validateLabels(c *models.BotCommand) error {
	if len(c.Labels) == 0 {
		c.Labels = nil
		return nil
	}
	known := 0
	for _, lang := range LabelLanguages {
		l, ok := c.Labels[lang]
		if !ok {
			continue
		}
		known++
		if l.Name == "" && l.Description == "" {
			return bad("command %q has an empty %q label", c.Name, lang)
		}
		if l.Name != "" && !ValidLabelName(l.Name) {
			return bad("command %q: the %q name must be 1 to %d letters, digits, _, - or zero width non-joiners, without spaces", c.Name, lang, maxLabelNameRunes)
		}
		if l.Description != "" && (utf8.RuneCountInString(l.Description) > 100 || !cleanText(l.Description)) {
			return bad("command %q: the %q description must be 1 to 100 characters", c.Name, lang)
		}
	}
	if known != len(c.Labels) {
		return bad("command %q has a label in an unknown language (%s)", c.Name, strings.Join(LabelLanguages, ", "))
	}
	return nil
}

// validateLabelNames refuses a label that reads like another command of the set: its name, or its label in the same
// language.
func validateLabelNames(cmds []*models.BotCommand) error {
	names := map[string]string{}
	for _, c := range cmds {
		names[FoldCommandName(c.Name)] = c.Name
	}
	for _, lang := range LabelLanguages {
		used := map[string]string{}
		for _, c := range cmds {
			label := c.Labels[lang].Name
			if label == "" {
				continue
			}
			folded := FoldCommandName(label)
			other, taken := used[folded]
			if !taken {
				other, taken = names[folded]
			}
			if taken && other != c.Name {
				return bad("command %q: the %q name is already used by command %q", c.Name, lang, other)
			}
			used[folded] = c.Name
		}
	}
	return nil
}
