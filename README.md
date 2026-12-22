# AgencyOS

Client operations for a creative studio: onboarding, versioned products, agreements, request lanes, specialist tasks, approvals, private files and invoicing. Built with React, TypeScript, Vite, Tailwind 4, shadcn/Radix, Hono, Cloudflare Workers, D1 and private R2. The app is MIT licensed; client deliverable rights are separate. Zellink Studio maintains its own deployment configuration alongside the reusable self-host example.

## Documentation

- [User guide](docs/USER_GUIDE.md): navigation and daily work by role.
- [End-to-end workflow](docs/WORKFLOW.md): client requests through specialist review and delivery.
- [First user guide](docs/FIRST_USER.md): local previews and secure administrator creation.
- [Self-hosting guide](docs/SELF_HOSTING.md): run a separate Cloudflare instance, configure it and create its first admin.
- [Authentication and access](docs/AUTHENTICATION.md): passwords, sessions and authorization.
- [Time tracking](docs/TIME_TRACKING.md): timesheets, permissions and reporting.
- [Turnstile and authentication](docs/TURNSTILE_AND_AUTH.md): bot checks, session lifetime and marketing-site login button.
- [Operating guide](OPERATING_GUIDE.md): agreements, billing, support and recovery.
- [Terms and IP drafts](legal/README.md): contract pack and open legal fields.
- [Cloudflare audit](docs/CLOUDFLARE_AUDIT.md): current setup and limits.
- [Logs and analytics](docs/LOGGING_AND_ANALYTICS.md): Cloudflare logs, optional PostHog and privacy.
- [GitHub to Cloudflare](docs/GITHUB_CLOUDFLARE_DEPLOY.md): verify Git-triggered builds separately from direct Wrangler releases.
- [Production releases and D1 migrations](docs/PRODUCTION_RELEASES.md): change order and live migration safety.
- [Notification audiences](docs/NOTIFICATIONS.md): approved email and browser-push event recipients.
- [Roadmap](docs/ROADMAP.md): remaining work by priority.
- [Implementation tracker](IMPLEMENTATION_TRACKER.md): release status and blockers.

## Zellink release record

Release verified December 21, 2026: Worker version 9e6bc064-69d8-4f41-85be-04fe4a5ab55e is live. Migrations 0034–0037 were applied after a private export; health and auth checks pass, and foreign-key validation is clean. The original studio-setup endpoint now returns 401 when signed out instead of 500. Marketing config accurately reports the unpublished catalog and unconfigured Brevo as not ready; first-admin bootstrap remains pending. See the [current release tracker](docs/WORKFLOW_IMPROVEMENT_TRACKER.md#current-production-check) for remaining checks.

Current file policy: uploads go to private R2 after extension, declared media type, file signature, size and count validation. Request/onboarding files accept JPG/JPEG, PNG, WebP, GIF, PDF, TXT, CSV, ZIP, DOCX and PPTX; the default limit is 20 MiB per file and 10 files per record. Profile images are limited to 5 MiB and company logos to 2 MiB. There is no malware scanner. The database and audit record mark accepted files with `malware_scan_skipped`. Authorized downloads still require an active account and matching workspace/request permissions. Admins can turn uploads off with the `FILE_UPLOADS_ENABLED` switch.

## Run locally

Use Node.js 22.12 or newer and npm. Copy the example variables file and set a new local bootstrap secret:

    npm ci
    Copy-Item .dev.vars.example .dev.vars

Edit ignored .dev.vars; never reuse a production secret. Then:

    npm run db:migrate:local
    npm run db:seed:local
    npm run dev

Open http://127.0.0.1:5173. The demo seed provides local preview role buttons with fictional users and no shared password. For a fresh local admin instead, leave the demo seed unapplied and use scripts/bootstrap-local.ps1. See the [first user guide](docs/FIRST_USER.md).

Email and Slack delivery are previewed locally and do not contact recipients. Local scheduled jobs are manual; an admin can select Automation → Run pending automation. Local R2 uploads are accepted without malware scanning, so only use files you trust.

## Configuration

`wrangler.local.jsonc` is for local development. `wrangler.jsonc` and `wrangler.core.jsonc` contain Zellink-specific deployment values; do not use them to deploy another studio. For an independent deployment, copy and configure `wrangler.selfhost.example.jsonc` as described in the [self-hosting guide](docs/SELF_HOSTING.md). Each studio needs its own Worker, D1 database, R2 bucket, domain and secrets. `FILE_UPLOADS_ENABLED=false` is an emergency stop. Never commit `.dev.vars`, `.secrets`, database exports, passwords or API tokens.

| Setting | Purpose |
| --- | --- |
| DB | D1 identities, workspace data, requests, billing and audit history |
| FILES | Private R2 object storage |
| STUDIO_NAME / STUDIO_SHORT_NAME / STUDIO_TIMEZONE | Studio identity and initial business calendar |
| STUDIO_LOGO_PATH / INVOICE_PREFIX / INVOICE_LOGO_PATH | Same-origin branding and invoice identity |
| SESSION_COOKIE_STEM | Stable, nonsecret cookie-name stem; production adds the `__Host-` prefix |
| APP_URL | The studio's public HTTPS origin for account and invoice links |
| MARKETING_ENABLED | Enables the Zellink-specific marketing integration; defaults off and is disabled in the self-host example |
| MAX_UPLOAD_BYTES | Per-file limit; default 20 MiB and configuration capped at 50 MiB |
| MAX_FILES_PER_RECORD | Attachments per request/onboarding record; default 10 and capped at 50 |
| FILE_UPLOADS_ENABLED | Emergency switch for all uploads |
| EMAIL and EMAIL_FROM | Cloudflare Email Service and verified sender |
| ACCOUNT_MAIL_ENCRYPTION_KEY | Encrypts queued invitation and password-reset messages |
| SLACK_BOT_TOKEN | Slack delivery for configured channels |
| TURNSTILE_SITE_KEY | Public widget key; safe in app config |
| TURNSTILE_SECRET | Private Siteverify key; store in `.dev.vars` locally and Cloudflare Worker Secrets in production |
| TURNSTILE_ENABLED / TURNSTILE_HOSTNAMES | Enable challenge verification and restrict accepted hostnames per environment |
| VITE_POSTHOG_KEY and VITE_POSTHOG_REGION | Optional browser analytics build values; blank key disables PostHog |

## Email, browser push and PostHog

Review the event audiences in [Notification audiences](docs/NOTIFICATIONS.md) before enabling delivery. Check [Cloudflare email pricing](https://developers.cloudflare.com/email-service/platform/pricing/) and sender requirements for your account before enabling email.

PostHog is optional, disabled without a project key, and user opt-in. It is not required to run AgencyOS and does not change the app's MIT license. Review the [PostHog pros and cons](docs/LOGGING_AND_ANALYTICS.md#posthog-pros-and-cons) before enabling it.

## Build and release

Run typecheck and production build before release:

    npm run typecheck
    npm run build

Do not apply a production migration automatically on every push. Review the SQL, back up D1, check pending migrations, apply to the named production database, deploy compatible code, then smoke-check roles and data. Worker rollback does not undo D1 schema changes. Read [Production releases and D1 migrations](docs/PRODUCTION_RELEASES.md) and [GitHub connection steps](docs/GITHUB_CLOUDFLARE_DEPLOY.md) before a live release.

A GitHub push is not a deployment unless Workers Builds is connected and a successful build for that commit appears in Cloudflare. `npm run deploy:core` targets Zellink's configuration; independent studios should use their own config and the commands in the [self-hosting guide](docs/SELF_HOSTING.md).

## Project layout

- src contains the React app, client views and reusable shadcn/Radix components.
- worker contains the Hono API and scheduled jobs.
- migrations contains append-only D1 schema history.
- docs and legal contain operating guides, release records and legal drafts.
- test contains Worker and workflow tests.
