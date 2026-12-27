// Guest is a bot that misbehaves on request, for the sandbox tests of internal/botrt. It is built by the tests with
// the standard Go toolchain; it is not part of the server.
package main

import (
	"fmt"
	"strconv"
	"strings"

	covebot "github.com/cove-suite/cove-chat/packages/cove-bot-sdk/go"
)

func init() { covebot.OnEvent(handle) }

func main() {}

var hog [][]byte

func handle(ev *covebot.Event) error {
	if ev.Type == "message.location" && ev.Location != nil {
		// Answers with a place one degree north, so a test can see the event arrived with its coordinates.
		_, err := covebot.ReplyLocation(ev, covebot.Location{Lat: ev.Location.Lat + 1, Lng: ev.Location.Lng, Name: "north"})
		return err
	}
	if ev.Type == "message.contact" && ev.Contact != nil {
		// Hands the same account back as a card, so a test can see the event arrived with its fields.
		_, err := covebot.ReplyContact(ev, ev.Contact.UserID)
		return err
	}
	if ev.Type != "command" {
		return nil
	}
	arg := ev.Command.Args
	switch ev.Command.Name {
	case "spin":
		x := 0
		for {
			x++
			if x == -1 {
				return nil
			}
		}
	case "alloc":
		for {
			hog = append(hog, make([]byte, 1<<20))
		}
	case "crash":
		panic("boom")
	case "fetch":
		resp, err := covebot.Fetch(covebot.FetchRequest{URL: arg})
		if err != nil {
			_, e := covebot.Reply(ev, "error: "+err.Error())
			return e
		}
		_, e := covebot.Reply(ev, fmt.Sprintf("status %d body %s", resp.Status, strings.TrimSpace(resp.Body)))
		return e
	case "fetchinfo":
		// args: url, optionally followed by a space and max_bytes
		url, maxBytes, _ := strings.Cut(arg, " ")
		n, _ := strconv.Atoi(maxBytes)
		resp, err := covebot.Fetch(covebot.FetchRequest{URL: url, MaxBytes: n})
		if err != nil {
			_, e := covebot.Reply(ev, "error: "+err.Error())
			return e
		}
		_, e := covebot.Reply(ev, fmt.Sprintf("status %d len %d b64 %d truncated %v", resp.Status, len(resp.Body), len(resp.BodyBase64), resp.Truncated))
		return e
	case "where":
		_, err := covebot.SendLocation(ev.ChannelID, covebot.Location{Lat: 41.0082, Lng: 28.9784, Name: arg})
		return err
	case "card":
		_, err := covebot.SendContact(ev.ChannelID, arg)
		return err
	case "whoami":
		_, err := covebot.Reply(ev, fmt.Sprintf("chat=%s bot=%s", ev.User.ChatRole, ev.User.BotRole))
		return err
	case "member":
		u, err := covebot.GetMember(ev.ChannelID, arg)
		if err != nil {
			_, e := covebot.Reply(ev, "error: "+err.Error())
			return e
		}
		_, e := covebot.Reply(ev, fmt.Sprintf("member chat=%s bot=%s", u.ChatRole, u.BotRole))
		return e
	case "say":
		_, err := covebot.Reply(ev, arg)
		return err
	case "deny":
		return covebot.React(ev.ChannelID, "nomessage", "👍")
	}
	return nil
}
