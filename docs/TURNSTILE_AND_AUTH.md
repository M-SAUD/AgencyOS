# Turnstile and sign-in

## What is wired

The portal uses the existing Turnstile site key on sign-in and password-reset request forms. Each form sends its one-use token to the existing API; the Worker calls Cloudflare Siteverify before it checks credentials or queues a reset email. It checks `success`, the form's action (`login` or `request_reset`), and the returned hostname against the configured allowlist. It never trusts a browser-only check.

The app also exposes:

- `GET /api/auth/config`: public challenge-enabled state and the public site key, never the secret.
- `GET /api/auth/status`: only `{ "authenticated": true|false }`, for the Zellink marketing site. It allows credentialed CORS only from the configured exact marketing origin.

Turnstile verification is disabled in production configuration until a real secret is installed. If it is enabled without a secret or hostname allowlist, sign-in and reset requests fail closed with a temporary-unavailable response. This avoids quietly claiming protection when the check cannot run.

## Configure the existing widget

The portal hostname is `app.zellinkstudio.com`. For local testing, the widget also needs `localhost` and `127.0.0.1` in its Cloudflare hostname list. Do not add `zellinkstudio.com` unless a form on the marketing site itself will render this widget.

The site key is public and is in `wrangler.jsonc`. The secret belongs in ignored `.dev.vars` for local development and in the `zellink-studio` Worker Secrets for production. A placeholder value will fail Siteverify; use this widget's actual secret before testing sign-in locally. Confirm that the widget's registered domains include the hostnames above.

Local settings in `.dev.vars`:

```dotenv
TURNSTILE_ENABLED=true
TURNSTILE_SITE_KEY=your-public-site-key
TURNSTILE_SECRET=your-local-widget-secret
TURNSTILE_HOSTNAMES=127.0.0.1,localhost
```

For production, first store the real secret in the `zellink-studio` Worker as a secret named `TURNSTILE_SECRET`. Then set `TURNSTILE_ENABLED` to `true` in both `wrangler.jsonc` and `wrangler.core.jsonc` before deploying. Keep `TURNSTILE_HOSTNAMES` limited to `app.zellinkstudio.com`; never include local hostnames in the production list. Do not commit any secret. A single widget may list both local and production hosts, while each environment's backend allowlist still restricts the hostname accepted there.

## How Wrangler sends a secret

`wrangler secret put TURNSTILE_SECRET` reads the value in the terminal (or standard input), then sends it through the authenticated Cloudflare API connection to the selected Worker. Cloudflare stores it as an encrypted Worker secret and exposes it to the Worker at runtime as `env.TURNSTILE_SECRET`. The dashboard and `wrangler secret list` show the secret's name and type, not its value. Cloudflare documents that `wrangler secret put` immediately creates and deploys a Worker version, so check the selected Worker and config first. [Cloudflare Worker secrets](https://developers.cloudflare.com/workers/configuration/secrets/)

The Worker uses that value only on the server when it posts the one-use browser token to Cloudflare's Siteverify endpoint over HTTPS. It does not send the secret to the browser. Keep `.dev.vars` ignored by Git and do not paste secrets into a command line, chat, screenshots, or logs.

Run `npm run dev`, then exercise sign-in and password-reset request locally. Verify the widget loads, a fresh token passes, an expired or reused token is rejected, and a wrong action or hostname is rejected. Cloudflare tokens are short-lived and single-use; after a submit attempt the UI requests a fresh token. See [Cloudflare's Turnstile setup](https://developers.cloudflare.com/turnstile/get-started/) and [content security policy requirements](https://developers.cloudflare.com/turnstile/reference/content-security-policy/).

## How sign-in sessions work

This app does not create a JWT and does not store a bearer token in `localStorage`. After a valid password (and MFA, when enabled), the Worker creates a random opaque session token and sends it in an `HttpOnly`, `SameSite=Lax`, `Secure` production cookie. The production cookie uses the `__Host-` prefix, is host-only for `app.zellinkstudio.com`, and has a 12-hour maximum age.

D1 stores only a SHA-256 hash of the token plus the session's user, expiry and revocation state. On API requests, the Worker hashes the cookie token and checks the live D1 session and user record. This lets admins or password changes revoke sessions immediately; changing a password revokes all sessions and creates a fresh session for the current browser.

The 12-hour expiry is absolute from sign-in; normal activity does not extend it. The app refreshes workspace data periodically, but those requests do not renew the session. When the session expires or is revoked, the next API call returns an unauthenticated response and the user signs in again. Role and workspace permissions are read and enforced by the Worker, not trusted from browser state.

## “Client login” or “Dashboard” button on zellinkstudio.com

The marketing page cannot read the session cookie directly: it is intentionally `HttpOnly` and belongs to `app.zellinkstudio.com`. The new status endpoint provides a minimal alternative. Example for a plain HTML site:

```html
<a id="client-portal-cta" href="https://app.zellinkstudio.com/login">Client login</a>
<script>
  const cta = document.getElementById("client-portal-cta");
  fetch("https://app.zellinkstudio.com/api/auth/status", {
    credentials: "include",
    cache: "no-store",
  })
    .then((response) => {
      if (!response.ok) throw new Error("status unavailable");
      return response.json();
    })
    .then(({ authenticated }) => {
      if (authenticated) {
        cta.textContent = "Dashboard";
        cta.href = "https://app.zellinkstudio.com/app/overview";
      }
    })
    .catch(() => {
      // Keep the safe fallback. The link still opens the portal sign-in page.
    });
</script>
```

The Worker only returns a boolean and only grants browser CORS access to `https://zellinkstudio.com`. If the marketing site uses `www.zellinkstudio.com`, set `MARKETING_SITE_ORIGIN` to that exact origin and redirect the apex host to it. Its Content Security Policy must allow connections to `https://app.zellinkstudio.com`. Keep the link useful when the status call fails; do not put session tokens in the page, URL, analytics, or browser storage.
