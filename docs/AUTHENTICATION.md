# Authentication and access

This document describes the current Worker implementation, not a separate identity provider. For deployment and creation of the first administrator, follow [Self-hosting](SELF_HOSTING.md) and [First user setup](FIRST_USER.md).

## Passwords and bcrypt

The application does **not** generate or verify bcrypt hashes. It uses PBKDF2-HMAC-SHA-256 through the Worker's Web Crypto API. Cloudflare documents PBKDF2 support for key derivation in [Workers Web Crypto](https://developers.cloudflare.com/workers/runtime-apis/web-crypto/). The implementation is in [`worker/security.ts`](../worker/security.ts).

When a password is created or changed, the Worker:

1. Generates a fresh, cryptographically random 16-byte salt.
2. Normalizes the password to Unicode NFC and encodes it as UTF-8.
3. Derives 256 bits using PBKDF2 with SHA-256 and 600,000 iterations.
4. Stores the derived value and salt as hexadecimal, along with the iteration count, in D1's `password_credentials` table. The plaintext password is not stored there.

The first-admin and password-change endpoints require a password length from 12 to 128, with no additional letter, number, or symbol composition rule. The sign-in endpoint accepts up to 256 characters so it can verify existing credentials. The Worker accepts stored PBKDF2 iteration counts from 100,000 through 2,000,000; new passwords use the current 600,000 count.

On sign-in the Worker repeats the derivation with the stored salt and iteration count and compares the result against the stored value. An unknown email still causes a derivation with a dummy value. Passwords are not reversible, and two accounts using the same password will normally have different salts and hashes.

An existing bcrypt string cannot be pasted into this table and expected to work. Supporting bcrypt would require an explicitly implemented and tested verifier, an algorithm identifier for credentials, and a safe migration strategy that retains access to existing PBKDF2 accounts. Merely adding a bcrypt package does not migrate users. Cloudflare's Web Crypto algorithm list includes PBKDF2 but does not list bcrypt; compatibility and CPU limits for any separately chosen bcrypt implementation would need to be evaluated on the actual Worker configuration. No bcrypt migration is implemented here.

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
