# Production deployment — 2026-11-29

The new release is deployed at **https://app.zellinkstudio.com**.

- Worker version: `7e334d04-69b9-4e93-8af5-00d91c5b1c82`.
- Configuration: `wrangler.core.jsonc`; repeat deployment with `npm run deploy:core`.
- A private pre-deployment D1 export was saved under ignored `.secrets/`; no backup credentials belong in documentation.
- Migrations 0012–0018 applied successfully; no migrations remain pending. Remote foreign-key check returned no violations.
- Production mode is enabled; uploads remain explicitly disabled.
- D1, private R2, scan queues, minute cron, static assets and the Email binding are deployed. The bootstrap secret was preserved.
- No demo users or real administrator were seeded. Bootstrap remains pending and the production user count is zero.

## Scanner and notification limits

Cloudflare still rejects Container access and reports Workers Paid required. The core configuration omits Container/Scanner Durable Object resources. The full scanner configuration remains in `wrangler.jsonc` for a future rollout after the account and Docker requirements are satisfied. No plan upgrade was purchased. Keep uploads disabled until actual malware scanning is validated.

The Email binding alone does not enable delivery: `EMAIL_FROM`, sender-domain verification and authorized recipient testing remain necessary. Slack still needs its bot secret and channel mappings. Email password recovery cannot be relied on until delivery is configured. Admin temporary-password resets do not depend on email.

## Verified checks

- TypeScript, all 25 integration tests and the frontend build passed before deployment.
- Core Worker configuration dry run passed; live deployment completed with custom-domain, cron and queue triggers.
- Public `/api/health` reports `ok:true`, `mode:production`, `fileUploadsEnabled:false`.
- Anonymous session response works; `/api/profile` denies unauthenticated access.
- Demo login and development mail-preview endpoints return 404 in production.
- `/app/profile`, `/forgot-password` and `/accept-invitation` serve the exact current built frontend.
- Live logo/favicon bytes match the local assets.
- The private local setup secret is accepted by the live bootstrap endpoint; an empty-details probe returns validation failure without creating an account.

These checks did not create a user, change a password, send an email/Slack message or validate a live scanner. Authenticated production workflow review follows the first administrator's setup. The initial Python HTTP client received a Cloudflare browser-integrity rejection; verification succeeded with a standard browser User-Agent without changing security settings.

## Create the first user

Do **not** manually insert/edit users in D1 or run the local demo seed remotely. From the repository root in PowerShell:

```powershell
.\scripts\bootstrap-production.ps1 -BaseUrl https://app.zellinkstudio.com
```

Enter your chosen email, display name and a unique 12–128 character password at the prompts. The script reads the existing ignored setup-secret file and creates the first super administrator through the API. It does not display that secret. Then sign in normally and remove the one-time secret after verifying access, following [First user guide](FIRST_USER.md).

Password controls already exist: **Profile → Change password**; **Forgot password** for emailed reset links once email works; **Team → Reset password** for an authorized admin to issue a temporary password and require a new one at next sign-in.
