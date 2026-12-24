package models

import "time"

// EmailRecord is one person's address for email alerts and the state of sending to it. It is kept apart from the user
// record so that no answer about an account can carry it. The address is sealed with the master key.
type EmailRecord struct {
	UserID  string `json:"user_id"`
	Address []byte `json:"address"`
	// Confirmed is true once the person typed the code sent to the address.
	Confirmed   bool `json:"confirmed,omitempty"`
	Enabled     bool `json:"enabled,omitempty"`
	WaitMinutes int  `json:"wait_minutes"`
	OnlyDirect  bool `json:"only_direct"`
	// Problem is "refused" after the mail server refused the address for good.
	Problem  string `json:"problem,omitempty"`
	Language string `json:"language,omitempty"`
	// Nonce is part of the signature of the stop link and changes with the address.
	Nonce string `json:"nonce"`

	CodeMAC     []byte    `json:"code_mac,omitempty"`
	CodeExpires time.Time `json:"code_expires,omitzero"`
	CodeTries   int       `json:"code_tries,omitempty"`

	// LastSent is when the last alert went out; RetryAt, Attempts and FailedSince belong to a send that failed.
	LastSent    time.Time `json:"last_sent,omitzero"`
	RetryAt     time.Time `json:"retry_at,omitzero"`
	Attempts    int       `json:"attempts,omitempty"`
	FailedSince time.Time `json:"failed_since,omitzero"`
}

// EmailServerState is what the database keeps of the mail server settings: the sealed password, which account of
// which server it is for, and the last settings a test mail went out with.
type EmailServerState struct {
	Password    []byte    `json:"password,omitempty"`
	PasswordFor string    `json:"password_for,omitempty"`
	Tested      string    `json:"tested,omitempty"`
	TestedAt    time.Time `json:"tested_at,omitzero"`
}
