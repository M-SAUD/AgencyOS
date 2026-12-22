# GitHub to Cloudflare deploy setup

**Priority: High. Status checked December 22, 2026: direct Wrangler deployment is current; Git-triggered Workers Builds remains unverified.** Production runs Worker version `9e6bc064-69d8-4f41-85be-04fe4a5ab55e`; health and signed-out auth probes pass. The [workflow tracker](WORKFLOW_IMPROVEMENT_TRACKER.md#current-production-check) records the current release, migrations and remaining checks. The setup steps below remain the procedure for connecting the existing Worker to GitHub; verify the current repository state and Cloudflare project before changing the connection.

Cloudflare's official guides: [Workers Builds](https://developers.cloudflare.com/workers/ci-cd/builds/), [GitHub integration](https://developers.cloudflare.com/workers/ci-cd/builds/git-integration/github-integration/) and [Build configuration](https://developers.cloudflare.com/workers/ci-cd/builds/configuration/).

## Connect the existing Worker

1. Sign in to GitHub with an account that can write to the intended Zellink repository. Ask the owner to grant access if needed. Do not push this project to an unrelated personal repository.
2. Review the worktree and commit only the files approved for release. Keep .dev.vars, .secrets, D1 exports, passwords, API tokens and private files out of Git.
3. Sign in to the Cloudflare account for app.zellinkstudio.com.
4. Open Workers & Pages, select the existing zellink-studio Worker, then **Settings → Builds → Connect**.
5. Authorize the Cloudflare GitHub App for the Zellink repository and select the team's protected production branch.
6. Set the root directory to the repository root and use these build settings:

    Build command: npm ci && npm run typecheck && npm test && npm run build
    Deploy command: npx wrangler deploy --config wrangler.core.jsonc
    Node version: 22.23.4

7. Leave preview builds disabled until an isolated preview Worker, D1 database and R2 bucket are configured. Do not expose production secrets/data to pull-request previews.
8. Start with the reviewed production commit. Confirm the build log has the expected branch/commit, typecheck, tests, build and successful Worker deploy.

Runtime secrets stay in Cloudflare's Worker secret store. Vite variables such as PostHog project key/region are build-time variables and are embedded in frontend assets. Do not put secrets into GitHub build settings unless the setting is truly build-only and secret.

### Why connect the repo

Git-based deployment gives each release a visible commit and build record, removes manual file uploads, and can be guarded with protected branches and required checks. It also means a production-branch push can deploy immediately. A bad commit will ship quickly if branch reviews/checks are not required. Workers Builds settings live in Cloudflare; review them alongside the Wrangler config. A successful Worker build does not prove migrations, email, file handling or role access are correct.

The `wrangler deploy` command from a trusted local checkout remains a quick emergency route and lets an operator choose the exact commit. It relies on that operator's local credentials and can deploy uncommitted or wrong-branch code by mistake. Use protected Git-based builds for normal releases; keep direct Wrangler deploys documented for recovery. Neither method should run schema migrations on every code push.

## D1 migrations and release order

Production D1 migrations through 0033 were applied on 2026-12-02 after a private export. Wrangler reports no pending migrations. The latest Worker source is pushed, but its deployment is not yet confirmed. Migration 0033 adds the explicit malware_scan_skipped flag and accepts previous pending uploads under the approved no-scanner policy.

Cloudflare Workers Builds deploys the Worker; this repository intentionally does not apply D1 migrations as part of every Git build. Read the [production release and migration guide](PRODUCTION_RELEASES.md) before each schema release.

## Marketing site Pages build

The marketing site source is in `M-SAUD/zellinksite` on `main`. Its auth-aware header and `public/_headers` CSP rule are pushed in commit `f52d53c`. Local `npm run check` passes with no diagnostics, and `npm run build` generates 42 pages in `dist`. A live HEAD request currently includes the CSP rule and permits connections to `https://app.zellinkstudio.com`. The live portal status endpoint still returns 404 until the Worker release is deployed.

The Cloudflare Pages project list has no Zellink project connected to Git. Connect the repository in **Workers & Pages → Create application → Pages → Connect to Git**. Use the repository root, `main`, build command `npm run build`, and output directory `dist`. Cloudflare says a Direct Upload Pages project cannot be converted to Git integration; a new Git-connected project is required. Before adding `zellinkstudio.com` to a new project, identify which current project or host serves the domain, preview the new `.pages.dev` build, then make the domain change to avoid interrupting the live site. See [Pages Git integration](https://developers.cloudflare.com/pages/configuration/git-integration/) and [the Direct Upload limitation](https://developers.cloudflare.com/pages/get-started/direct-upload/).

After the Worker and Pages releases are live, verify the portal button with one browser profile: signed out should show **Client login**; signing into the portal and returning to the marketing tab should show **Dashboard**; signing out again should restore **Client login**. Block `/api/auth/status` in DevTools and reload to confirm it stays on the safe **Client login** fallback.

Before a live migration, create a private D1 export and check the pending migrations:

    New-Item -ItemType Directory -Path .secrets -Force | Out-Null
    $backupStamp = Get-Date -Format 'yyyyMMdd-HHmmss'
    $backupPath = ".secrets/predeploy-$backupStamp.sql"
    npx wrangler d1 export DB --remote --config wrangler.core.jsonc --output $backupPath
    if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $backupPath)) { throw 'D1 backup export failed.' }
    npx wrangler d1 migrations list DB --remote --config wrangler.core.jsonc

After reviewing the export, apply approved migrations explicitly:

    npx wrangler d1 migrations apply DB --remote --config wrangler.core.jsonc

Then deploy the compatible Worker commit. Do not put the private export into GitHub. Worker rollback does not reverse D1. Use a forward migration when a schema change has already been applied. Apply migrations in production only when the expected database and pending file list have been verified.

## Verify each release

- Cloudflare build history identifies the reviewed commit and completes successfully.
- https://app.zellinkstudio.com/api/health returns production mode and upload setting.
- The frontend is from the expected build.
- D1 lists no unexpected pending migrations; foreign-key check is clean.
- Sign-in and permissions work for a client, PM, specialist and admin.
- For a schema change, verify the specific records and transitions it affects.
- For uploads, verify file extension/type, size, count limit, private download authorization and the malware_scan_skipped indicator using safe sample files.
- For email, verify the sender and an authorized test recipient before sending to clients.

Until the Git connection and first Git-based release are verified, the manual fallback is npm run deploy:core after the separate migration and release review.
