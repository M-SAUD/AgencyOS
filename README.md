# Zellink Studio

Client operations for a creative studio: onboarding, versioned products, agreements, request lanes, specialist tasks, approvals, private files and invoicing. Built with React, TypeScript, Vite, Tailwind 4, shadcn/Radix, Hono, Cloudflare Workers, D1 and private R2. The app is MIT licensed; client deliverable rights are separate.

## Documentation

- [User guide](docs/USER_GUIDE.md): navigation and daily work by role.
- [End-to-end workflow](docs/WORKFLOW.md): client requests through specialist review and delivery.
- [First user guide](docs/FIRST_USER.md): local previews and secure administrator creation.
- [Turnstile and authentication](docs/TURNSTILE_AND_AUTH.md): bot checks, session lifetime and marketing-site login button.
- [Operating guide](OPERATING_GUIDE.md): agreements, billing, support and recovery.
- [Terms and IP drafts](legal/README.md): contract pack and open legal fields.
- [Cloudflare audit](docs/CLOUDFLARE_AUDIT.md): current setup and limits.
- [Logs and analytics](docs/LOGGING_AND_ANALYTICS.md): Cloudflare logs, optional PostHog and privacy.
- [GitHub to Cloudflare](docs/GITHUB_CLOUDFLARE_DEPLOY.md): verify the configured build with this push.
- [Production releases and D1 migrations](docs/PRODUCTION_RELEASES.md): change order and live migration safety.
- [Notification audiences](docs/NOTIFICATIONS.md): approved email and browser-push event recipients.
- [Roadmap](docs/ROADMAP.md): remaining work by priority.
- [Implementation tracker](IMPLEMENTATION_TRACKER.md): release status and blockers.

## Release status

The production app is at https://app.zellinkstudio.com. D1 migrations through 0033 were applied on 2026-12-02 after a private export. The codebase is maintained in `M-SAUD/AgencyOS` on `main`; verify the latest commit in Workers Builds before treating it as live. The last health check still showed the older upload-disabled Worker. The production Turnstile switch remains off until a real secret is installed. First-admin bootstrap, the production email sender and live delivery remain pending.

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

wrangler.local.jsonc is for local development. wrangler.core.jsonc is the current production release configuration. Both point to the D1 and R2 bindings and keep uploads enabled; FILE_UPLOADS_ENABLED=false is an emergency stop. Never commit .dev.vars, .secrets, database exports, passwords or API tokens.

| Setting | Purpose |
| --- | --- |
| DB | D1 identities, workspace data, requests, billing and audit history |
| FILES | Private R2 object storage |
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

The owner approved the event audiences in [Notification audiences](docs/NOTIFICATIONS.md). The full event-to-email and browser-push mapping is still pending. Cloudflare Email Service is available on Workers Free for verified destination addresses only. Sending to other recipients requires Workers Paid; it currently includes 3,000 outbound messages per account per month, then $0.35 per 1,000. See [Cloudflare email pricing](https://developers.cloudflare.com/email-service/platform/pricing/).

PostHog is optional, disabled without a project key, and user opt-in. It is not required to run Zellink and does not change the app's MIT license. Review the [PostHog pros and cons](docs/LOGGING_AND_ANALYTICS.md#posthog-pros-and-cons) before enabling it.

## Build and release

Run typecheck and production build before release:

    npm run typecheck
    npm run build

Do not apply a production migration automatically on every push. Review the SQL, back up D1, check pending migrations, apply to the named production database, deploy compatible code, then smoke-check roles and data. Worker rollback does not undo D1 schema changes. Read [Production releases and D1 migrations](docs/PRODUCTION_RELEASES.md) and [GitHub connection steps](docs/GITHUB_CLOUDFLARE_DEPLOY.md) before a live release.

The canonical remote is `M-SAUD/AgencyOS`. Commit `b3b410d` reached `main` on 2026-12-02, but no matching Worker deployment appeared in the latest check; production still reports uploads disabled. Confirm Workers Builds is connected to this repository and branch under Settings → Builds. See the [connection steps](docs/GITHUB_CLOUDFLARE_DEPLOY.md). The manual path is `npm run deploy:core` after migration and release review.

## Project layout

- src contains the React app, client views and reusable shadcn/Radix components.
- worker contains the Hono API and scheduled jobs.
- migrations contains append-only D1 schema history.
- docs and legal contain operating guides, release records and legal drafts.
- test contains Worker and workflow tests.
