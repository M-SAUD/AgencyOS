# Zellink implementation tracker

The request-to-delivery and security follow-up is tracked in [Workflow improvement tracker](docs/WORKFLOW_IMPROVEMENT_TRACKER.md).

Status: last Worker deployment `5d21b8fa-f66f-4875-9e49-9ebf59e8fd9c` on 2026-12-01. Production D1 migrations 0031–0033 were applied on 2026-12-02 after a private export. GitHub `main` is synchronized with the local branch; no matching production Worker release is confirmed. A read-only check on 2026-12-03 found zero users, organizations and requests and bootstrap `pending`; first-admin setup remains pending. Owner reports Workers Builds dashboard setup; verify its build history. Email sender and live delivery remain pending.

| ID | Work | Status | Acceptance |
| --- | --- | --- | --- |
| DATA-1 | Versioned products, agreements, capacity pools, billing | Implemented | Legacy history preserved; agreement snapshots control work |
| UI-1 | Routing, shell, branding, centered dialogs | Implemented | Refresh/back work; no horizontal overflow |
| UI-2 | Profiles and studio/client settings | Implemented locally; unshipped updates | Avatars remain private; accepted uploads carry an explicit malware_scan_skipped flag |
| WORK-1 | Request wizard and Kanban | Implemented | Clients cannot change status; task moves authorized |
| WORK-2 | Templates, onboarding, assignments | Implemented | PM confirms assignments; all tasks gate parent review |
| TEAM-1 | Admin-managed PM teams and scoped task assignment | Migration 0031 applied to production; Worker deployment pending | PMs only assign active roster members on clients they manage; existing assignments persist |
| CLIENT-1 | Client onboarding checklist, dashboard, admin logo and reports | Migration 0032 applied to production; Worker deployment pending | Checklist/dashboard code is in this release; admins can add client checklist items and configure reports after the Worker is deployed |
| NOTIFY-1 | Pending onboarding/request reminders and client reports | Implemented locally; not deployed | Reminder digest starts after three days, then at most once each three days while an action remains. Monthly report and workspace-anniversary emails are disabled until admin selects a recipient per client. |
| ANALYTICS-1 | Optional PostHog usage analytics | Implemented locally; not deployed | Disabled without a key; each user opts in. Event allowlist only, no autocapture or session replay. MIT app works without PostHog. |
| BILL-1 | Invoices, milestones, recurring drafts | Implemented | Accurate totals; duplicate schedules cannot bill twice |
| INT-1 | Email, invitations, Slack and retries | Implemented; live setup pending | Local preview; live delivery requires configured bindings |
| FILE-1 | Direct private uploads without malware scanner | Migration 0033 applied to production; Worker deployment and upload smoke check pending | Extension, declared media type, signature, size and per-record count are validated. Defaults: 20 MiB/file, 10 files/record, avatar 5 MiB, logo 2 MiB. No malware scan; audit/data flag is set for accepted files. |
| QA-1 | Integration checks, build and visual review | Ongoing | All 39 tests, TypeScript checks, production build, local migration and Wrangler dry run passed. Live browser/upload and post-deploy role checks remain pending. |
| DOC-1 | Operating guide and risk register | Implemented | Setup, roles and commercial rules documented |
| DOC-2 | Deployment, first-user and daily usage guides | Updated for 2026-12-01 release | README release order, interactive setup, role navigation and external setup blockers documented |
| LEGAL-1 | Terms, IP handoff, project portfolio permission | Drafts prepared; owner model confirmed | Zellink/Sri Lanka/contact filled; address/legal form, law/courts and legal review pending |
| LEGAL-2 | Product scope schedules | Templates prepared; service list pending | Confirmed 1/2/3 base lanes; no service menus/prices invented |
| LEGAL-3 | Signed terms/IP evidence and consent registry in app | Not implemented | Use controlled external signatures/register; app login/change approval is not full contract acceptance |
| INT-2 | Cloudflare integration/price audit | Updated 2026-12-01 | Live bindings and blockers checked; current official free/paid limits in docs/CLOUDFLARE_AUDIT.md |
| OBS-1 | Cloudflare debug logs and operational analytics | Deployed 2026-12-01 | Structured API, error and job events are stored in Workers Logs; privacy controls, dashboard steps and pricing in docs/LOGGING_AND_ANALYTICS.md |
| FILE-2 | Malware-scanner removal and upload policy | Owner decision accepted; implemented locally | Scanner Container/Queue bindings removed. Historical scan tables remain unused for migration compatibility. R2 stays private and permission-checked. |
| NOTIFY-2 | Email/browser-push workflow alerts | Recipient list approved; event delivery pending | See [notification matrix](docs/NOTIFICATIONS.md). Ten events and audiences are confirmed; email sender and event mapping must be configured and verified. |
| CI/CD-1 | [HIGH] Connect the repo to Cloudflare Workers Builds and replace manual Wrangler deploys | Owner reports dashboard setup; this push to `main` will verify the production build connection | Confirm reviewed commit, successful build/deploy, branch settings and release order; migrations 0031–0033 are already applied |

## External readiness

- **High priority:** verify this GitHub `main` push triggers Cloudflare Workers Builds on the existing Worker. The active `M-SAUD` account has access; see [setup steps](docs/GITHUB_CLOUDFLARE_DEPLOY.md).
- Cloudflare Email Service: verify sender domain, set EMAIL_FROM, and test. Free sends only to verified destinations; Workers Paid allows other recipients. Set up after the ten-event email matrix is implemented.
- Slack: bot token, internal channel and client channel IDs.
- Production D1 migration 0033 is applied, but file upload code is not live until this Worker release succeeds. Then confirm private R2 storage, sharing, download authorization and extension/size/count limits with safe sample files. No malware scanner is planned by owner decision.
- Invoices: approved prices, currency, tax treatment, business identity and payment instructions.
- Production access: read-only verification on 2026-12-03 found zero users, organizations and requests and bootstrap `pending`; create the first admin interactively after the Worker release.

## Validation

- TypeScript checks and production Vite build passed.
- 36 integration tests passed, including workflow, commerce and security cases.
- D1 migrations through 0033 are applied locally and in production; this push is pending Worker deployment.
- Wrangler core deployment dry run passed against the no-scanner configuration; no production deployment was made.
- Browser checks: profile editing/saving; catalog/dialogs; URL navigation; request filters; desktop/mobile request dialog containment and one overlay; built Worker SPA deep link.
- Frontend output split into React, UI, motion, board and application chunks; no oversized-chunk warning.
- The earlier typography audit found Montserrat and Playfair styles inconsistent across the app; the current update replaces them with a clean system sans stack.
- Live email and Slack delivery have not been exercised without the required external configuration.
- Production received the follow-up application and migrations through 0030 in the core deployment; see the latest deployment record.
- Current Worker version `5d21b8fa-f66f-4875-9e49-9ebf59e8fd9c` also includes persistent structured Logs and Issues detection. A live API event was observed after deployment.
- All 39 local tests passed after fixing a reminder-query syntax error and updating the upload test for unscanned accepted files. TypeScript, production build, local migration and Wrangler core dry run passed. Production D1 is at 0033; the Worker release is pending the GitHub build.
- Typography has been moved to the system sans stack, with a clearer 14px base size and consistent heading weights; Montserrat and Playfair font packages were removed. Typecheck and production build pass. A rendered browser pass was not possible in this session because the computer-use browser host was unavailable.

## Documentation / integration audit follow-up

- Earlier release checks covered 36 tests, TypeScript, Vite build and core deployment dry run. The current Worker config no longer builds a Docker image or deploys a file scanner.
- PowerShell setup scripts parse successfully; loopback/HTTPS origin guards are checked without invoking bootstrap.
- Production was reported with zero users and bootstrap pending on 2026-12-01. Migrations through 0030 were live. Email sender/domain, Slack credentials/mappings, first-admin bootstrap and Workers Builds are pending. Malware-scanner/Container access is no longer a requirement.
- Owner decisions incorporated: final paid work belongs to client; reusable materials/unused concepts stay with Zellink; publicity permission is agreed separately per project. Exact service lists and remaining legal fields are pending.
- See [contract decisions](legal/README.md), [deployment](README.md), [first user](docs/FIRST_USER.md), [user guide](docs/USER_GUIDE.md) and [audit/limits](docs/CLOUDFLARE_AUDIT.md).

## Completed core production rollout â€” 2026-12-01

A private D1 export preceded the December 1 migration. Migrations 0028â€“0030 applied; remote foreign-key checks passed. That Worker used the earlier upload-disabled policy. Migrations 0031â€“0033 and direct uploads are local changes and must be reviewed/released separately. Bootstrap was pending with zero users at the last production check.
