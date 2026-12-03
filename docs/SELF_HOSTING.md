# Self-host AgencyOS

AgencyOS is open-source under the MIT license. Its supported deployment uses Cloudflare Workers, D1 and private R2. It is not a Docker or generic Node server app today; hosting it on another provider would require replacing the Cloudflare Worker bindings and storage adapters.

This guide deploys a separate instance. Do not reuse Zellink's Worker name, database ID, R2 bucket, domain, secrets, client data or brand assets.

## 1. Try a local demo

Install Node.js 22.12 or newer, clone your fork, and install the locked dependencies:

```powershell
git clone https://github.com/M-SAUD/AgencyOS.git
cd AgencyOS
npm ci
Copy-Item .dev.vars.example .dev.vars
```

Edit `.dev.vars` and set a unique local `BOOTSTRAP_SECRET`. The example keeps Turnstile off because its sample secret is not valid; turn it on only after adding your real widget secret and registering `localhost` and `127.0.0.1` in that widget. Keep `.dev.vars` out of Git. Then run:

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

Copy the returned D1 database ID into `wrangler.selfhost.jsonc`. Set the database name and bucket name there too. Replace `YOUR-SUBDOMAIN`, `your-marketing-site.example`, and the Worker name/domain with values from your own Cloudflare account. Enable the `workers.dev` subdomain or attach your own domain before relying on the `APP_URL` value. If you do not have a separate marketing site, set `MARKETING_SITE_ORIGIN` to the app origin.

The template starts with Turnstile disabled. To turn it on, create your own Turnstile widget, set its site key and production hostname in this config, then put its secret into Worker Secrets as `TURNSTILE_SECRET`. Never put that secret in this JSONC file. Production hostnames must not include `localhost` or `127.0.0.1`.

## 3. Add private secrets and optional services

Use Wrangler's secret prompt for private values; do not put them in command arguments, source control, screenshots or chat:

```powershell
wrangler secret put BOOTSTRAP_SECRET --config wrangler.selfhost.jsonc
```

Use a unique random value from a password manager. Keep the same value in the ignored `.secrets/production-bootstrap` file for the one-time first-admin script. Add other secrets only when enabling their service:

| Secret or setting | Needed for |
| --- | --- |
| `BOOTSTRAP_SECRET` | Creates the first super-admin; delete it after setup |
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
2. Run `scripts/bootstrap-production.ps1 -BaseUrl https://YOUR_APP_DOMAIN`.
3. Enter the first administrator's email, display name and a unique password when prompted. The script sends a single HTTPS request to your app; it does not expose the password in the URL or seed SQL.
4. Sign in, then remove `BOOTSTRAP_SECRET` from the Worker and delete `.secrets/production-bootstrap`.
5. Create staff and client accounts from the app using invitations. Create clients, products, agreements and projects through the admin workspace.

Bootstrap is one-time per database. If it reports that setup is already claimed, use account recovery or an existing administrator; do not reset the D1 bootstrap row. Read [First user setup](FIRST_USER.md) before creating a production account.

## Ongoing maintenance

- Push to a Git-connected Cloudflare Worker build if you configure one; otherwise deploy the reviewed commit with Wrangler.
- Back up D1 before production migrations and test the deployed health endpoint.
- Keep Worker Secrets out of Git and rotate them through Wrangler or the Cloudflare dashboard.
- Use your own domain, logo, email sender, Slack workspace, Turnstile widget and client contracts.
- The MIT license applies to this codebase. Zellink's name, client data, deliverables, contract terms and branding are separate from the source license.
