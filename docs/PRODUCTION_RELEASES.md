# Production releases and live D1 migrations

## What a repository push does

Status checked December 22, 2026: the latest production release used direct Wrangler deployment; the Git-triggered Workers Builds path remains unverified. The current version and live health checks are recorded in the [workflow tracker](WORKFLOW_IMPROVEMENT_TRACKER.md#current-production-check). After confirming the configured branch and build settings, a push to that branch should run the build and deploy commands. Protect the branch and require typecheck, tests and the production build before deployment. Do not enable preview builds until a separate preview Worker, database and bucket exist.

### Advantages of Git-based Cloudflare deploys

- Each release is tied to a reviewed commit and has a repeatable build log.
- Fewer manual upload steps and fewer chances to deploy the wrong local folder.
- Build status is visible in Cloudflare and GitHub.
- Branch protection can require a review and successful checks before production commits land.

### Trade-offs

- A production-branch push can publish immediately. Without branch rules and review, a mistake also ships immediately.
- Cloudflare’s build settings live in the Cloudflare project and must be maintained with the repo’s Wrangler configuration.
- A successful code build does not prove that D1 migrations, email, R2 or scheduled integrations are ready.
- Secret values remain in Cloudflare. Build-time Vite variables are separate from runtime Worker secrets.
- D1 migrations are intentionally not run by the current deploy command; they remain a reviewed release step.

See [Cloudflare Workers Builds](https://developers.cloudflare.com/workers/ci-cd/builds/) and [build configuration](https://developers.cloudflare.com/workers/ci-cd/builds/configuration/).

### Direct Wrangler deploy vs Git-triggered deploy

| Method | Advantages | Trade-offs |
| --- | --- | --- |
| Direct `wrangler deploy` from a trusted local checkout | Fast emergency releases; operator can choose the exact commit and run a migration/release checklist immediately before deploying. | Depends on a person having the right account and local secrets; easier to deploy uncommitted or wrong-branch code; release evidence and approvals are easier to miss. |
| Push reviewed commit to a protected branch with Workers Builds connected | Repeatable build from Git, visible commit/build record, less manual asset handling, and branch rules can require review/checks. | A push to the production branch can ship immediately; setup and Cloudflare build settings need maintenance; Git deploy does not run or verify D1 migrations or external services. |

For this repo, keep Wrangler as an emergency/recovery path and use the protected Git branch for normal releases after it is connected. Neither path should apply D1 migrations automatically on every push.

## Safe migration sequence while clients are using the app

1. Create a release branch and review the numbered SQL migration. Prefer additive changes that old and new Worker versions can both tolerate.
2. Run the checks on a disposable/local D1 database. Review foreign keys, triggers, indexes and whether any backfill can lock or rewrite a large table.
3. Make a private production D1 export and check the pending migration list. Cloudflare D1 Time Travel is also available, but restore replaces current database state and is not an ordinary rollback button.
4. Apply the approved migration to the named production database using Wrangler. For this repository the command is: `npx wrangler d1 migrations apply DB --remote --config wrangler.core.jsonc`.
5. Deploy the matching Worker/frontend commit and verify health, the applied migration list, foreign-key checks and key role-based flows.
6. Record the commit, migration number, backup location, checks and known limitations in a dated deployment note.

Wrangler records applied migration names in D1’s migration table and applies outstanding migration files in order. Cloudflare documents that a failed migration is rolled back and a successful migration remains recorded. In a non-interactive CI environment, the prompt is skipped, so use a separate approved migration action rather than adding it to every push.

Cloudflare references: [D1 migrations](https://developers.cloudflare.com/d1/reference/migrations/), [Wrangler D1 commands](https://developers.cloudflare.com/workers/wrangler/commands/d1/) and [D1 Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/).

## Rollback and compatibility

- Rolling back Worker code does not roll back D1 schema changes. Keep schema changes backward-compatible with the old Worker until the new release is verified.
- If a schema change has already shipped, prefer a forward-fix migration. Do not edit or reuse an applied migration file.
- Use point-in-time restore only after pausing writes and reviewing the data loss window; restore replaces later writes. For most application mistakes, write a correcting migration or script.
- Use an expand-and-contract change for destructive work: add new columns/tables, deploy dual-compatible code, backfill, switch reads/writes, wait for a verified release, then remove old schema in a later migration.

## Current release state

Verified December 21, 2026, after production release:

- Worker version 9e6bc064-69d8-4f41-85be-04fe4a5ab55e is deployed to app.zellinkstudio.com with the existing scheduled trigger.
- The deployed update passed typecheck, 9 test files / 80 tests, production build and Wrangler dry run.
- A private D1 export was saved at .secrets/pre-workflow-2026-12-21.sql before applying migrations 0034–0037. Wrangler reports no pending migrations; a query found all new tables and PRAGMA foreign_key_check returned no rows.
- GET /api/health and anonymous GET /api/auth/status return 200. The unauthenticated /api/admin/studio-setup route returns 401 (the earlier 500 is resolved); the unauthenticated admin leads route returns 403. GET /api/marketing/config returns 200 for the configured marketing-site origin and reports `resourceCatalogReady:false`, `deliveryReady:false` and `marketingSignupReady:false` because the public catalog returns 404 and Brevo settings are absent.
- First-admin bootstrap is still pending. The last pre-release check found zero application users, and no account was created during release. Authenticated role and physical-device checks remain pending.
- The December 21 Pages project list found no Zellink marketing-site project; the current Worker secret-name list has no Brevo API/webhook secret. Pages, Brevo DNS/sender/list setup and recipient email delivery remain unverified. Git-triggered Workers Builds were not used or verified.
