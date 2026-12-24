# Single sign-on (OpenID Connect)

People can sign in to Cove with an account they already have at an OpenID Connect provider such as Keycloak, Google,
Microsoft Entra ID or Authentik. A server can have up to 5 providers.

## Before you start

- `server.frontend_origin` must hold an `https://` address with a host name (with `dev = true`, `http://localhost`
  works too). Cove builds the **redirect address** from it and from nothing else:

  ```
  https://chat.example.com/api/sso/done
  ```

  The admin panel shows it. Register exactly this address with every provider.
- The provider must be reachable from the Cove server over `https`. A provider inside your private network is refused
  unless the owner switches on `security.sso_allow_private`. Loopback and link-local addresses are never allowed.
- Admins and the owner manage providers; moderators cannot. Every change asks for your own password and is written to
  the audit log. The client secret is stored encrypted and is never shown again.

## Adding a provider

In the admin panel, under Sign-in, add a provider with a name (shown on the button), the issuer address, the client ID
and the client secret. Then use **Test**: it runs one real sign-in in a new tab and says what worked. A test makes no
account and signs nobody in.

- **Create accounts** (off by default): people without a Cove account get one on their first sign-in, even while
  registration is closed. With it off, people connect the provider to an account they already have.
- With it on, **everyone the provider lets through can make an account**. Limit who may use the application at the
  provider.
- The issuer cannot be changed while people are connected, because another issuer could claim to be any of them.

## Keycloak

1. In your realm, open **Clients**, then **Create client**. Type: OpenID Connect. Client ID: `cove`.
2. Turn **Client authentication** on and keep **Standard flow** as the only flow.
3. Set **Valid redirect URIs** to the redirect address above.
4. Copy the secret from the **Credentials** tab.
5. In Cove: issuer `https://keycloak.example.com/realms/<realm>`, client ID `cove`, and the secret.

## Google

1. In the Google Cloud console, open **APIs & Services**, set up the **OAuth consent screen**, then **Credentials**,
   **Create credentials**, **OAuth client ID**, type **Web application**.
2. Add the redirect address under **Authorized redirect URIs**.
3. In Cove: issuer `https://accounts.google.com`, and the client ID and secret Google shows.

With an **External** consent screen any Google account can sign in. Leave "Create accounts" off, or use an
**Internal** consent screen (Google Workspace) so that only your organisation gets through. Cove takes the username
from the part of the email address before "@".

## Microsoft Entra ID

1. In the Entra admin center, open **App registrations**, **New registration**. Choose accounts in this organizational
   directory only, platform **Web**, and the redirect address.
2. Under **Certificates & secrets**, add a client secret and copy its **Value** (not its ID). Secrets expire: note the
   date and put the new one in Cove before then.
3. In Cove: issuer `https://login.microsoftonline.com/<tenant-id>/v2.0`, client ID = **Application (client) ID**, and
   the secret.

The `common` and `organizations` addresses do not work; use your tenant ID. Entra gives each application its own
identifier for a person, so after moving to a new app registration people have to connect again.

## Authentik

1. Under **Applications**, create an application with an **OAuth2/OpenID Provider**. Client type: **Confidential**.
2. Add the redirect address under **Redirect URIs**.
3. Choose a **Signing Key**. Without one Authentik signs with the client secret, which Cove does not accept.
4. In Cove: issuer `https://authentik.example.com/application/o/<application-slug>/` (with the final slash), and the
   client ID and secret.

## For people

- **Sign in:** choose "Continue with <name>" on the sign-in page. The desktop and Android apps do this in your browser.
- **Connect an account you already have:** in the web app, Settings, Sign-in, "Connect <name>". Cove never joins
  accounts because an email address or a name matches.
- **Disconnect** in the same place. Cove refuses when it is the only way you can sign in.
- **No password?** An account made through a provider has none. Where Cove asks for your password to confirm a change,
  use a passkey or sign in with the provider again; that counts for 5 minutes. You can set a password on the Sign-in
  page the same way.
  Cove asks the provider to check the person again when they signed in there more than 5 minutes ago (`max_age`). Most
  providers do, and Cove checks their answer. Google does not say when somebody signed in, so there a browser that is
  still signed in to Google is enough to confirm.
- Cove does not ask for its own two-step code after a provider sign-in: that is the provider's job.

## Switching password sign-in off

`security.password_sign_in = false` (or the switch in the admin panel) leaves only providers and passkeys.

- The panel allows it only when a provider that passed a test is on, and you have connected it or have a passkey.
- The **owner can always use a password**, and an account without a password cannot become the owner.
- Signed-in people stay signed in, and a password still confirms changes.
- If no tested provider is left on (switched off, removed, or its secret changed), passwords work again by themselves.
- If a provider breaks and nobody gets in, run this on the server, with the same `config.toml` and data:

  ```sh
  cove-server allow-passwords
  # Docker
  docker compose run --rm backend ./cove-server allow-passwords
  ```

  With the built-in database stop the server first. With PostgreSQL restart the server afterwards.

Switching a provider off or removing it stops sign-ins through it at once, those under way included. Sessions that
already exist stay. Accounts that had no password and no passkey then have no way in; an admin of the provider or
Cove has to restore it.
