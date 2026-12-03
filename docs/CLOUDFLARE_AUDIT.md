# Cloudflare integration audit and limits

## Current file-upload decision

The owner chose to remove the malware scanner. This supersedes the earlier scanner/Container recommendations later in this historical audit. The app now accepts uploads after extension, declared type, file signature, size and count checks, stores the malware_scan_skipped flag, and keeps R2 private with authorization checks on downloads. Defaults are 20 MiB per file and 10 attachments per record; avatars are capped at 5 MiB and logos at 2 MiB. There is no malware detection or quarantine.

Production D1 migrations 0031–0033 were applied on 2026-12-02 after a private export. The latest Worker source is pushed to GitHub `main`, but production still runs the Dec 1 Worker and `/api/auth/status` returns 404. A read-only check on Dec 3 found no users, organizations or requests and bootstrap `pending`; verify uploads only after the Worker deploy. Container and file-scan queue spend is no longer part of the planned design.

**Deployment update (2026-12-01):** Worker version `7535d55d-d359-4c79-b140-d331fbe35cab` is live. D1 migrations through 0030 are applied and no foreign-key violations were found. The core Worker has the D1/R2/Queue/Email bindings and the minute cron. File scanning is not deployed and uploads remain disabled. The first admin is not seeded. Current resource checks and blockers are in the table below and [the release record](DEPLOYMENT_2026-12-01.md).

Pricing was rechecked against Cloudflare's official docs on 2026-12-01. The current Observability pricing started on that date, and Cloudflare Email Service now allows free outbound email to verified destination addresses on Workers Free and Paid.
## Actual account/application findings

| Component | Evidence | Finding / next action |
| --- | --- | --- |
| Production Worker/domain | Live `/api/health` reports production; deployment version `7535d55d-d359-4c79-b140-d331fbe35cab` | Reachable; current frontend bundle is served. Anonymous Profile API request returns 401. |
| D1 | Remote migrations through 0033 applied 2026-12-02; Wrangler reports none pending | Connected and migrated. Read-only count on 2026-12-03 found zero users, organizations and requests; bootstrap is pending. Create the first admin after the Worker build. |
| R2 | `zellink-studio-files`, APAC, Standard, 0 objects/0 bytes at last check | Bucket exists. The recorded production release had uploads disabled. Current local code allows validated files without malware scanning; verify storage and download after the pending release. |
| Scanner / scan queues | Removed from current source; two production queue consumers remain attached to `zellink-studio` | One consumer is attached to `zellink-studio-file-scans` and one to its dead-letter queue. Current source has no queue handler. Check each queue backlog before removing the consumers; do not purge messages. Legacy D1 scan tables remain unused for compatibility. |
| Email | `EMAIL` binding and `ACCOUNT_MAIL_ENCRYPTION_KEY` exist; `EMAIL_FROM` is absent | Set a sender, verify an Email Service domain, and test to an authorized recipient. Delivery has not been confirmed. Free email sending is limited to verified destination addresses; arbitrary client recipients require Workers Paid. |
| Slack | `SLACK_BOT_TOKEN` absent | Bot delivery and client/internal channel routing are not configured. |
| Browser push and MFA | VAPID and MFA encryption secrets are listed on the Worker | Key configuration exists. Device push, staff enrollment and admin MFA-policy actions need a real signed-in account and remain unverified in production. |
| Cron | `*/1 * * * *` is in the deployed core config | Trigger is attached. Prior release recorded successful job runs; provider delivery still requires separate checks. |
| Observability | Worker version `5d21b8fa-f66f-4875-9e49-9ebf59e8fd9c` is deployed with structured API/job telemetry, persisted Logs and Issues detection; one live API event was observed after deploy. | Free includes 0.5 GB/day with seven-day retention; Paid includes 50 GB/cycle and 10 GB-month storage, then $0.25/GB ingestion and $0.10/GB-month storage. See [logging guide](LOGGING_AND_ANALYTICS.md) and [Cloudflare pricing](https://developers.cloudflare.com/observability/pricing/). |
| Account plan | Current Container request reports Workers Paid is required; no plan change was made in this deployment | Check Cloudflare Billing directly. This check does not establish the account's full subscription or forecast charges. |

**Verdict:** the portal Worker, D1, R2, Email binding and cron are deployed. D1 is at migration 0033, but the matching Worker source has not deployed. The marketing repo has its auth-aware button and CSP rule; the live marketing response now has the CSP header, while the portal status route still returns 404. Main follow-ups are clear the legacy queue-consumer deploy blocker after checking backlog, connect Git builds for the Worker and marketing Pages project, seed the first admin, configure email sender, and smoke-check R2 uploads after deployment.

## Historical scanner cost review (no longer a requirement)

The original plan added ClamAV in a Cloudflare Container because uploads were intended to stay quarantined until a clean scan. The owner later chose to trust files while validating filename extension, MIME type/signature, size and count. Container scheduling, virus-signature refresh and scanner health checks have therefore been removed from the active app configuration. The account's earlier entitlement-denied response no longer blocks uploads.

The previous scanner prototype used a named Container image and a Durable Object. Its scheduling notes no longer describe the current application: the scanner implementation and bindings have been removed. Historical Container cost examples below are retained only as past research; no scanner resources are needed for the current upload policy. Query-string redaction remains active in the Worker configuration as a separate logging safeguard.

## Free allowances and paid usage

USD list pricing checked against official Cloudflare docs on 2026-12-01. Quotas apply at account level and may be shared with other projects. Workers Paid starts at **$5/month**; additional product usage can be charged separately. A zone Free/Pro website plan is not the Workers plan. No plan upgrade was made in this deployment.

| Service | Free allowance / availability | Workers Paid or overage |
| --- | --- | --- |
| Workers | 100,000 requests/day; 10 ms CPU/invocation | 10 million requests/month and 30 million CPU-ms/month included; then $0.30/million requests and $0.02/million CPU-ms. [Source](https://developers.cloudflare.com/workers/platform/pricing/) |
| Static Assets | Asset storage and direct static requests are free/unlimited | This app uses `run_worker_first:["/*"]`; matching requests invoke the Worker and count against its limits. [Source](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/) |
| D1 usage | 5 million rows read/day; 100,000 rows written/day; 5 GB account storage | 25 billion reads/month, 50 million writes/month and 5 GB included; then $0.001/million reads, $1/million writes, $0.75/GB-month. [Source](https://developers.cloudflare.com/d1/platform/pricing/) |
| D1 operational limits | 500 MB/database; 50 queries/invocation; 7-day Time Travel | 10 GB/database; 1,000 queries/invocation; 30-day Time Travel. A restore is not a permanent archive. [Source](https://developers.cloudflare.com/d1/platform/limits/) |
| R2 Standard | 10 GB-month storage, 1 million Class A operations, 10 million Class B operations/month; free egress | Excess Standard storage $0.015/GB-month; Class A $4.50/million; Class B $0.36/million. These allowances do not apply to Infrequent Access storage. [Source](https://developers.cloudflare.com/r2/pricing/) |
| Queues | 10,000 operations/day; 24-hour retention | 1 million operations/month included; then $0.40/million; default retention 4 days, configurable to 14. A typical small message uses write/read/delete operations; retries add usage. [Source](https://developers.cloudflare.com/queues/platform/pricing/) |
| Email Sending | Verified destination addresses only, free | Other recipients require Paid: 3,000 emails/month included, then $0.35/1,000. Verified-destination sends remain free. Inbound routing is separate from outbound sending. [Source](https://developers.cloudflare.com/email-service/platform/pricing/) |
| Durable Objects compute | SQLite-backed objects: 100,000 requests/day and 13,000 GB-s/day | 1 million requests/month and 400,000 GB-s/month included; then $0.15/million requests and $12.50/million GB-s. [Source](https://developers.cloudflare.com/durable-objects/platform/pricing/) |
| Durable Objects SQLite | 5 million row reads/day, 100,000 writes/day, 5 GB | 25 billion reads/month, 50 million writes/month, 5 GB-month included; storage overage $0.20/GB-month; read/write overage follows the published table. [Source](https://developers.cloudflare.com/durable-objects/platform/pricing/) |
| Containers | Unavailable on Free | Paid includes 25 GiB-hours memory, 375 vCPU-minutes and 200 GB-hours disk/month. Excess: $0.0000025/GiB-second memory, $0.000020/vCPU-second and $0.00000007/GB-second disk; other network/DO/Worker charges can apply. [Source](https://developers.cloudflare.com/containers/platform/pricing/) |

### Observability pricing as of 2026-12-01

On December 1, 2026 Cloudflare moved Workers Logs, traces and several other telemetry products to shared Observability pricing. Free accounts include 0.5 GB/day ingestion with seven-day retention; ingestion stops after the daily allowance. Paid accounts include 50 GB per billing cycle and 10 GB-month storage, then $0.25/GB ingestion and $0.10/GB-month storage. Log Explorer legacy datasets are separate at $1/GB with 30-day retention. Check account-level usage and set alerts; these limits are shared across products. [Official Observability pricing](https://developers.cloudflare.com/observability/pricing/).
## Cost implications for this exact app

1. Direct unscanned uploads avoid Container compute, signature refresh and queue charges. The trade-off is that extension/type/size checks do not detect malicious files; only use this policy if that risk matches Zellink's client contracts and operating needs.
2. Minute-level cron means roughly 43,200 scheduled runs in a 30-day month. D1 work and logs count toward their relevant usage. Keep indexes and observability sampling under review.
3. All retained client files and historical versions contribute to R2 storage. Retention is not free merely because download egress is free.
4. Configure account alerts/budgets in Cloudflare and understand which limits stop requests and which produce overages. Paid is not unlimited, and a Worker spending limit is not a universal cap on all Cloudflare products.

## Repeatable read-only checks

```powershell
npx wrangler whoami
npx wrangler deployments list --name zellink-studio
npx wrangler secret list --name zellink-studio
npx wrangler d1 info DB --config wrangler.core.jsonc --json
npx wrangler d1 migrations list DB --remote --config wrangler.core.jsonc
npx wrangler r2 bucket info zellink-studio-files
Invoke-RestMethod https://app.zellinkstudio.com/api/health
```

`d1 info` is already remote; do not add an unsupported `--remote` flag. A dry-run validates bundling/binding configuration; it does not prove sender-domain verification, actual mail delivery, private R2 upload/download, or a production restore. The prior production check predates migration 0033 and the direct-upload code.
