# Production deployment — 2026-12-01

The follow-up release is live at **https://app.zellinkstudio.com**.

- Worker version: `7535d55d-d359-4c79-b140-d331fbe35cab`.
- Deployed with `wrangler.core.jsonc` by `npm run deploy:core`; no GitHub push or GitHub Actions workflow was involved. Connecting the existing Worker to the authorized Zellink repository through Cloudflare Workers Builds is now a **high-priority pending task**. A push will not publish until that connection is made. See the [setup guide](GITHUB_CLOUDFLARE_DEPLOY.md).
- Before migration, a private D1 export was saved at `.secrets/predeploy-followup-20261201-085610.sql`. It is ignored by Git and must remain private.
- D1 migrations through `0030_task_progress_assignees.sql` are applied. Wrangler reports no pending migrations and `PRAGMA foreign_key_check` returned no rows.
- The minute cron trigger and existing queues remain attached. Core deployment has D1, the private R2 bucket, the email binding and scan queue bindings. File uploads remain disabled.

## What this release adds

- Designers can send a task for PM review with or without a Figma URL. Client feedback can include a written note, a Loom link, or both. Each review decision preserves its submitted links and feedback.
- Admins can switch the optional staff MFA policy on or off in Studio settings.
- Admin and PM task-progress views show task status and the assigned person.
- Product, agreement, invoice and selected staff dialogs use centered, draft-protected forms. The new request flow is multi-step and checks each step before continuing.
- Requests and the PM Studio queue use a request-document icon. Messages and discussion remain in Slack, not a Zellink Studio inbox.

## Release checks

- `npm run typecheck`, `npm test` (36 tests), and `npm run build` passed.
- The core Wrangler dry run passed and listed the production D1, R2, email, queue, cron and static-asset bindings.
- Live `/api/health` reports production mode and `fileUploadsEnabled: false`.
- The live home page serves the current frontend bundle; the push service worker is available at `/workspace-push.js`.
- Anonymous access to `/api/profile` returns 401.
- All four scheduled jobs were previously verified in production. This release keeps the existing minute cron; it does not prove delivery to external providers or on a real browser device.

## Live setup status and blockers

Read-only D1 checks on 2026-12-01 show bootstrap `pending` and zero users. There is no production demo password or seed. Create the first super admin through [the interactive setup guide](FIRST_USER.md); do not edit `app_users` directly. A real person must choose the password privately.

| Integration | Current status |
| --- | --- |
| D1 | Connected; migrations through 0030 applied; foreign-key check clean |
| R2 | `zellink-studio-files` bucket exists in APAC; currently 0 objects. This metadata check does not prove uploads work. |
| Queues | File scan and dead-letter queues exist, with their configured producer/consumers. |
| File scanning and uploads | Scanner binding unavailable. Wrangler says Container deployment requires Workers Paid. Uploads are disabled, so R2 cannot currently be used for client/design uploads. Figma links remain the work handoff path. |
| Email | Worker Email binding and account-mail encryption secret are present. `EMAIL_FROM` is absent, and sender verification/delivery have not been confirmed. Free Email Sending is limited to verified destination addresses; sending to ordinary client addresses requires Workers Paid. |
| Slack | `SLACK_BOT_TOKEN` is absent; bot delivery and channel mappings are unverified. |
| Browser push and MFA | VAPID and MFA encryption secrets are present. Device push and signed-in staff enrollment/policy checks still need the first administrator and a real browser. |
| Billing plan | No plan upgrade was made. The live Container check is denied with a Workers Paid requirement; confirm plan/usage in Cloudflare Billing before enabling uploads. |

Set up `EMAIL_FROM`, verify the sending domain and test to an authorized recipient. Add the Slack bot and channel mappings. Then create the first admin and verify MFA and device notifications. Avoid real client delivery until those provider checks pass. See the [Cloudflare audit](CLOUDFLARE_AUDIT.md) for current plan limits and costs.

## Remaining decisions

- Choose product service lists, prices, delivery times and contract scope before publishing offers to real clients.
- Confirm legal identity and jurisdiction fields with counsel before using the contract drafts. The registered address and governing law/courts were intentionally left blank.
- Decide retention and deletion timelines before automating erasure from D1, backups and outside providers.
- Decide whether the fixed invoice PDF needs editable layout options and whether any specific email templates should be editable.
- Decide whether to enable Workers Paid and Container scanning. Do not switch uploads on before a real scanner has been deployed and validated.

The previous release record remains in [DEPLOYMENT_2026-11-29.md](DEPLOYMENT_2026-11-29.md).

## Logging and analytics follow-up

On December 1, 2026, Worker version `5d21b8fa-f66f-4875-9e49-9ebf59e8fd9c` deployed structured API request/error and automation-job events to Cloudflare Workers Logs. Query-string redaction, persistent logs, Issues detection and disabled automatic invocation logs are configured. Build and Wrangler dry-run passed. The live `/api/health` returned production mode, and `wrangler tail` showed a structured `api_request` event from that release. For field definitions, dashboard navigation, privacy guidance and current pricing see [LOGGING_AND_ANALYTICS.md](LOGGING_AND_ANALYTICS.md).
