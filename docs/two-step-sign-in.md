# Two-step sign-in

With two-step sign-in, Cove asks for a 6 digit code from an authenticator app after your password. Someone who only
knows your password cannot sign in.

## For people

- **Turn it on** in Settings, under Sign-in: confirm your password, scan the QR code (or type the key) into an
  authenticator app, then enter the code it shows. A started setup waits 15 minutes.
- **Keep the recovery codes.** You get 10, shown once. Each one signs you in once if you do not have your phone.
  You can make a new set at any time; the old ones then stop working.
- **Turn it off** in the same place with your password.
- Devices that are already signed in stay signed in.
- The Cove account tells you when two-step sign-in is turned on, turned off or reset, and when a recovery code is used.

## For server admins

- **Someone lost their authenticator and recovery codes:** open their profile and choose "Reset sign-in protection" for
  that account and confirm with your own password. Admins can reset members and moderators; only the owner can reset
  another admin. Every reset is written to the audit log.
- **The owner lost both:** run this on the server, with the same `config.toml` and data as the server:

  ```sh
  cove-server remove-two-step <username>
  # Docker
  docker compose run --rm backend ./cove-server remove-two-step <username>
  ```

  With the built-in database (BadgerDB), stop the server first, because only one process can open it. With
  PostgreSQL the server can keep running. The account then signs in with its password alone; the password is not
  changed.
- The authenticator key is stored encrypted with a key that comes from `security.master_password`, and recovery codes
  are stored as keyed hashes. Server backups include them.
- Codes depend on the clock. Keep the server's time synchronised.

## For client developers

See "Two-step sign-in" in [api-standard.md](api-standard.md). Show the feature only when the server has the
`two_factor` capability.
