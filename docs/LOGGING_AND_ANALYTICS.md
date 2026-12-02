# Cloudflare logs and analytics

## What the app sends

Cloudflare Observability is enabled in the local, full and production-core Wrangler configurations. The Worker persists structured logs, keeps query-string redaction enabled, turns on Workers Issues, and disables automatic invocation URL logs. Disabling invocation logs avoids copying dynamic paths such as client and request IDs into the logs; it does not disable the app's custom API telemetry.

The Worker emits these structured events:

| Event | Fields | Use |
| --- | --- | --- |
| `api_request` | `requestId`, method, registered route template, status, status class, duration in milliseconds | Find slow routes, count API traffic, compare success and error rates. The route contains placeholders such as `:requestId`, not a real object ID. |
| `request_error` | `requestId`, method, route template, error type | Match an internal error to the request ID returned in the response. Raw error messages and stacks are deliberately excluded because they can contain customer data or query details. |
| `automation_job` | job, source, status, duration in milliseconds | Review scheduled/manual job health and timing. |
| `automation_job_failed` | job, source, error type, duration in milliseconds | Find failed scheduled/manual jobs without logging user or client content. |

Logs do not include request or response bodies, cookies, authorization headers, email addresses, names, client/request IDs, Figma/Loom URLs, or free-text notes. Query-string redaction is an additional safeguard; it does not redact path segments, which is why automatic invocation URL logs are off. API request IDs are safe to share with an administrator when asking them to investigate a failed request.

The app's existing D1 audit events record business changes (for example, administrative and workflow actions). Admins can view an organization's recent audit history under its administrative settings. **Automation → Automation runs** shows the latest run status and last successful run. Those screens remain the source for who changed what; Cloudflare logs are for operational debugging and aggregate usage/performance.

## Open and search logs

### Cloudflare dashboard

1. Sign in to the Cloudflare account that owns `app.zellinkstudio.com`.
2. Open **Workers & Pages → zellink-studio → Observability → Logs**.
3. Use the time range and filters in the Logs view. Filter the structured `event` field to `api_request`, `request_error`, or `automation_job`; then group or filter by `route`, `method`, `status`, `job`, or `source` as needed.
4. Use **Query Builder** for counts, groupings, latency summaries, and saved queries. Start with counts of `api_request` grouped by `route` and `status`; use `durationMs` to find slow endpoints. Use the `requestId` from a failed API response to locate its `request_error` and matching `api_request` entries.
5. Open **Workers & Pages → zellink-studio → Issues** (or the Issues view under Observability) for grouped production exceptions and failed requests. Issues detects failures; configure an Issues automation or a monitor destination if you want email/chat notifications. No notification destination is configured by this code change.

The exact field names available to Query Builder depend on the dataset schema Cloudflare shows for this account. The `event` and fields above are emitted by the application.

### Live terminal stream

From the repository, run:

```powershell
npx wrangler tail zellink-studio --config wrangler.core.jsonc --format pretty --search api_request
```

This streams matching `console` events while the command is open; it is for short debugging sessions. Wrangler's live tail also prints the original request URL, so use it only in a private terminal and do not share its output. The persistent Workers Logs configuration disables automatic invocation records; for stored logs and time-range queries, use the dashboard.

## Cost and retention

Cloudflare changed Workers Logs to shared Observability pricing on **December 1, 2026**. The current list pricing is:

| Account plan | Included | When the included amount is reached |
| --- | --- | --- |
| Free | 0.5 GB ingestion per day; seven-day retention | Cloudflare stops ingesting new data for the rest of that UTC day; it resumes at 00:00 UTC. Existing data remains queryable until it expires. |
| Paid | 50 GB ingestion per billing cycle and 10 GB-month storage | Extra ingestion is $0.25/GB and extra storage is $0.10/GB-month. |

These are account-wide allowances shared with Workers Logs, Workers Traces, Containers logs, R2 Data Access Logs, AI Gateway logs, Issues and Cloudflare Traces. Queries, dashboards, alerts and analytics have no additional charge under this pricing. Check **Cloudflare Dashboard → Observability → Billable Usage** for actual usage and estimated charges. The legacy **Log Explorer** datasets are separate at $1/GB ingested with 30-day retention; this app uses Workers Logs, not that legacy product.

Workers Logs is included in the Workers Free and Paid plans, but that does not mean unlimited logging. Check account usage after real traffic before changing the 100% sample rate. The 100% setting ensures no API or job events are skipped while debugging. If traffic grows, reduce `head_sampling_rate` in the Wrangler `observability.logs` settings and redeploy. Avoid sampling down error investigations without first considering the impact.

Official references: [Workers Logs](https://developers.cloudflare.com/workers/observability/logs/workers-logs/) and [Observability pricing](https://developers.cloudflare.com/observability/pricing/).

## Optional PostHog product analytics

PostHog is an optional browser analytics integration. The code is inert when `VITE_POSTHOG_KEY` is blank. Even with a key configured, every user starts opted out and must enable it in **My profile**. Consent is kept per user in that browser. Users can turn it off there; no analytics SDK is downloaded before they opt in.

### Configure a deployment

1. Create a PostHog project and choose its region.
2. In the project settings, copy the **public project API key**. This is a browser key, not a secret; never paste a personal API key or private key here.
3. In Cloudflare Workers Builds, add `VITE_POSTHOG_KEY` and `VITE_POSTHOG_REGION` (`us` or `eu`) as **build environment variables** for the correct production environment. Vite embeds these values in the frontend bundle at build time. Rebuild/redeploy after changing them.
4. Keep `VITE_POSTHOG_KEY` empty for local builds or self-hosted installs that do not want PostHog. Remove the key and rebuild to disable it for everyone on that deployment.
5. In **My profile**, opt in on a test user and inspect PostHog Live Events. Turn the preference off and verify capture stops.

The allowlisted events are `workspace_page_viewed`, `client_request_submitted`, `client_onboarding_submitted`, `client_review_decided`, and `setup_checklist_actioned`. The only permitted properties are role, section, action and outcome. The app does not send user IDs, client/request IDs or titles, emails, names, notes, file names/contents, Figma/Loom links or URL paths. Autocapture, automatic page views, page-leave events, person profiles and session recording are disabled. This is a deliberate small event set; do not add event fields without reviewing the privacy impact.

### Free plan, paid plan and open-source impact

PostHog's current public pricing lists 1 million product analytics events per month and 5,000 session recordings per month on the free tier. This app keeps session recording disabled. Check PostHog's current [pricing page](https://posthog.com/pricing) before launch because included amounts and overages can change; usage can stop at the free limit. No card is needed for the free tier. Paid usage is optional and should be reviewed in the PostHog billing page before enabling additional products.

PostHog is not required to build or run Zellink. The app remains MIT licensed, and `posthog-js` is licensed under Apache-2.0/MIT terms. Installing or optionally using that client library does not change Zellink's MIT license. Self-hosting PostHog is also an option under its published license, but then the operator is responsible for its infrastructure, upgrades, backups, security and availability. See [PostHog JavaScript setup](https://posthog.com/docs/libraries/js) and [self-hosting](https://posthog.com/docs/self-host).

## PostHog pros and cons

### Benefits

- Opt-in product events can show where clients pause during onboarding, submitting a request or reviewing delivered work.
- The app has a small event/property allowlist. Names, emails, request/client IDs, filenames, file contents, comments and design links are excluded.
- It is optional: leaving the project key blank or turning consent off keeps the product working without loading the SDK for that user.
- The current free product analytics allowance is 1 million events per month. The free plan has limits and features can change; confirm pricing in the PostHog billing page before enabling it broadly.
- The browser project key is public by design. PostHog personal API keys remain private. A self-hosted PostHog instance is possible for teams that want to operate their own analytics stack.

### Costs and risks

- Analytics data still leaves Zellink and is processed by PostHog when a user opts in. Zellink must explain the purpose, choose a region, set retention and make sure its consent/legal approach fits the clients it serves.
- A privacy-safe event can become identifying when combined with outside data. Keep the allowlist small and do not add account IDs or raw URLs casually.
- Free limits are not a permanent promise. Paid usage, retention, project count and other products can add charges; set a billing limit and review current pricing.
- Optional analytics means less complete data: users who decline consent are not measured. Do not use PostHog counts as billing, contract, delivery or staffing records.
- Self-hosting adds maintenance, patching, backups and security work. It is only a good trade if control is worth operating another production service.

Current PostHog plan details are on its [pricing page](https://posthog.com/pricing). PostHog's [privacy guidance](https://posthog.com/docs/privacy) explains configuration choices but says the operator remains responsible for deciding what data to collect and how to communicate it.
