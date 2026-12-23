# First user and login guide

There is no universal production password. A real administrator chooses their own password during one-time bootstrap. Demo previews are available only in local development. The December 21, 2026 release deployed Worker version 9e6bc064-69d8-4f41-85be-04fe4a5ab55e; migrations 0034–0037 are applied. A December 22 read-only check found zero production users; health and anonymous auth checks pass, and bootstrap remains pending. Recheck immediately before bootstrap. No D1 user editing or remote demo seeding is required. [Current release check](WORKFLOW_IMPROVEMENT_TRACKER.md#current-production-check)

For a new Cloudflare account and a separate self-hosted copy, follow the [self-hosting guide](SELF_HOSTING.md) first.

## Local evaluation with demo roles

From the repository root:

```powershell
npm ci
if (-not (Test-Path -LiteralPath .dev.vars)) {
  Copy-Item -LiteralPath .dev.vars.example -Destination .dev.vars
}
# Edit .dev.vars: replace BOOTSTRAP_SECRET with a random local value. Keep
# TURNSTILE_ENABLED=false unless TURNSTILE_SECRET is a valid widget secret.
npm run build
npm run db:migrate:local
npm run db:seed:local
npm run dev
```

Open http://127.0.0.1:5173, select **Try a demo role**, and choose an identity under **Local preview**. This preview is available in development. The six fictional identities have no shared password. Use the separate production bootstrap flow to create an administrator.

## Local first administrator without demo data

Omit `npm run db:seed:local` for an empty workspace. Migrate and start the app, then open a second PowerShell terminal in the repository root:

```powershell
.\scripts\bootstrap-local.ps1
```

The script reads `BOOTSTRAP_SECRET` from ignored `.dev.vars`, prompts for email/display name/password and posts only to `http://127.0.0.1:8787`. Its Local mode rejects non-loopback hosts. Choose a unique password of 12–128 characters; password entry and confirmation are hidden. Sign in through port 5173 after success.

Bootstrap can only be claimed once per database. On an existing local database, check its state first:

```powershell
npx wrangler d1 execute DB --local --config wrangler.local.jsonc --command "SELECT state FROM system_bootstrap WHERE id=1;"
```

If claimed, use the existing account or normal recovery flow. Do not reset the bootstrap row to bypass account controls. Keep local and production secrets/passwords different.

## First production super administrator

The production commands in this section target Zellink. For a separate studio, use the explicit config and domain in [Self-hosting](SELF_HOSTING.md#5-create-the-first-real-user); do not run these commands against `wrangler.core.jsonc`.

Read-only verification on **2026-12-21** found zero production users and bootstrap pending. Check this again immediately before bootstrap in case an administrator has completed setup since the check.

### Check the target

```powershell
npx wrangler whoami
npx wrangler d1 execute DB --remote --config wrangler.core.jsonc --command "SELECT state FROM system_bootstrap WHERE id=1; SELECT COUNT(*) AS user_count FROM app_users;"
npx wrangler secret list --config wrangler.core.jsonc
```

Confirm the intended account/database/domain. Secret listing shows names, not their values. If state is `claimed`, stop: use a known administrator or password recovery. Do not reseed a live database or delete users to reclaim setup.

### Prepare the one-time secret

The existing Zellink deployment already has `BOOTSTRAP_SECRET` and this workspace has an ignored `.secrets/production-bootstrap` file. Use the existing matching secret through approved private storage. Its value has not been printed or copied into documentation. Cloudflare does not reveal saved secret values.

For a **new deployment without a configured secret**, create a unique 32+ character cryptographically random value in your password manager. Store it in a file containing only the value at `.secrets/production-bootstrap`, and set the **same value** through the interactive prompt:

```powershell
New-Item -ItemType Directory -Path .secrets -Force | Out-Null
npx wrangler secret put BOOTSTRAP_SECRET --config wrangler.core.jsonc
```

Do not replace an existing secret unless intentionally rotating it; keep the private file in sync. Do not put the value in command arguments, shell history, chat, screenshots or Git. In the dashboard the setting is **Workers & Pages → zellink-studio → Settings → Variables and Secrets**; choose Secret, not plain text.

Set a separate `PASSWORD_PEPPER` Worker secret before deploying the password fix. Generate a random value of at least 32 bytes and keep it in a password manager. Do not reuse `BOOTSTRAP_SECRET`. Keep this secret configured after bootstrap because password sign-in and changes require it:

```powershell
npx wrangler secret put PASSWORD_PEPPER --config wrangler.core.jsonc
```

### Create the account interactively

```powershell
.\scripts\bootstrap-production.ps1 -BaseUrl https://app.zellinkstudio.com
```

The script requires an explicit verified HTTPS origin with `-BaseUrl`; the command above targets Zellink. Use your own origin for a separate studio. The script rejects HTTP, credentials in the URL, query strings and paths. Verify the domain before sending its setup secret.

The script reads the ignored secret file and sends a single HTTPS `POST` to `/api/auth/bootstrap` on that origin. It puts the setup secret in the `X-Setup-Secret` header and the account details in the request body. Redirects are disabled. The Worker validates the secret and checks that the D1 bootstrap record is pending. It creates the super admin, stores a salted password hash, records the setup in the audit log, and marks setup claimed in a single D1 batch. This command only creates the first account. It runs after the Worker and its database migrations are in place.

Enter the real admin email and display name. Choose and confirm a unique **12–128 character password**. The script stores a password hash through the API, never a reusable plaintext seed. It confirms super-admin creation; then sign in normally at the app with those credentials. There is no default password to retrieve.

After verified browser sign-in, remove setup access:

```powershell
npx wrangler secret delete BOOTSTRAP_SECRET --config wrangler.core.jsonc
Remove-Item -LiteralPath .secrets\production-bootstrap
```

Deleting the setup secret does not remove the new account. Create the next staff accounts through **Team** and invitation links. Configure real email delivery before relying on invitations/recovery. New admins see an empty studio until clients, products and agreements are created; see [User guide](USER_GUIDE.md).

## Troubleshooting

| Result | Meaning and next step |
| --- | --- |
| Secret file missing/too short | Supply the correct private file; do not guess or print its contents |
| `404 setup_unavailable` | Bootstrap secret absent on the destination Worker |
| `403 setup_unavailable` | File and deployed secret do not match; verify account/domain before intentionally rotating |
| `409 bootstrap_already_completed` | Setup already claimed; use normal login/recovery |
| `400 invalid_bootstrap_details` | Check email, display name and password length |
| `503 password_hashing_unavailable` | Set a `PASSWORD_PEPPER` Worker secret with at least 32 random bytes, then deploy again |
| `500 internal_server_error` | Use response `requestId` to inspect private Worker logs; confirm migrations. Rotating the secret does not repair a schema error |
| Demo roles absent in production | Expected; production uses real email/password accounts |
| Invitation/reset not received | Check Email Service domain/binding/sender, outbox history, destination eligibility and expiry |

Passwords cannot be recovered from their hashes. Reset links are single-use and expire after 30 minutes. Invitation links expire after 24 hours. The follow-up release requires the `ACCOUNT_MAIL_ENCRYPTION_KEY` Worker secret for real invitations and recovery mail. Check encryption readiness and the sender in **Automation**, then test delivery to an authorized recipient. If the only admin is locked out and email is unavailable, use Zellink's audited operator recovery procedure. [Email integration setup](../README.md#2-configure-integrations-and-secrets)
