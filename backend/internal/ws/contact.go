package ws

import (
	"cove/backend/internal/apistd"
	"cove/backend/internal/crypto"
)

// contactErrUnsupportedFD is the refusal for a contact message in a channel shared with another server.
const contactErrUnsupportedFD = "federation_unsupported_type"

// validateContactMessage checks a `contact` message: the body is opened with the channel key (server-trusted model,
// like stickers and locations) and must be a valid card (see store.ParseContactBody): the account exists and the
// names match it, and a phone number or email appears only on the sender's own card and equals what the sender saved.
// It returns whether the card is the sender's own, so the caller can mark the stored message.
func (h *Hub) validateContactMessage(senderID, transportID, compression string, nonce, ciphertext []byte) (self bool, rej *messageRejection) {
	bad := func(msg string) (bool, *messageRejection) {
		return false, &messageRejection{Code: apistd.CodeContactInvalid, Err: msg}
	}
	if compression != "none" {
		return bad("contact messages cannot be compressed")
	}
	transport, err := h.store.GetChannel(transportID)
	if err != nil {
		return bad("channel not found")
	}
	key, err := h.store.DecryptChannelKey(transport, h.kek)
	if err != nil {
		return bad("could not read contact")
	}
	plain, err := crypto.OpenGCM(key, nonce, ciphertext)
	if err != nil {
		return bad("contact could not be decrypted")
	}
	_, self, err = h.store.ParseContactBody(senderID, plain)
	if err != nil {
		return bad("a contact needs an existing account whose name and server match, and a phone number or email only on your own card, as you saved them")
	}
	return self, nil
}
