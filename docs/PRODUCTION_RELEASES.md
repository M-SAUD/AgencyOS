# Production releases and live D1 migrations

## What a repository push does

The owner reports Workers Builds dashboard setup is complete; this push to `main` will verify the connection. If the build does not appear in Cloudflare, finish the steps in [the GitHub connection guide](GITHUB_CLOUDFLARE_DEPLOY.md). After connection, pushes to the configured production branch trigger the build and deploy commands. Protect that branch and run typecheck, tests and the production build before deployment. Do not enable preview builds until a separate preview Worker, database and bucket exist.

### Advantages of Git-based Cloudflare deploys

- Each release is tied to a reviewed commit and has a repeatable build log.
- Fewer manual upload steps and fewer chances to deploy the wrong local folder.
- Build status is visible in Cloudflare and GitHub.
- Branch protection can require a review and successful checks before production commits land.

### Trade-offs

- A production-branch push can publish immediately. Without branch rules and review, a mistake also ships immediately.
- Cloudflareâ€™s build settings live in the Cloudflare project and must be maintained with the repoâ€™s Wrangler configuration.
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

Wrangler records applied migration names in D1â€™s migration table and applies outstanding migration files in order. Cloudflare documents that a failed migration is rolled back and a successful migration remains recorded. In a non-interactive CI environment, the prompt is skipped, so use a separate approved migration action rather than adding it to every push.

Cloudflare references: [D1 migrations](https://developers.cloudflare.com/d1/reference/migrations/), [Wrangler D1 commands](https://developers.cloudflare.com/workers/wrangler/commands/d1/) and [D1 Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/).

## Rollback and compatibility

- Rolling back Worker code does not roll back D1 schema changes. Keep schema changes backward-compatible with the old Worker until the new release is verified.
- If a schema change has already shipped, prefer a forward-fix migration. Do not edit or reuse an applied migration file.
- Use point-in-time restore only after pausing writes and reviewing the data loss window; restore replaces later writes. For most application mistakes, write a correcting migration or script.
- Use an expand-and-contract change for destructive work: add new columns/tables, deploy dual-compatible code, backfill, switch reads/writes, wait for a verified release, then remove old schema in a later migration.

## Current release state

Production D1 migrations through 0033 were applied on 2026-12-02 after a private export; Worker source commit `96cff93` is pushed, but no matching Worker release is confirmed. Wrangler reports no pending migrations. A read-only check on 2026-12-03 found zero users, organizations and requests and bootstrap `pending`. The first admin and email sender setup remain pending. See the [deployment tracker](../IMPLEMENTATION_TRACKER.md) and [GitHub connection steps](GITHUB_CLOUDFLARE_DEPLOY.md).
