package covebot

import (
	"testing"
)

func TestReplyAndKV(t *testing.T) {
	kv := map[string]string{}
	var sent []map[string]any
	restore := SetTestHost(func(name string, req map[string]any) (any, *Error) {
		switch name {
		case "send_message":
			sent = append(sent, req)
			return map[string]any{"message_id": "m1"}, nil
		case "kv_set":
			kv[req["key"].(string)] = req["value"].(string)
			return map[string]any{}, nil
		case "kv_get":
			v, ok := kv[req["key"].(string)]
			if !ok {
				return map[string]any{"found": false}, nil
			}
			return map[string]any{"found": true, "value": v}, nil
		}
		return nil, &Error{Code: "invalid_request", Message: "unknown " + name}
	})
	defer restore()

	OnEvent(func(ev *Event) error {
		if err := KVSet("last", ev.Command.Args); err != nil {
			return err
		}
		_, err := Reply(ev, "got "+ev.Command.Args)
		return err
	})
	rc := Dispatch([]byte(`{"v":1,"type":"command","channel_id":"c1","command":{"name":"x","args":"hello"},"message":{"id":"m0"}}`))
	if rc != 0 {
		t.Fatalf("handler returned %d", rc)
	}
	if len(sent) != 1 || sent[0]["text"] != "got hello" || sent[0]["channel_id"] != "c1" {
		t.Fatalf("sent = %+v", sent)
	}
	if v, found, err := KVGet("last"); err != nil || !found || v != "hello" {
		t.Fatalf("kv = %q %v %v", v, found, err)
	}
}

func TestHostErrorsAreTyped(t *testing.T) {
	restore := SetTestHost(func(string, map[string]any) (any, *Error) {
		return nil, &Error{Code: "permission_denied", Message: "no"}
	})
	defer restore()
	_, err := SendMessage("c1", "x")
	if !IsCode(err, "permission_denied") {
		t.Fatalf("err = %v", err)
	}
}

func TestFormatOptionIsSentOnlyWhenAsked(t *testing.T) {
	var calls []map[string]any
	var names []string
	restore := SetTestHost(func(name string, req map[string]any) (any, *Error) {
		names = append(names, name)
		calls = append(calls, req)
		return map[string]any{"message_id": "m1"}, nil
	})
	defer restore()

	if _, err := SendMessage("c1", "plain default"); err != nil {
		t.Fatal(err)
	}
	if _, ok := calls[0]["format"]; ok {
		t.Fatalf("no option must send no format: %+v", calls[0])
	}
	if _, err := SendMessage("c1", "**raw**", Plain()); err != nil {
		t.Fatal(err)
	}
	if calls[1]["format"] != "plain" {
		t.Fatalf("Plain() must send format plain: %+v", calls[1])
	}
	if _, err := Reply(&Event{ChannelID: "c1", Message: &Message{ID: "m0"}}, "x", Markdown()); err != nil {
		t.Fatal(err)
	}
	if calls[2]["format"] != "markdown" || calls[2]["reply_to"] != "m0" {
		t.Fatalf("Reply with Markdown(): %+v", calls[2])
	}
	if err := EditMessage("c1", "m1", "y", Plain()); err != nil {
		t.Fatal(err)
	}
	if names[3] != "edit_message" || calls[3]["format"] != "plain" || calls[3]["message_id"] != "m1" {
		t.Fatalf("EditMessage with Plain(): %s %+v", names[3], calls[3])
	}
	if err := EditMessage("c1", "m1", "z"); err != nil {
		t.Fatal(err)
	}
	if _, ok := calls[4]["format"]; ok {
		t.Fatalf("no option must send no format on edit: %+v", calls[4])
	}
}

func TestLocationEventAndSendLocation(t *testing.T) {
	var sent []map[string]any
	restore := SetTestHost(func(name string, req map[string]any) (any, *Error) {
		if name == "send_location" {
			sent = append(sent, req)
			return map[string]any{"message_id": "m2"}, nil
		}
		return nil, &Error{Code: "invalid_request", Message: "unknown " + name}
	})
	defer restore()

	OnEvent(func(ev *Event) error {
		if ev.Type != "message.location" || ev.Location == nil {
			t.Errorf("event = %+v", ev)
			return nil
		}
		_, err := ReplyLocation(ev, Location{Lat: ev.Location.Lat + 1, Lng: ev.Location.Lng, Name: "Meet here"})
		return err
	})
	rc := Dispatch([]byte(`{"v":1,"type":"message.location","channel_id":"c1","message":{"id":"m0"},"location":{"lat":41.5,"lng":29,"live":true}}`))
	if rc != 0 {
		t.Fatalf("handler returned %d", rc)
	}
	if len(sent) != 1 || sent[0]["lat"] != 42.5 || sent[0]["name"] != "Meet here" || sent[0]["reply_to"] != "m0" || sent[0]["channel_id"] != "c1" {
		t.Fatalf("sent = %+v", sent)
	}
}

func TestContactEventAndSendContact(t *testing.T) {
	var sent []map[string]any
	restore := SetTestHost(func(name string, req map[string]any) (any, *Error) {
		if name == "send_contact" {
			sent = append(sent, req)
			return map[string]any{"message_id": "m3"}, nil
		}
		return nil, &Error{Code: "invalid_request", Message: "unknown " + name}
	})
	defer restore()

	OnEvent(func(ev *Event) error {
		if ev.Type != "message.contact" || ev.Contact == nil || !ev.Contact.Self || ev.Contact.Phone != "+905551234567" {
			t.Errorf("event = %+v", ev)
			return nil
		}
		_, err := ReplyContact(ev, ev.Contact.UserID)
		return err
	})
	rc := Dispatch([]byte(`{"v":1,"type":"message.contact","channel_id":"c1","message":{"id":"m0"},"contact":{"user_id":"u7","username":"ali","domain":"chat.example","self":true,"phone":"+905551234567"}}`))
	if rc != 0 {
		t.Fatalf("handler returned %d", rc)
	}
	if len(sent) != 1 || sent[0]["user_id"] != "u7" || sent[0]["reply_to"] != "m0" || sent[0]["channel_id"] != "c1" {
		t.Fatalf("sent = %+v", sent)
	}
}
