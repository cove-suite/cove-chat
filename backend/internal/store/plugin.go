package store

import (
	"encoding/json"
	"errors"
	"sort"
	"time"

	"cove/backend/internal/db"
	"cove/backend/internal/models"
)

// ErrPluginNotFound means there is no plugin with that id.
var ErrPluginNotFound = errors.New("store: plugin not found")

// GetPlugin loads a plugin record.
func (s *Store) GetPlugin(id string) (*models.Plugin, error) {
	var p models.Plugin
	if err := s.db.GetKey(db.PluginKey(id), &p); err != nil {
		if errors.Is(err, db.ErrNotFound) {
			return nil, ErrPluginNotFound
		}
		return nil, err
	}
	return &p, nil
}

// SavePlugin writes a plugin record.
func (s *Store) SavePlugin(p *models.Plugin) error {
	p.UpdatedAt = time.Now().UTC()
	return s.db.SetKey(db.PluginKey(p.ID), p)
}

// DeletePlugin removes a plugin record.
func (s *Store) DeletePlugin(id string) error { return s.db.DeleteKey(db.PluginKey(id)) }

// ListPlugins returns every plugin record, oldest first.
func (s *Store) ListPlugins() ([]*models.Plugin, error) {
	rows, err := s.db.ScanJSON(db.PluginPrefix(), func() any { return &models.Plugin{} })
	if err != nil {
		return nil, err
	}
	out := make([]*models.Plugin, 0, len(rows))
	for _, r := range rows {
		out = append(out, r.(*models.Plugin))
	}
	sort.SliceStable(out, func(i, j int) bool { return out[i].InstalledAt.Before(out[j].InstalledAt) })
	return out, nil
}

// RegisterFileWithID records a stored image under an id chosen beforehand (also its blob id), channel-less like
// other pack images.
func (s *Store) RegisterFileWithID(id, ownerID, mime, storagePath string, size int64) error {
	return s.db.SetFile(&models.File{ID: id, OwnerID: ownerID, MIMEType: mime, StoragePath: storagePath, SizeBytes: size, UploadedAt: time.Now().UTC()})
}

// PutPackItem writes an item exactly as given, with its emoji name, and bumps the pack's version. A name that
// another emoji holds is refused.
func (s *Store) PutPackItem(it *models.PackItem) error {
	return s.db.Tx(func(tx *db.Tx) error {
		var pack models.Pack
		if err := tx.Get(db.PackKey(it.PackID), &pack); err != nil {
			return mapPackErr(err)
		}
		if err := putItemTx(tx, it); err != nil {
			return err
		}
		pack.Version++
		pack.UpdatedAt = time.Now().UTC()
		return tx.Set(db.PackKey(pack.ID), &pack)
	})
}

func putItemTx(tx *db.Tx, it *models.PackItem) error {
	if it.Name != "" {
		var held models.EmojiName
		switch err := tx.Get(db.EmojiNameKey(it.Name), &held); {
		case err == nil && (held.PackID != it.PackID || held.ItemID != it.ID):
			return ErrEmojiNameTaken
		case err != nil && !errors.Is(err, db.ErrNotFound):
			return err
		}
		if err := tx.Set(db.EmojiNameKey(it.Name), &models.EmojiName{Name: it.Name, PackID: it.PackID, ItemID: it.ID}); err != nil {
			return err
		}
	}
	return tx.Set(db.PackItemKey(it.PackID, it.ID), it)
}

// ReplacePack makes a pack hold exactly these items, creating it when it is gone, all in one transaction.
func (s *Store) ReplacePack(p *models.Pack, items []*models.PackItem) error {
	return s.db.Tx(func(tx *db.Tx) error {
		var keys []string
		if err := tx.Scan(db.PackItemPrefix(p.ID), func(key string, raw []byte) error {
			var it models.PackItem
			if err := json.Unmarshal(raw, &it); err != nil {
				return err
			}
			keys = append(keys, key)
			return nil
		}); err != nil {
			return err
		}
		for _, k := range keys {
			if err := tx.Delete(k); err != nil {
				return err
			}
		}
		for _, it := range items {
			if err := putItemTx(tx, it); err != nil {
				return err
			}
		}
		return tx.Set(db.PackKey(p.ID), p)
	})
}

// TransferBots gives the bots (and their sub-bots) to another account.
func (s *Store) TransferBots(botIDs []string, newOwner string) error {
	for _, id := range botIDs {
		b, err := s.GetBot(id)
		if err != nil {
			return err
		}
		subs, err := s.ListSubBots(id)
		if err != nil {
			return err
		}
		for _, x := range append(subs, b) {
			old := x.OwnerID
			err := s.db.Tx(func(tx *db.Tx) error {
				var u models.User
				if err := tx.Get(db.UserRecordKey(x.ID), &u); err != nil {
					return err
				}
				x.OwnerID, u.OwnerID = newOwner, newOwner
				if err := tx.Set(db.UserRecordKey(x.ID), &u); err != nil {
					return err
				}
				if err := tx.Set(db.BotKey(x.ID), x); err != nil {
					return err
				}
				if x.ParentBotID != "" {
					return nil
				}
				if err := tx.Delete(db.BotOwnerKey(old, x.ID)); err != nil {
					return err
				}
				return tx.Set(db.BotOwnerKey(newOwner, x.ID), struct{}{})
			})
			if err != nil {
				return err
			}
		}
	}
	return nil
}
