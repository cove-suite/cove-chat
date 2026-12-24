# Two-step sign-in and passkeys

With two-step sign-in, Cove asks for a 6 digit code from an authenticator app after your password. Someone who only
knows your password cannot sign in.

A **passkey** signs you in without a password or a code: your phone, computer or security key confirms that it is you
with its screen lock, fingerprint or PIN.

## For people

- **Turn it on** in Settings, under Sign-in: confirm your password, scan the QR code (or type the key) into an
  authenticator app, then enter the code it shows. A started setup waits 15 minutes.
- **Keep the recovery codes.** You get 10, shown once. Each one signs you in once if you do not have your phone.
  You can make a new set at any time; the old ones then stop working.
- **Turn it off** in the same place with your password.
- Devices that are already signed in stay signed in.
- The Cove account tells you when two-step sign-in is turned on, turned off or reset, and when a recovery code is used.
- **Add a passkey** in Settings, under Sign-in: confirm your password, then follow your device. You can have up to 10,
  and remove any of them with your password. You are told when one is added or removed.
- **Sign in with a passkey** from the sign-in page. It can also take the place of the code after your password.
- **In the desktop and Android apps** passkeys work through your browser: the app opens your server's web page, you
  sign in there, and the browser hands you back to the app.
- **"Protect your account"** appears when your server requires it. Set up two-step sign-in or a passkey before the date
  shown; after it you can only do that, or sign out, until you have.

## Sign-in rules

Server admins set these in the admin panel under Sign-in, or in `config.toml` under `[security]`. Changes apply at once
and never sign anyone out.

| Setting | Values | Meaning |
|---|---|---|
| `passkeys` | `true` (default), `false` | Passkeys can be added and used |
| `require_protection` | `nobody` (default), `team`, `everyone` | Who must have two-step sign-in or a passkey. `team` is the owner, admins and moderators |
| `protection_days` | 0, 3, 7 (default), 14, 30 | How long they have, counted per person from the first time the server asks them |

- The server asks a person when they sign in, or when their app reads their sign-in settings. Changing the number of
  days moves everyone's date.
- While a rule covers someone who has a passkey but no two-step sign-in, their password alone is not enough: the
  passkey is the second step.
- Bots, the Cove account and people from other servers are never covered. Bot tokens keep working.
- Passkeys need `server.frontend_origin` to hold an `https://` address with a host name (or `http://localhost` with
  `dev = true`). The server reads it from the config only. With several web addresses, passkeys work on those with the
  host name of the first one that qualifies.
- **Switching passkeys off, or having no suitable address, locks nobody out.** Passkeys are kept but not used:
  passwords work as before, and people a rule covers are asked to set up two-step sign-in instead.
- Passkeys belong to the host name. If the server moves to another domain, people sign in with their password and add
  new ones.

## For server admins

- **Someone lost their authenticator and recovery codes, or a passkey:** open their profile and choose "Reset sign-in
  protection" for that account and confirm with your own password. It removes two-step sign-in and every passkey. Admins can reset members and moderators; only the owner can reset
  another admin. Every reset is written to the audit log.
- **The owner lost everything:** run this on the server, with the same `config.toml` and data as the server:

  ```sh
  cove-server remove-two-step <username>
  # Docker
  docker compose run --rm backend ./cove-server remove-two-step <username>
  ```

  With the built-in database (BadgerDB), stop the server first, because only one process can open it. With
  PostgreSQL the server can keep running. The command removes two-step sign-in and passkeys; the account then signs
  in with its password alone. The password is not changed.
- The authenticator key is stored encrypted with a key that comes from `security.master_password`, and recovery codes
  are stored as keyed hashes. Server backups include them.
- Codes depend on the clock. Keep the server's time synchronised.

## For client developers

See "Two-step sign-in", "Passkeys", "Sign-in rules" and "App sign-in" in [api-standard.md](api-standard.md).

- Show two-step sign-in only with the `two_factor` capability, and passkeys only with `passkeys`.
- The 403 `auth.errors.second_step_required` answer lists `methods`. Treat a missing list as `["code"]`.
- Handle 403 `security.errors.protection_required` on any request and on the WebSocket upgrade: show the setup, which
  uses only REST routes that stay open, and reconnect once it is done.
- A passkey sign-in needs the browser's WebAuthn API on the server's own web address. Native apps use app sign-in
  instead of calling the passkey routes.
