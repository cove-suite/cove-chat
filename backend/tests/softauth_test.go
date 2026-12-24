package tests

import (
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"testing"

	"github.com/fxamacker/cbor/v2"
)

// softAuth is a software authenticator holding one passkey: an ES256 key that builds authenticatorData,
// clientDataJSON and a "none" attestation object the way a browser and a security key do.
type softAuth struct {
	key     *ecdsa.PrivateKey
	id      []byte
	handle  []byte
	counter uint32

	origin, rpID string
	// noUV leaves the "user verified" flag out; synced marks a passkey that is backed up, as phones make them.
	noUV, synced bool
}

const (
	testOrigin = "https://chat.test"
	testRPID   = "chat.test"
)

var b64 = base64.RawURLEncoding.EncodeToString

func newSoftAuth(t *testing.T) *softAuth {
	t.Helper()
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	id := make([]byte, 32)
	if _, err := rand.Read(id); err != nil {
		t.Fatal(err)
	}
	return &softAuth{key: key, id: id, origin: testOrigin, rpID: testRPID}
}

func (a *softAuth) authData(flags byte, attested []byte) []byte {
	rp := sha256.Sum256([]byte(a.rpID))
	flags |= 0x01 // user present
	if !a.noUV {
		flags |= 0x04
	}
	if a.synced {
		flags |= 0x08 | 0x10 // backup eligible, backed up
	}
	out := append(rp[:], flags)
	out = binary.BigEndian.AppendUint32(out, a.counter)
	return append(out, attested...)
}

func (a *softAuth) clientData(t *testing.T, typ, challenge string) []byte {
	t.Helper()
	out, err := json.Marshal(map[string]any{"type": typ, "challenge": challenge, "origin": a.origin, "crossOrigin": false})
	if err != nil {
		t.Fatal(err)
	}
	return out
}

func (a *softAuth) envelope(response map[string]any) map[string]any {
	return map[string]any{
		"id": b64(a.id), "rawId": b64(a.id), "type": "public-key",
		"response": response, "clientExtensionResults": map[string]any{"credProps": map[string]any{"rk": true}},
	}
}

// attest is navigator.credentials.create for the user handle and challenge of the options.
func (a *softAuth) attest(t *testing.T, challenge, handle string) map[string]any {
	t.Helper()
	user, err := base64.RawURLEncoding.DecodeString(handle)
	if err != nil {
		t.Fatal(err)
	}
	a.handle = user
	point, err := a.key.PublicKey.Bytes() // 0x04 || x || y
	if err != nil {
		t.Fatal(err)
	}
	cose, err := cbor.Marshal(map[int]any{1: 2, 3: -7, -1: 1, -2: point[1:33], -3: point[33:]})
	if err != nil {
		t.Fatal(err)
	}
	attested := make([]byte, 16) // AAGUID
	attested = binary.BigEndian.AppendUint16(attested, uint16(len(a.id)))
	attested = append(append(attested, a.id...), cose...)
	object, err := cbor.Marshal(map[string]any{"fmt": "none", "attStmt": map[string]any{}, "authData": a.authData(0x40, attested)})
	if err != nil {
		t.Fatal(err)
	}
	return a.envelope(map[string]any{
		"clientDataJSON":    b64(a.clientData(t, "webauthn.create", challenge)),
		"attestationObject": b64(object),
		"transports":        []string{"internal"},
	})
}

// assert is navigator.credentials.get for the challenge of the options.
func (a *softAuth) assert(t *testing.T, challenge string) map[string]any {
	t.Helper()
	a.counter++
	data, client := a.authData(0, nil), a.clientData(t, "webauthn.get", challenge)
	clientHash := sha256.Sum256(client)
	digest := sha256.Sum256(append(append([]byte(nil), data...), clientHash[:]...))
	sig, err := ecdsa.SignASN1(rand.Reader, a.key, digest[:])
	if err != nil {
		t.Fatal(err)
	}
	return a.envelope(map[string]any{
		"clientDataJSON": b64(client), "authenticatorData": b64(data), "signature": b64(sig), "userHandle": b64(a.handle),
	})
}
