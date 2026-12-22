# Zellink implementation tracker

The request-to-delivery and security follow-up is tracked in [Workflow improvement tracker](docs/WORKFLOW_IMPROVEMENT_TRACKER.md).

Status checked 2026-12-22. Worker version 9e6bc064-69d8-4f41-85be-04fe4a5ab55e remains deployed. D1 migrations 0034–0037 are applied; health and anonymous auth return 200, anonymous studio setup returns 401, and the foreign-key check is clean. The full local typecheck, test suite (80 tests) and production build passed again on December 22. The Worker side of Brevo is deployed, but sender/list/API configuration is missing; the public config reports that the resource catalog, delivery and signup are not ready, and the resource routes return 404. A browser check confirmed the public home page and portal sign-in load. Remote D1 still has zero users, organizations and requests, with bootstrap pending.
Use the [workflow improvement tracker](docs/WORKFLOW_IMPROVEMENT_TRACKER.md#current-production-check) for current release gates and verification results.

| ID | Work | Status | Acceptance |
| --- | --- | --- | --- |
| DATA-1 | Versioned products, agreements, capacity pools, billing | Implemented | Legacy history preserved; agreement snapshots control work |
| UI-1 | Routing, shell, branding, centered dialogs | Implemented | Refresh/back work; no horizontal overflow |
| UI-2 | Profiles and studio/client settings | Implemented and deployed; profile/avatar smoke check pending | Avatars remain private; accepted uploads carry an explicit malware_scan_skipped flag |
| WORK-1 | Request wizard and Kanban | Implemented | Clients cannot change status; task moves authorized |
| WORK-2 | Templates, onboarding, assignments | Implemented | PM confirms assignments; all tasks gate parent review |
| TEAM-1 | Admin-managed PM teams and scoped task assignment | Migration 0031 applied; Worker deployed; role checks pending | PMs only assign active roster members on clients they manage; existing assignments persist |
| CLIENT-1 | Client onboarding checklist, dashboard, admin logo and reports | Migrations 0032–0033 applied; Worker deployed; authenticated smoke check pending | Checklist/dashboard code is live; admins can add client checklist items and configure reports after sign-in |
| NOTIFY-1 | Pending onboarding/request reminders and client reports | Implemented and deployed; live mail setup pending | Reminder digest starts after three days, then at most once each three days while an action remains. Monthly report and workspace-anniversary emails are disabled until admin selects a recipient per client. |
| ANALYTICS-1 | Optional PostHog usage analytics | Implemented and deployed; optional key not configured | Disabled without a key; each user opts in. Event allowlist only, no autocapture or session replay. |
| BILL-1 | Invoices, milestones, recurring drafts | Implemented | Accurate totals; duplicate schedules cannot bill twice |
| INT-1 | Email, invitations, Slack and retries | Implemented; live setup pending | Local preview; live delivery requires configured bindings |
| FILE-1 | Direct private uploads without malware scanner | Migration 0033 applied; Worker deployed; upload smoke check pending | Extension, declared media type, signature, size and per-record count are validated. Defaults: 20 MiB/file, 10 files/record, avatar 5 MiB, logo 2 MiB. No malware scan; audit/data flag is set for accepted files. |
| QA-1 | Integration checks, build and visual review | Local checks pass; production health/auth and schema verified | 80 tests, TypeScript, production build and Wrangler dry run pass. Authenticated role, upload and physical-device checks remain pending first-admin setup. |
| DOC-1 | Operating guide and risk register | Implemented | Setup, roles and commercial rules documented |
| DOC-2 | Deployment, first-user and daily usage guides | Updated for 2026-12-21 release | Release order, interactive setup, role navigation and external setup blockers documented |
| LEGAL-1 | Terms, IP handoff, project portfolio permission | Drafts prepared; owner model confirmed | Zellink/Sri Lanka/contact filled; address/legal form, law/courts and legal review pending |
| LEGAL-2 | Product scope schedules | Templates prepared; service list pending | Confirmed 1/2/3 base lanes; no service menus/prices invented |
| LEGAL-3 | Signed terms/IP evidence and consent registry in app | Not implemented | Use controlled external signatures/register; app login/change approval is not full contract acceptance |
| INT-2 | Cloudflare integration/price audit | Updated 2026-12-01 | Live bindings and blockers checked; current official free/paid limits in docs/CLOUDFLARE_AUDIT.md |
| OBS-1 | Cloudflare debug logs and operational analytics | Deployed 2026-12-01 | Structured API, error and job events are stored in Workers Logs; privacy controls, dashboard steps and pricing in docs/LOGGING_AND_ANALYTICS.md |
| FILE-2 | Malware-scanner removal and upload policy | Owner decision accepted; Worker deployed | Scanner Container/Queue bindings removed. Historical scan tables remain unused for migration compatibility. R2 stays private and permission-checked; production upload/download smoke checks remain pending. |
| NOTIFY-2 | Email/browser-push workflow alerts | Event wiring deployed; live delivery pending | See [notification matrix](docs/NOTIFICATIONS.md). Approved events and audiences are implemented; configure and verify live email and push providers. |
| CI/CD-1 | [HIGH] Connect the repo to Cloudflare Workers Builds and replace manual Wrangler deploys | Direct Wrangler release deployed; Git-triggered build unverified | Confirm reviewed commit, successful build/deploy and branch settings; keep D1 migration as a separate release step |

## External readiness

- **High priority:** verify the Git-connected Cloudflare Workers Build and branch protections; this release used direct Wrangler, so Git-triggered deployment remains unverified. See [setup steps](docs/GITHUB_CLOUDFLARE_DEPLOY.md).
- Cloudflare Email Service: verify the sender domain, set EMAIL_FROM, and test delivery. Free sends only to verified destinations; Workers Paid allows other recipients. The event matrix is implemented; live delivery remains pending provider setup.
- Slack: bot token, internal channel and client channel IDs.
- The Worker is deployed with upload support and migrations 0033–0037 applied. Confirm private R2 storage, sharing, download authorization and extension/size/count limits with safe sample files after first-admin setup. No malware scanner is planned by owner decision.
- Invoices: approved prices, currency, tax treatment, business identity and payment instructions.
- Production access: bootstrap remains pending; create the first admin interactively after the Worker release. The human owner enters the email and password in the private bootstrap prompt. See [first user setup](docs/FIRST_USER.md).

## Validation

- On December 22, TypeScript checks, the production Vite build, and all 9 test files / 80 tests passed.
- Production D1 migrations 0034-0037 were applied after a private export; Wrangler reports no pending migrations and foreign_key_check returned no rows.
- Wrangler core dry run and direct production deployment completed; version 9e6bc064-69d8-4f41-85be-04fe4a5ab55e is live.
- Browser checks cover profile editing/saving; catalog/dialogs; URL navigation; request filters; desktop/mobile request dialog containment and one overlay; the Worker SPA deep link; and, on December 22, the public homepage, portal sign-in and failing public resource routes.
- Frontend output split into React, UI, motion, board and application chunks; no oversized-chunk warning.
- The typography update replaces inconsistent Montserrat and Playfair styling with a system sans stack.
- Live email and Slack delivery have not been exercised without the required external configuration.
- The December 1 rollout details below are historical and superseded by the December 21 deployment and December 22 checks above.
- Earlier deployment observation: Worker version 5d21b8fa-f66f-4875-9e49-9ebf59e8fd9c emitted structured Logs and Issues events after its December 1 deployment.
- Earlier 39-test notes are superseded by the latest 80-test release verification above.
- Typography uses the system sans stack, a 14px base size and consistent heading weights; Montserrat and Playfair font packages were removed. Typecheck and production build pass. The December 22 browser pass used the installed browser automation CLI after the computer-use host was unavailable.

## Documentation / integration audit follow-up

- Earlier release checks covered 36 tests, TypeScript, Vite build and core deployment dry run. The current Worker config no longer builds a Docker image or deploys a file scanner.
- PowerShell setup scripts parse successfully; loopback/HTTPS origin guards are checked without invoking bootstrap.
- Production was reported with zero users and bootstrap pending on 2026-12-01. Migrations through 0030 were live. Email sender/domain, Slack credentials/mappings, first-admin bootstrap and Workers Builds are pending. Malware-scanner/Container access is no longer a requirement.
- Owner decisions incorporated: final paid work belongs to client; reusable materials/unused concepts stay with Zellink; publicity permission is agreed separately per project. Exact service lists and remaining legal fields are pending.
- See [contract decisions](legal/README.md), [deployment](README.md), [first user](docs/FIRST_USER.md), [user guide](docs/USER_GUIDE.md) and [audit/limits](docs/CLOUDFLARE_AUDIT.md).

## Historical snapshot: completed core production rollout — 2026-12-01

A private D1 export preceded the December 1 migration. Migrations 0028–0030 applied; remote foreign-key checks passed. That Worker used the earlier upload-disabled policy. Migrations 0031–0033 and direct uploads are local changes and must be reviewed/released separately. Bootstrap was pending with zero users at the last production check.
