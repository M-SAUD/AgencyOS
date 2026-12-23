# Self-host AgencyOS

AgencyOS is open-source under the MIT license. Its supported deployment uses Cloudflare Workers, D1 and private R2. It is not a Docker or generic Node server app today; hosting it on another provider would require replacing the Cloudflare Worker bindings and storage adapters.

This guide deploys a separate instance. Do not reuse Zellink's Worker name, database ID, R2 bucket, domain, secrets, client data or brand assets.

The separate-resource configuration below is a starting point. Studio identity, invoice branding, app links and the initial timezone are configurable as described below. The optional marketing integration remains Zellink-specific and is disabled in the example. Review your configuration and verify the deployment before inviting clients.

## 1. Try a local demo

Install Node.js 22.12 or newer, clone your fork, and install the locked dependencies:

```powershell
git clone https://github.com/M-SAUD/AgencyOS.git
cd AgencyOS
npm ci
Copy-Item .dev.vars.example .dev.vars
```

Edit `.dev.vars` and set separate random values for `BOOTSTRAP_SECRET` and `PASSWORD_PEPPER`. The example keeps Turnstile off because its sample secret is not valid; turn it on only after adding your real widget secret and registering `localhost` and `127.0.0.1` in that widget. Keep `.dev.vars` out of Git. Then run:

```powershell
npm run db:migrate:local
npm run db:seed:local
npm run dev
```

Open `http://127.0.0.1:5173` and choose **Try a demo role**. The seed creates fictional local preview data for the role switcher; it does not create production accounts or shared passwords. To start with an empty local database, skip `db:seed:local` and create one local super-admin with `scripts/bootstrap-local.ps1`.

## 2. Create your Cloudflare resources

Create a Cloudflare account, install Wrangler globally, and sign in from your terminal:

```powershell
npm install --global wrangler
wrangler login
wrangler whoami
```

Make a private copy of the template. The working copy is ignored by Git:

```powershell
Copy-Item wrangler.selfhost.example.jsonc wrangler.selfhost.jsonc
```

Create a D1 database and a private R2 bucket with unique names:

```powershell
wrangler d1 create agency-os
wrangler r2 bucket create agency-os-files
```

Copy the returned D1 database ID into `wrangler.selfhost.jsonc`. Set the database name and bucket name there too. Replace `YOUR-SUBDOMAIN`, `your-marketing-site.example`, and the Worker name/domain with values from your own Cloudflare account. For a `workers.dev` URL, use `https://<Worker name>.<account subdomain>.workers.dev`; keep `<Worker name>` identical to the config's `name` value. Enable the `workers.dev` subdomain or attach your own domain before relying on the `APP_URL` value. If you do not have a separate marketing site, set `MARKETING_SITE_ORIGIN` to the app origin.

Set `STUDIO_TIMEZONE` to an IANA timezone such as `Europe/London`. It supplies the initial studio calendar and the default timezone for new clients; the studio calendar can subsequently be changed in settings. Billing and scheduled agreement dates follow that saved calendar. A named production studio must set `APP_URL` to its HTTPS origin without a path, credentials, query or fragment: links in invitations and invoices require its own public origin.

Set `STUDIO_NAME` and `STUDIO_SHORT_NAME` for the app shell, sign-in, and Worker-generated account and commercial emails. `STUDIO_LOGO_PATH` may be empty or a same-origin asset path included in the build. Set `INVOICE_PREFIX` to 1–10 uppercase ASCII letters or digits before issuing invoices. `INVOICE_LOGO_PATH` may be empty to omit the PDF logo, or a same-origin PNG asset path included in the build. Keep the prefix stable once invoices have been issued. Invoice legal details are captured separately from studio settings when an invoice is issued; these variables do not replace those details. If identity values are omitted, the code falls back to neutral values: “Studio workspace”, UTC, the `INV` prefix and no logo. Zellink's deployment configs explicitly retain its name, timezone, `ZEL` prefix and logo paths.

Keep `SESSION_COOKIE_STEM` stable between deployments so existing sessions continue to work. The example uses `agencyos_session`; production adds the required `__Host-` prefix and `Secure` attribute. Zellink's configs use `zellink_session` to preserve its existing cookie name.

The Worker also serves the installed-app manifest and notification title using the configured name. Without a studio logo, the manifest uses the generic SVG icon. Verify installation and icon requirements on the browsers and devices you support; the template does not yet generate the full set of platform-specific PNG icons.

The self-host example sets `MARKETING_ENABLED` to `false`, and the runtime defaults it to off. The current marketing lead and consent integration contains Zellink-specific content and is not a general studio integration; leave it disabled until it has been adapted and verified for your studio. Zellink's deployment files explicitly enable it.

The template starts with Turnstile disabled. To turn it on, create your own Turnstile widget, set its site key and production hostname in this config, then put its secret into Worker Secrets as `TURNSTILE_SECRET`. Never put that secret in this JSONC file. Production hostnames must not include `localhost` or `127.0.0.1`.

## 3. Add private secrets and optional services

Use Wrangler's secret prompt for private values; do not put them in command arguments, source control, screenshots or chat:

```powershell
wrangler secret put BOOTSTRAP_SECRET --config wrangler.selfhost.jsonc
wrangler secret put PASSWORD_PEPPER --config wrangler.selfhost.jsonc
```

Use a unique random value from a password manager. Keep the same value in the ignored `.secrets/production-bootstrap` file for the one-time first-admin script. Add other secrets only when enabling their service:

| Secret or setting | Needed for |
| --- | --- |
| `BOOTSTRAP_SECRET` | Creates the first super-admin; delete it after setup |
| `PASSWORD_PEPPER` | Required for password creation and sign-in; keep it stable and separate from the bootstrap secret |
| `TURNSTILE_SECRET` | Required only when Turnstile is enabled |
| `ACCOUNT_MAIL_ENCRYPTION_KEY` | Queued invitation and password-reset email content |
| `MFA_ENCRYPTION_KEY` | Staff authenticator setup when using MFA |
| `PUSH_VAPID_JWK` and `PUSH_VAPID_SUBJECT` | Browser push notifications |
| `SLACK_BOT_TOKEN` | Slack delivery |
| `EMAIL_FROM` | A verified sender address; also add the Cloudflare Email binding when email is configured |

Email, Slack, browser push, MFA and PostHog can stay off while you evaluate the core workflow. Configure only the integrations you plan to use. Check your Cloudflare account limits and billing before enabling persistent logs, email delivery or other paid services.

## 4. Apply migrations and deploy

Keep the D1 migration files unchanged. Create a private backup, check the target database, apply migrations, build, and deploy:

```powershell
wrangler d1 migrations list DB --remote --config wrangler.selfhost.jsonc
wrangler d1 migrations apply DB --remote --config wrangler.selfhost.jsonc
npm run typecheck
npm test
npm run build
wrangler deploy --config wrangler.selfhost.jsonc
```

The template uses a Workers `workers.dev` URL. If you attach a custom domain, set `APP_URL` and `TURNSTILE_HOSTNAMES` to that exact host. Keep the same config for future migrations and deployments. Review [production release and migration steps](PRODUCTION_RELEASES.md); a Worker rollback does not reverse D1 schema changes.

## 5. Create the first real user

Do not run `seeds/demo.sql` against production and do not add users by editing D1 rows. After the Worker is deployed and migrations are applied:

1. Create `.secrets/production-bootstrap` with the same one-time value as the Worker's `BOOTSTRAP_SECRET`.
2. Check the target account and database using `wrangler whoami` and `wrangler d1 execute DB --remote --config wrangler.selfhost.jsonc --command "SELECT state FROM system_bootstrap WHERE id=1; SELECT COUNT(*) AS user_count FROM app_users;"`. Stop if bootstrap is already claimed.
3. Run `scripts/bootstrap-production.ps1 -BaseUrl https://YOUR_APP_DOMAIN`. The script requires an explicit URL and will not send the setup secret without one.
4. Enter the first administrator's email, display name and a unique password when prompted. The script sends a single HTTPS request to your app; it does not expose the password in the URL or seed SQL.
5. Sign in, then remove `BOOTSTRAP_SECRET` using `wrangler secret delete BOOTSTRAP_SECRET --config wrangler.selfhost.jsonc` and delete `.secrets/production-bootstrap`.
6. Create staff and client accounts from the app using invitations. Create clients, products, agreements and projects through the admin workspace.

Bootstrap is one-time per database. If it reports that setup is already claimed, use account recovery or an existing administrator; do not reset the D1 bootstrap row. [First user setup](FIRST_USER.md) explains the mechanism, but its production commands target Zellink's deployment; use this guide's `wrangler.selfhost.jsonc` commands and your own `-BaseUrl` for a separate studio.

For password hashing, sessions, MFA, and role checks, see [Authentication and access](AUTHENTICATION.md).

## Ongoing maintenance

- Push to a Git-connected Cloudflare Worker build if you configure one; otherwise deploy the reviewed commit with Wrangler.
- Back up D1 before production migrations and test the deployed health endpoint.
- Keep Worker Secrets out of Git and rotate them through Wrangler or the Cloudflare dashboard.
- Use your own domain, logo, email sender, Slack workspace, Turnstile widget and client contracts.
- The MIT license applies to this codebase. Zellink's name, client data, deliverables, contract terms and branding are separate from the source license.
