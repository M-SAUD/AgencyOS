# Authentication and access

This document describes the current Worker implementation, not a separate identity provider. For deployment and creation of the first administrator, follow [Self-hosting](SELF_HOSTING.md) and [First user setup](FIRST_USER.md).

## Passwords and bcrypt

The application does **not** generate or verify bcrypt hashes. It uses PBKDF2-HMAC-SHA-256 through the Worker's Web Crypto API. Cloudflare's Worker runtime rejects a PBKDF2 call above 100,000 iterations; the [Cloudflare `workerd` issue](https://github.com/cloudflare/workerd/issues/1346) documents the limit. The implementation is in [`worker/security.ts`](../worker/security.ts).

When a password is created or changed, the Worker:

1. Generates a fresh, cryptographically random 16-byte salt.
2. Normalizes the password to Unicode NFC and encodes it as UTF-8.
3. Computes HMAC-SHA-256 of the password using the deployment's `PASSWORD_PEPPER` Worker secret.
4. Derives 256 bits from that value using PBKDF2-HMAC-SHA-256 with 100,000 iterations, the maximum supported by Workers.
5. Stores the version marker, derived value and salt in D1's `password_credentials` table. The pepper and plaintext password are not stored there.

The first-admin and password-change endpoints require 12–128 characters, without a letter, number or symbol composition rule. Sign-in accepts up to 256 characters. The `PASSWORD_PEPPER` must be a separate random secret of at least 32 bytes. Keep it in Worker Secrets, never D1, source control, shell history or chat. Keep it unchanged: replacing it makes peppered credentials unverifiable unless users reset their passwords. The local equivalent belongs in the ignored `.dev.vars` file.

On sign-in the Worker repeats the derivation with the stored salt, configured pepper and 100,000 iterations and compares the result against the stored value. The `pbkdf2-p1$` prefix identifies this peppered format. An unknown email still causes a derivation with a dummy value. Passwords are not reversible, and two accounts using the same password will normally have different salts and hashes.

This work factor is below the [OWASP Password Storage recommendation](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html) of 600,000 PBKDF2-HMAC-SHA-256 iterations because Workers rejects larger single-call values. The separate Worker secret protects stored hashes from a database-only compromise; it does not protect against an attacker who also obtains the Worker secret. On the Workers Free plan, verify the deployed bootstrap and sign-in with Worker CPU metrics because each request has a 10 ms CPU budget. Older unprefixed PBKDF2 credentials above 100,000 iterations cannot be verified by Cloudflare Workers.

An existing bcrypt string cannot be pasted into this table and expected to work. There is no bcrypt verifier or bcrypt migration. The app uses its versioned, peppered PBKDF2 format instead.

## First administrator and other accounts

Each deployment needs its own D1 database and bootstrap secret. After applying migrations, the one-time bootstrap endpoint accepts the secret and administrator details, creates the super-admin and password credential, and claims the bootstrap record in a database batch. The bootstrap endpoint cannot be reused after the record is claimed. The production script prompts for the password; see [First user setup](FIRST_USER.md) for the exact steps and secret cleanup.

Administrators create staff and client accounts from the app. Depending on the flow, a user receives an invitation or a temporary password and is required to change it. Invitation and recovery tokens are random, stored as hashes, expire, and are consumed once. Successful redemption updates the password and revokes existing sessions. Recovery requests deliberately return a generic success response for valid email input, including when the account does not exist. Email delivery requires the configured mail service and account-mail encryption key.

## Sign-in and sessions

1. The client sends email, password, and, when enabled, a Turnstile token to `/api/auth/login`.
2. The Worker normalizes the email, checks rate limits, verifies the password, and checks an enrolled staff MFA factor where applicable.
3. The Worker generates a random session token. It stores a SHA-256 hash of that token, the user ID, and expiry in D1; the browser receives the raw token in an HttpOnly, SameSite=Lax cookie.
4. On subsequent requests the Worker hashes the cookie and looks up an unexpired, non-revoked session belonging to an enabled user. Sessions last 12 hours. `SESSION_COOKIE_STEM` configures the stable, nonsecret cookie name; Zellink uses `zellink_session` and the neutral self-host example uses `agencyos_session`. Production adds the `__Host-` prefix and `Secure`; local development uses the stem without that prefix for HTTP localhost. Keep the stem unchanged across deployments or existing browser sessions will need to sign in again.
5. Logging out revokes the current session. Password changes revoke existing sessions and create a fresh one; a recovery-token redemption revokes existing sessions. Account suspension also revokes access.

Staff MFA uses an authenticator or recovery code when enrolled and requires the configured MFA encryption key. The implementation and administrative controls live in [`worker/auth.ts`](../worker/auth.ts) and [`worker/mfa.ts`](../worker/mfa.ts). Turnstile and MFA require their own deployment configuration; setting up the first account alone does not configure those integrations.

## Authorization after sign-in

Authentication identifies the user; Worker authorization decides what they can access. Admins have studio-level access. Client owners and members are scoped through organization membership and member permissions. PMs need an active assignment to the client. Specialists need active task assignments, and request access is checked against the assigned request. Individual endpoints apply additional action and transition checks. The main organization and request checks are in [`worker/authorization.ts`](../worker/authorization.ts).

Browser navigation and hidden buttons are not the security boundary. Mutating API requests also have origin checks in [`worker/index.ts`](../worker/index.ts); role, resource and workflow checks still run on the Worker. Local demo-role sign-in is limited to development mode and seeded demo accounts and is not a production authentication method.
