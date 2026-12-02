# Zellink Studio operating guide

For step-by-step navigation and daily work, see the [user guide](docs/USER_GUIDE.md) and [end-to-end workflow](docs/WORKFLOW.md). For first-admin setup, use the [first user guide](docs/FIRST_USER.md). The [Cloudflare audit](docs/CLOUDFLARE_AUDIT.md) is the dated source for live readiness and free/paid limits; the [README](README.md) contains the release sequence.

## Start locally

Run `npm run build`, `npm run db:migrate:local`, `npm run db:seed:local` on a fresh local database, then `npm run dev`. Open http://127.0.0.1:5173. Use the six **Local preview** role buttons; fictional accounts have no shared password. Existing local demo data is preserved during migrations.

Local file uploads are enabled after migrations are current. Files are accepted without malware scanning, so use only files you trust. Extension, declared MIME type, file signature, size and per-record count are validated. Email and Slack deliveries are previewed locally; they do not contact recipients. Admins can select **Automation â†’ Run pending automation** because local cron does not run automatically. Development email previews are at `/api/development/mail`; use that endpoint only on the loopback development server.

## Real production access

Read-only production verification on 2026-12-01 found `system_bootstrap.state = pending` and zero users. This observation can become stale; query the current state before bootstrap. The first production super admin must choose a password privately with `scripts/bootstrap-production.ps1`. Never paste the setup secret or password into chat or source control. Remove the bootstrap secret after successful sign-in.

Production always uses email/password accounts. Both the API and login screen disable demo access outside development. Never seed fictional data into production. A real admin initially sees setup/empty states until staff, clients, approved products and agreements have been added.

## Roles and working flow

| Role | Responsibility |
| --- | --- |
| Super admin | Administrator access and studio operations |
| Admin | Clients, staff, company settings, products, agreements, invoicing, integration recovery; task overrides require reasons |
| PM | Assigned client onboarding, briefs, request queue, lane allocation, assignments and delivery review |
| Specialist | Assigned tasks and authorized request context/files; submit work for PM review |
| Client owner | Own company, members, requests, approvals and billing |
| Client member | Own organization with separately granted submission, approval, member-management and billing permissions |

Roles are fixed. Job titles and profile photos do not grant permissions. Client owners/admins edit client-member permissions in Team. Primary/backup PM assignments control client scope; studio-team membership controls which specialists a PM can assign. Team membership alone does not grant client access. The server checks access independently of navigation visibility.

1. Create PM/specialist accounts in the admin Team controls and configure invitations.
2. Create named Studio teams with one PM lead and its enabled specialists. Admins manage members; PMs can view their roster but cannot expand it.
3. Add a client using the client wizard: organization/owner, primary PM, setup reason. PM client assignment is independent of team membership.
4. Owner signs in, completes onboarding and company details. PM reviews the checklist and completes onboarding.
5. Create a project. Assign a published recurring product or standalone one-off agreement through Agreements.
6. Admin reviews payment/credit terms and activates the agreement, or approves a future scheduled start.
7. Client creates and submits a request under the project and selects its funding agreement when needed.
8. PM prepares the brief; client approves it; PM queues the request.
9. PM creates tasks or confirms service template suggestions and chooses specialists from their active team roster. A task can be assigned while queued.
10. PM allocates an available lane. A queued request is not active production; specialists cannot start until the lane is allocated.
11. Specialist starts work, records blockers and submits for review. Every active task must be submitted/done before the parent request automatically enters PM review.
12. PM shares a clean deliverable for client approval. Revisions return to production through the configured workflow. Delivery releases the lane.

Client boards show requests. Internal boards show tasks. Clients cannot drag cards or directly edit status. Approval and revision decisions remain explicit actions in the app. Conversation uses Slack; internal production notes and historical decisions remain with the work.

Studio team membership affects future task assignments only. Removing a specialist or archiving a team does not revoke that person's existing task assignment; transfer or end existing assignments during offboarding when needed. See [Workflow](docs/WORKFLOW.md) for what each role sees and the full feedback path.

## Products and client agreements

- Products are recurring base plans, add-ons, or standalone one-off projects. A published version is immutable; publish a new version to change catalog terms.
- One recurring base agreement may be live per client. Add-ons attach to it. One-off agreements attach to a specific project and can exist without a subscription.
- Each agreement snapshots prices, currency, services, request lanes, target turnaround, dates and renewal choices. Product edits do not reprice existing clients.
- One lane means one active request, with multiple internal specialist tasks. Starting tasks requires an active request lane. Waiting for client review/information retains the lane and pauses the target clock.
- Extra-lane add-ons bill monthly. Their price can be fixed or calculated as a percentage of the agreed base monthly equivalent; the default percentage is 25. The calculated amount is preserved in the add-on agreement.
- Annual base prices are the full annual invoice amount. Legacy unknown prices stay unknown; publish approved terms before billing. Current invoice inputs support currencies with two decimal minor units.
- Upgrades/downgrades use approved change orders with an effective date. An immediate price increase requires an issued adjustment invoice reference. Lower capacity lets current work finish while preventing new starts until capacity is available.
- Recurring capacity is checked across old unfinished recurring work as well as the new pool; ending/replacing a plan cannot bypass a downgrade limit. One-off capacity stays project-specific.
- Pauses require explicit continue/stop billing and a future resume date. The choice applies to linked active add-ons. Stop-billing skips paused billing periods instead of invoicing them later. Existing issued invoices remain obligations until explicitly settled.
- Contract duration and billing interval are independent. End dates require an explicit auto-renew/end choice. Renewal uses accepted terms, not the latest catalog version.

## One-off scope and milestones

Define the agreed project price and milestones whose amounts balance to that price before tax. Each milestone chooses acceptance, delivery, or manual readiness. A milestone may require recorded payment before production starts. Drafting/issuing an invoice does not count as payment.

Additional scope uses a client-approved change order and generates an extra milestone draft. Price reductions require a linked recorded credit. Cancellation records settlement of completed work, unpaid milestones and credits; it prevents new work. Review remaining draft/issued invoices explicitly rather than silently deleting financial history. Refunds are handled outside the platform and must be reconciled operationally.

## Invoicing

Complete studio legal name, address and payment instructions, plus client legal name, billing email and address, before issuing. Select explicit tax treatment in product/manual invoice setup. The system does not determine taxes.

Generate due drafts from Agreements/Invoices or scheduled automation. Recurring generation is deduplicated by agreement and billing period. Month-end schedules retain their original anchor day. An admin reviews each draft before issuing and emailing the PDF.

Issued invoices preserve their lines, prices and company identity. Record offline payments with references; partial payments are supported and overpayments are rejected. Credits reduce unpaid balances. Void unpaid invoices and issue corrected replacements. The app does not collect payments or verify bank transactions.

Default reminders are three days before and three/seven days after due. Edit reminder offsets in Studio settings or leave the list empty to disable them. Paid/credited/void invoices must not receive balance reminders. Billing users see only their organization's invoices.

## Integrations and release readiness

### Email

Onboard the sending domain in Cloudflare Email Service and verify DNS. Configure the `EMAIL` binding and `EMAIL_FROM` Worker secret. Set `APP_URL` to the production HTTPS origin. The free sending tier only supports verified destination addresses; general client delivery requires Workers Paid. See [Cloudflare setup](https://developers.cloudflare.com/email-service/get-started/send-emails/).

Invitations expire after 24 hours; reset links expire after 30 minutes. Tokens are single use and passwords are never emailed. Local development retains delivery previews. Production outbox payloads contain sensitive setup links and must remain private.

### Slack

Set `SLACK_BOT_TOKEN` as a Worker secret. Invite the bot to the intended channels, then configure the selected client's client/internal channel IDs and channel URL under Automation. Client alerts use client-visible request events; internal audit/task details go to internal channels. Channel mappings do not replay activity from before setup. Slack is not an approval authority in this release.

### Private R2 uploads

The studio chose to accept uploads without a malware scanner. Request/onboarding files accept JPG/JPEG, PNG, WebP, GIF, PDF, TXT, CSV, ZIP, DOCX and PPTX; they are capped at 20 MiB each and 10 per record by default. Client logos are limited to PNG, JPEG or WebP up to 2 MiB; profile images use those image types up to 5 MiB. The server checks extension, declared MIME type, file signature, size and attachment count before storage. It stores the malware_scan_skipped flag so accepted files cannot be mistaken for files that passed an antivirus scan.

R2 remains private. Downloads go through the Worker, which checks the user's workspace/request access; client access additionally requires that the PM shared the request file with the client. Files are sent as attachments with nosniff and no-store headers. Logos are displayed as images only for the authorized workspace. Do not upload passwords, access tokens or other secrets. If abuse, contractual rules or insurance requirements change, the owner can revisit scanning as a future roadmap item.

### Recovery and observability

Automation shows readiness and delivery failures. Delivery records use leases, backoff and bounded attempts. Retry failed deliveries after correcting configuration. Business records are saved independently of provider availability. External email delivery is at least once across a provider-success/database-failure boundary; use delivery history to investigate possible duplicate messages.

Before a future deployment, build and test, take a private D1 export, review append-only migrations and apply them to the intended database. Migrations 0031–0033 were applied to production on 2026-12-02 after a private export; the Worker code release is pending this GitHub push. See the [release guide](docs/PRODUCTION_RELEASES.md). The owner reports Cloudflare dashboard setup; verify the first build from this push. Real email delivery remains pending sender setup and tests.

## Configuration still required from Zellink

Approved product prices/currencies and tax treatment; legal business/billing identities; invoice payment instructions; real staff/client addresses; Slack workspace/channel mappings and bot credentials; Cloudflare email sender verification and notification-event delivery; repository access for Workers Builds; working holidays and turnaround expectations. Internal MFA and third-party access-grant policy remain operating decisions.

## Contract and publicity records

The owner confirmed **Zellink**, **Sri Lanka**, **saud.sajahan@zellinkstudio.com**, client ownership of final paid deliverables, Zellink retention of reusable tools/templates/unused concepts, and separate portfolio permission for each project. Registered address/legal registration details and governing law/courts still need confirmation. The owner will supply product service lists; do not infer them from Foundation/Growth/Scale names.

Use the [draft contract pack](legal/README.md) to complete terms, each product version's scope, IP inventory/source-file handoff and project-specific portfolio consent. Obtain legal review and both parties' signed evidence before relying on it. The app records commercial snapshots/change approvals, but does not capture signed acceptance of general legal terms, an IP transfer certificate or a portfolio-consent register. Keep those in controlled external storage until implemented. Do not mark work public merely because it is delivered or paid.

## Release checks from 2026-12-01

The latest recorded production Worker is `5d21b8fa-f66f-4875-9e49-9ebf59e8fd9c` from December 1. D1 migrations through 0033 were applied on December 2; the foreign-key check is clean. The last read-only check found zero users, organizations and requests; bootstrap remains pending. Email sender/domain and Slack credentials/mappings remain pending. Malware scanning is not part of the upload policy. See [GitHub setup](docs/GITHUB_CLOUDFLARE_DEPLOY.md) and [production releases](docs/PRODUCTION_RELEASES.md). The manual fallback is `npm run deploy:core`.

Studio team management and related workflow fixes are implemented in source after the December 1 Worker. Typecheck, all 39 tests and the production build pass. Migrations 0031–0033 are now applied to production; the Worker release is pending the GitHub build. After release, an admin must configure PM teams before those PMs can make new specialist assignments. See the [workflow guide](docs/WORKFLOW.md) and [release tracker](docs/WORKFLOW_IMPROVEMENT_TRACKER.md).
