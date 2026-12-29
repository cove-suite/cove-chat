package store

import (
	"errors"
	"time"

	"cove/backend/internal/db"
	"cove/backend/internal/models"
)

var (
	// ErrConnectExists means a bot for this redirect address was made meanwhile.
	ErrConnectExists = errors.New("store: the app already has a bot")
	// ErrBotDisabled means an admin switched the bot off.
	ErrBotDisabled = errors.New("store: bot disabled")
)

// PutConnectCode stores an app connection code under its hash.
func (s *Store) PutConnectCode(hash string, c db.ConnectCode) error {
	return s.db.PutConnectCode(hash, c)
}

// TakeConnectCode removes an app connection code and returns what it stood for, at most once.
func (s *Store) TakeConnectCode(hash string) (*db.ConnectCode, error) {
	return s.db.TakeConnectCode(hash)
}

// BotNameTaken reports whether a new bot may not have this username.
func (s *Store) BotNameTaken(username string) (bool, error) {
	if IsReservedUsername(username) {
		return true, nil
	}
	return s.UsernameTaken(username, "")
}

// FindConnectBot returns the bot an app connection made for exactly this redirect address, or ErrBotNotFound.
func (s *Store) FindConnectBot(redirectURI string) (*models.Bot, error) {
	var id string
	if err := s.db.GetKey(db.BotConnectKey(hashSecret(redirectURI)), &id); err != nil {
		if errors.Is(err, db.ErrNotFound) {
			return nil, ErrBotNotFound
		}
		return nil, err
	}
	var b models.Bot
	if err := s.db.GetKey(db.BotKey(id), &b); err != nil {
		if errors.Is(err, db.ErrNotFound) { // the bot was deleted since
			return nil, ErrBotNotFound
		}
		return nil, err
	}
	if b.ConnectRedirect != redirectURI {
		return nil, ErrBotNotFound
	}
	return &b, nil
}

// CreateConnectBot is CreateBot for an app connection: fill completes the record, and a redirect address gets at most
// one bot however many callers ask at once (ErrConnectExists).
func (s *Store) CreateConnectBot(ownerID, username, description, domain, redirectURI string, maxPerOwner int, fill func(*models.Bot)) (*models.User, *models.Bot, string, error) {
	key := db.BotConnectKey(hashSecret(redirectURI))
	return s.createBot("", ownerID, "", username, description, domain, maxPerOwner, func(tx *db.Tx, b *models.Bot) error {
		var id string
		switch err := tx.Get(key, &id); {
		case err == nil:
			var old models.Bot
			switch err := tx.Get(db.BotKey(id), &old); {
			case err == nil:
				return ErrConnectExists
			case !errors.Is(err, db.ErrNotFound):
				return err
			}
		case !errors.Is(err, db.ErrNotFound):
			return err
		}
		fill(b)
		b.ConnectRedirect = redirectURI
		return tx.Set(key, b.ID)
	})
}

// ReconnectBot gives the bot a new token and applies change, in one transaction, so it cannot undo an admin who
// disables the bot at the same moment. A disabled bot is left as it is (ErrBotDisabled).
func (s *Store) ReconnectBot(id string, change func(*models.Bot)) (*models.Bot, string, error) {
	secret, err := newSecret()
	if err != nil {
		return nil, "", err
	}
	var b models.Bot
	err = s.db.Tx(func(tx *db.Tx) error {
		b = models.Bot{}
		if err := tx.Get(db.BotKey(id), &b); err != nil {
			return err
		}
		if b.Disabled {
			return ErrBotDisabled
		}
		b.TokenHash = hashSecret(secret)
		b.TokenCreatedAt = time.Now().UTC()
		change(&b)
		return tx.Set(db.BotKey(id), &b)
	})
	if err != nil {
		return nil, "", err
	}
	return &b, id + "." + secret, nil
}
