package api

import (
	"errors"
	"net/http"

	"cove/backend/internal/apistd"
	"cove/backend/internal/auth"
	"cove/backend/internal/store"
)

// ContactDetailsResponse is the caller's private phone number and email. Both are optional and empty when not saved.
type ContactDetailsResponse struct {
	Phone string `json:"phone" example:"+905551234567"`
	Email string `json:"email" example:"ali@example.com"`
}

// ContactDetailsRequest replaces the caller's private contact details. An empty field removes it.
type ContactDetailsRequest struct {
	Phone string `json:"phone" example:"+90 555 123 45 67"`
	Email string `json:"email" example:"ali@example.com"`
}

// GetContactDetails godoc
//
//	@Summary     Get my private contact details
//	@Description The phone number and email the caller saved for their own contact card. They are private: only their
//	@Description owner can read them. They never appear in a profile, a user listing, a search, an admin list, a bot or
//	@Description another server; they travel only on a `contact` message the owner sends of their own card.
//	@Description **Access:** Authenticated (self only).
//	@Tags        users
//	@Produce     json
//	@Security    BearerAuth
//	@Success     200 {object} ContactDetailsResponse
//	@Failure     401 {object} ErrorResponse
//	@Failure     429 {object} ErrorResponse
//	@Failure     500 {object} ErrorResponse
//	@Router      /api/me/contact-details [get]
func (h *Handler) GetContactDetails(w http.ResponseWriter, r *http.Request) {
	session := auth.SessionFromContext(r.Context())
	d, err := h.Store.GetContactDetails(session.UserID)
	if err != nil {
		writeInternal(w, "contact details "+session.UserID, err, "apiErrors.user_load_failed")
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, ContactDetailsResponse{Phone: d.Phone, Email: d.Email})
}

// PutContactDetails godoc
//
//	@Summary     Save my private contact details
//	@Description Replaces the caller's phone number (5 to 20 characters of digits, spaces, `+`, `-`, `(` and `)`; stored
//	@Description as digits with an optional leading `+`) and email (at most 254 characters). An empty field removes it.
//	@Description Invalid values are 400 `contact_details_invalid`.
//	@Description **Access:** Authenticated (self only). Bots cannot have contact details.
//	@Tags        users
//	@Accept      json
//	@Produce     json
//	@Security    BearerAuth
//	@Param       body body ContactDetailsRequest true "Phone and email"
//	@Success     200 {object} ContactDetailsResponse
//	@Failure     400 {object} ErrorResponse
//	@Failure     401 {object} ErrorResponse
//	@Failure     413 {object} ErrorResponse
//	@Failure     429 {object} ErrorResponse
//	@Failure     500 {object} ErrorResponse
//	@Router      /api/me/contact-details [put]
func (h *Handler) PutContactDetails(w http.ResponseWriter, r *http.Request) {
	session := auth.SessionFromContext(r.Context())
	var req ContactDetailsRequest
	if !decodeJSONLimit(w, r, &req, 1<<12, "apiErrors.invalid_json") {
		return
	}
	d, err := h.Store.SetContactDetails(session.UserID, req.Phone, req.Email)
	switch {
	case errors.Is(err, store.ErrContactDetailsInvalid):
		writeErrorCode(w, http.StatusBadRequest, apistd.CodeContactDetailsInvalid, "apiErrors.contact_details_invalid")
		return
	case err != nil:
		writeInternal(w, "save contact details "+session.UserID, err, "apiErrors.user_load_failed")
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, ContactDetailsResponse{Phone: d.Phone, Email: d.Email})
}
