package rtc

import (
	"encoding/json"
	"strings"
	"testing"
	"time"

	"cove/backend/internal/models"

	"github.com/pion/webrtc/v4"
)

// holdStart keeps a connection's work queue busy, so it cannot start connecting until the returned func is called: what
// an overloaded machine does by chance.
func holdStart(t *testing.T, pc *webrtc.PeerConnection, onNeeded func()) (release func()) {
	t.Helper()
	entered, free := make(chan struct{}, 8), make(chan struct{})
	pc.OnNegotiationNeeded(func() {
		onNeeded()
		entered <- struct{}{}
		<-free
	})
	addAudio(t, pc, "held")
	select {
	case <-entered:
	case <-time.After(10 * time.Second):
		t.Fatal("the connection never asked to negotiate")
	}
	return func() { close(free) }
}

func addAudio(t *testing.T, pc *webrtc.PeerConnection, id string) {
	t.Helper()
	track, err := webrtc.NewTrackLocalStaticRTP(webrtc.RTPCodecCapability{MimeType: webrtc.MimeTypeOpus}, id, id)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := pc.AddTrack(track); err != nil {
		t.Fatal(err)
	}
}

func startTestParticipant(t *testing.T) (*Participant, chan *models.WSMessage, *webrtc.PeerConnection) {
	t.Helper()
	sender := newFakeSender()
	inbox := sender.register("ann")
	mgr, err := NewManager(Config{LoopbackOnly: true, MaxParticipantsPerCall: 2}, &fakeMembership{}, sender)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(mgr.Stop)
	p, err := newParticipant(mgr, newRoom(mgr, "c"), "ann", "ann")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(p.close)
	client, err := newLoopbackPeerConnection()
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = client.Close() })
	return p, inbox, client
}

func iceUfrag(t *testing.T, sdp string) string {
	t.Helper()
	_, rest, ok := strings.Cut(sdp, "a=ice-ufrag:")
	if !ok {
		t.Fatal("no ICE credentials in the description")
	}
	return strings.Fields(rest)[0]
}

// Turning the camera on right after the microphone sends a second offer at once. It must not change the server's
// credentials, even when the connection has not begun connecting yet.
func TestSecondPublishOfferIsNotAnICERestart(t *testing.T) {
	t.Parallel()
	p, _, client := startTestParticipant(t)
	release := holdStart(t, p.publishPC, func() {})
	time.AfterFunc(300*time.Millisecond, release)

	var ufrags []string
	for _, id := range []string{"mic", "cam"} {
		addAudio(t, client, id)
		offer, err := client.CreateOffer(nil)
		if err != nil {
			t.Fatal(err)
		}
		if err := client.SetLocalDescription(offer); err != nil {
			t.Fatal(err)
		}
		answer, err := p.onPublishOffer(offer)
		if err != nil {
			t.Fatal(err)
		}
		if err := client.SetRemoteDescription(answer); err != nil {
			t.Fatal(err)
		}
		ufrags = append(ufrags, iceUfrag(t, answer.SDP))
	}
	if ufrags[0] != ufrags[1] {
		t.Fatal("the second offer restarted the connection")
	}
}

// The next subscribe offer waits until the connection has begun connecting with the first answer's credentials.
func TestNextSubscribeOfferWaitsForTheConnectionToStart(t *testing.T) {
	t.Parallel()
	p, inbox, client := startTestParticipant(t)
	release := holdStart(t, p.subscribePC, p.requestSubscribeRenegotiation)
	nextOffer := func(wait time.Duration) *webrtc.SessionDescription {
		for deadline := time.After(wait); ; {
			select {
			case msg := <-inbox:
				if msg.Type != MsgSubscribeOffer {
					continue
				}
				var body SDPPayload
				if err := json.Unmarshal(msg.Payload, &body); err != nil {
					t.Fatal(err)
				}
				return &body.SDP
			case <-deadline:
				return nil
			}
		}
	}
	offer := nextOffer(10 * time.Second)
	if offer == nil {
		t.Fatal("no first offer")
	}
	p.requestSubscribeRenegotiation() // someone else began to speak meanwhile
	if err := client.SetRemoteDescription(*offer); err != nil {
		t.Fatal(err)
	}
	answer, err := client.CreateAnswer(nil)
	if err != nil {
		t.Fatal(err)
	}
	if err := client.SetLocalDescription(answer); err != nil {
		t.Fatal(err)
	}
	done := make(chan error, 1)
	go func() { done <- p.onSubscribeAnswer(answer) }()
	if nextOffer(300*time.Millisecond) != nil {
		t.Fatal("the next offer went out before the connection started")
	}
	release()
	if nextOffer(10*time.Second) == nil {
		t.Fatal("the next offer never came")
	}
	if err := <-done; err != nil {
		t.Fatal(err)
	}
}
