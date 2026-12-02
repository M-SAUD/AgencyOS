# Zellink Studio roadmap

This roadmap separates work that blocks a usable release from later product improvements. Dates remain open until the owner confirms a release window and the repository is connected to Cloudflare.

## Now: finish the next production release

1. Verify the Cloudflare Workers Builds configuration by confirming this `main` push triggers a build and deploy.
2. D1 migrations 0031–0033 are applied to production; confirm the deployed Worker uses the matching schema.
3. Create and verify the first production admin using the one-time bootstrap flow.
4. Set up Cloudflare Email Service: sender domain, DNS, EMAIL_FROM, and delivery testing.
5. Implement the approved email/browser-push notification matrix in NOTIFICATIONS.md.
6. Verify private R2 upload, authorized sharing, downloads, file limits and validation with safe sample files. Uploads are intentionally not malware-scanned.

## Next: smooth daily operations

- Add an owner-facing integration readiness page showing email, Git deployment, browser push, PostHog opt-in and scheduled job status.
- Add email notification settings and a test-delivery action after the default recipient policy has been implemented.
- Add a self-serve client onboarding checklist editor for admins with item assignment to Client or Studio, progress, overdue reminders and a clear completion state.
- Add file replacement, archive/delete rules and a storage cleanup report. Keep files private and use a documented retention period.
- Complete signed terms, IP-transfer evidence and per-project portfolio consent records before relying on contracts through the app.

## Later: scale and reporting

- Build an export/retention workflow for clients and closed workspaces, with audit history and restore checks.
- Add capacity forecasting, task aging and PM workload reports.
- Evaluate approval gates for production deploys and isolated Cloudflare preview environments with separate D1 and R2 data.
- Revisit malware scanning only if customer contracts, insurance, compliance or upload abuse justify the cost and operational work.
- Revisit PostHog only if opt-in product events answer specific onboarding or usability questions. Keep the app functional when analytics are disabled.

## Release gates

- Typecheck, test suite, build and Wrangler dry run pass on the exact commit.
- Every new D1 migration is reviewed, backed up and applied to the intended database before code begins requiring its schema.
- The deployed commit, current migration number, first-admin status, email delivery check and upload policy are recorded in the deployment note.
- The production app passes role-based smoke checks for client, PM, specialist and admin without loading demo accounts.
