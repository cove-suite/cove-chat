# Plugins (.coveplugin)

A plugin is one file that brings any of these to a server: a bot, themes, sticker packs and custom emoji. An admin
reviews it once, installs it, and can switch it off, update it or remove it as one thing. A server that supports
plugins lists `plugins` in its capabilities.

`.covebot` and `.covetheme` files keep working on their own, as before.

## The file

A zip with this layout:

```
plugin.json
bot/<name>.covebot              at most one
themes/<name>.covetheme         at most 10
packs/<id>/pack.json            at most 10 packs, with their images next to pack.json
emoji/<name>.png|webp           at most 200
checksums.sha256                sha256sum lines for every other file
checksums.sha256.sig            optional ed25519 signature of checksums.sha256
README.md, LICENSE, LICENSE.md, CHANGELOG.md   optional, not installed
```

Any other file is refused.

### plugin.json

```json
{
  "schema": 1,
  "id": "dev.example.hello",
  "name": "Hello",
  "version": "1.0.0",
  "description": "A greeting bot, a theme, two stickers and an emoji.",
  "author": "Cove",
  "license": "CC0-1.0",
  "homepage": "https://example.dev/hello",
  "cove": "0.12.0",
  "parts": [
    { "type": "bot", "path": "bot/hello.covebot" },
    { "type": "theme", "id": "hello-dusk", "path": "themes/hello-dusk.covetheme" },
    { "type": "stickers", "path": "packs/hello" },
    { "type": "emoji", "path": "emoji" }
  ]
}
```

`license`, `homepage` and `cove` (the oldest server version) are optional. Unknown fields are errors.

- `bot`: `path` is the `.covebot`. `id`, when given, is the bot package's own id.
- `theme`: `id`, when given, is the id inside `theme.json`.
- `stickers`: `path` is `packs/<id>`.
- `emoji`: `path` is `emoji` (every file in the folder) or one `emoji/<name>.png|webp`. The file name is the
  shortcode: 2 to 32 of `a-z`, `0-9` and `_`.

### pack.json

```json
{
  "name": "Hello",
  "description": "",
  "license": "CC0-1.0",
  "attribution": "",
  "items": [{ "file": "sun.png", "emoji": "..." }]
}
```

Images are PNG, JPEG, GIF or WebP stickers and PNG or WebP emoji. They are re-encoded like any uploaded image.

## Limits and checks

- 48 MB packed, 96 MB unpacked, 1000 files, 4 MB an image (then the sticker and emoji limits apply).
- No links, absolute paths, `..`, backslashes or names that differ only in case.
- No archives inside, other than the `.covebot` and `.covetheme` parts, which pass their own checks.
- Every file must match `checksums.sha256`.
- The signature is checked against `bots.uploads.public_key`. `bots.uploads.require_signature` applies to the
  plugin's signature; the bot inside does not need its own. The verified badge comes only from an official
  signature.

## Who may do what

| | Moderator | Admin and owner |
|---|---|---|
| See what is installed | yes | yes |
| Switch off | yes | yes |
| Inspect, install, update, switch on, remove | no | yes |

A plugin whose bot has code needs the password on install, update and switching on. A plugin with a bot also needs
bots and bot uploads to be enabled.

Installing is all or nothing. A name that is taken (plugin id, theme id, emoji name, bot package) stops it. If the
server stops in the middle, the next start cleans up, or goes back to the old version during an update.

While a plugin is installed, its bot, packs and emoji can only be changed through it. Admins may still choose whether
its sticker packs are default and where they sit.

Updating needs a higher version of the same plugin. The bot keeps its data and settings, and stickers that stay
(same folder and file name) keep their ids.

Removing takes away everything the plugin added. Stickers already sent stay viewable.

Server backups hold the plugin records, but not stored files (the same as for every upload).

## API

All `/api/admin/plugins` routes are for server staff; see the table above.

| Route | Body | Answer |
|---|---|---|
| `GET /api/admin/plugins` | | `{can_install, items}` |
| `POST /api/admin/plugins/inspect` | multipart `file` | contents, permissions, settings, conflicts |
| `POST /api/admin/plugins` | multipart `file`, `approval` | 201, the list item |
| `POST /api/admin/plugins/{id}/update` | multipart `file`, `approval` | the list item |
| `PATCH /api/admin/plugins/{id}` | `{enabled, password}` | the list item |
| `DELETE /api/admin/plugins/{id}` | | `{status}` |
| `GET /api/themes` | | `{items}`, for everybody signed in |
| `GET /api/themes/{id}/{sha256}` | | the `.covetheme` file |

`approval` is JSON: `{sha256, permissions, settings, password, channels, username, listed}`. `sha256` and
`permissions` are what `inspect` answered.

## Building one

A plugin folder has the same layout. A bot or theme may be a folder instead of a file (`bot/hello/` for
`bot/hello.covebot`). Checksums are added for you.

```
go run ./cmd/covebot build ../docs/examples/hello-plugin -o hello.coveplugin [-key private.key]
go run ./cmd/covebot check hello.coveplugin [-public <base64 key>]
```

Run these from `backend`. See [the sample](examples/hello-plugin/).
