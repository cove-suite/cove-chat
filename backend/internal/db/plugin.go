package db

// Plugins (docs/plugins.md): plg:{id} models.Plugin.
const prefixPlugin = "plg:"

// PluginKey is the key of a plugin record.
func PluginKey(id string) string { return prefixPlugin + id }

// PluginPrefix is the prefix shared by all plugin records.
func PluginPrefix() string { return prefixPlugin }
