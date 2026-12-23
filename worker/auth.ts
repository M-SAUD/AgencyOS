import { Hono, type Context, type Next } from "hono";
import { z } from "zod";
import type { Actor, AppEnv, GlobalRole } from "./types";
import { isAdminRole } from "./types";
import { allowAuthAttempt } from "./auth-attempts";
import { verifyTurnstile } from "./turnstile";
import { marketingSiteOrigin } from "./studio-identity";
import { consumeStaffFactor, encodeAuthenticatorSecret, generateRecoveryCodes, matchAuthenticatorStep, mfaConfigured, sealAuthenticatorSecret, type StaffFactor } from "./mfa";
import {
  clearSessionCookie,
  constantTimeEqual,
  hashPassword,
  normalizeEmail,
  newId,
  PASSWORD_ITERATIONS,
  randomToken,
  readCookie,
  sessionCookie,
  sessionCookieName,
  sha256,
  verifyPassword,
} from "./security";

const authRouter = new Hono<AppEnv>();
const SESSION_SQL = `
  SELECT s.id AS session_id, s.token_hash, u.id, u.email, u.display_name, u.global_role, u.must_change_password, u.job_title, u.avatar_key
  FROM auth_sessions s
  JOIN app_users u ON u.id = s.user_id
  WHERE s.token_hash = ? AND s.revoked_at IS NULL AND s.expires_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
    AND u.disabled_at IS NULL
`;

interface SessionRow {
  session_id: string;
  token_hash: string;
  id: string;
  email: string;
  display_name: string;
  global_role: GlobalRole;
  must_change_password: number;
  job_title?: string;
  avatar_key?: string | null;
}

interface CredentialRow extends SessionRow {
  password_hash: string;
  password_salt: string;
  iterations: number;
  disabled_at: string | null;
}

const loginSchema = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(1).max(256),
  factorCode: z.string().trim().max(32).optional(),
  turnstileToken: z.string().max(2048).optional(),
});
const bootstrapSchema = z.object({
  email: z.string().trim().email().max(254),
  displayName: z.string().trim().min(1).max(120),
  password: z.string().min(12).max(128),
});
const changePasswordSchema = z.object({
  currentPassword: z.string().max(256).optional(),
  newPassword: z.string().min(12).max(128),
});

authRouter.get("/config", (c) =>
  c.json({
    turnstileEnabled: c.env.APP_MODE !== "test" && c.env.TURNSTILE_ENABLED === "true",
    turnstileSiteKey: c.env.APP_MODE === "test" ? "" : c.env.TURNSTILE_SITE_KEY ?? "",
  }),
);

authRouter.get("/status", (c) => {
  const origin = c.req.header("Origin");
  const allowedOrigin = marketingSiteOrigin(c.env);
  if (origin && origin !== allowedOrigin) return c.json({ error: "origin_not_allowed" }, 403);
  c.header("Cache-Control", "no-store");
  c.header("Vary", "Origin");
  if (origin) {
    c.header("Access-Control-Allow-Origin", allowedOrigin);
    c.header("Access-Control-Allow-Credentials", "true");
  }
  return c.json({ authenticated: Boolean(c.get("actor")) });
});

export async function loadActor(c: Context<AppEnv>, next: Next) {
  const token = readCookie(c.req.raw, sessionCookieName(c.env.APP_MODE, c.env.SESSION_COOKIE_STEM));
  if (token) {
    const tokenHash = await sha256(token);
    const row = await c.env.DB.prepare(SESSION_SQL).bind(tokenHash).first<SessionRow>();
    if (row) {
      c.set("actor", actorFromRow(row));
      c.set("sessionHash", tokenHash);
      c.set("sessionId", row.session_id);
    }
  }
  await next();
}

export async function enforcePasswordChange(c: Context<AppEnv>, next: Next) {
  const actor = c.get("actor");
  const path = new URL(c.req.url).pathname;
  const allowed = ["/api/branding", "/api/auth/session", "/api/auth/config", "/api/auth/status", "/api/auth/logout", "/api/auth/change-password", "/api/auth/accept-token", "/api/auth/request-reset"];
  if (actor?.mustChangePassword && !allowed.includes(path)) {
    return c.json({ error: "password_change_required" }, 403);
  }
  await next();
}

authRouter.post("/login", async (c) => {
  const parsed = loginSchema.safeParse(await c.req.json().catch(() => undefined));
  if (!parsed.success) return c.json({ error: "invalid_credentials" }, 400);

  const turnstile = await verifyTurnstile(
    c.env,
    c.req.raw,
    parsed.data.turnstileToken,
    "login",
  );
  if (turnstile === "unavailable") return c.json({ error: "turnstile_unavailable" }, 503);
  if (turnstile === "invalid") return c.json({ error: "turnstile_rejected" }, 403);

  const email = normalizeEmail(parsed.data.email);
  const bucketHashes = await loginBucketHashes(email, c.req.raw);
  if (await isRateLimited(c.env.DB, bucketHashes)) return c.json({ error: "invalid_credentials" }, 429);

  const row = await c.env.DB.prepare(`
    SELECT u.id, u.email, u.display_name, u.global_role, u.must_change_password, u.job_title, u.avatar_key, u.disabled_at,
           p.password_hash, p.password_salt, p.iterations
    FROM app_users u JOIN password_credentials p ON p.user_id = u.id
    WHERE u.email = ? COLLATE NOCASE
  `).bind(email).first<CredentialRow>();

  // Run the same work for an unknown email to avoid making account discovery cheap.
  const matches = row
    ? await verifyPassword(parsed.data.password, row.password_salt, row.password_hash, row.iterations, c.env.PASSWORD_PEPPER)
    : await verifyPassword(parsed.data.password, "00000000000000000000000000000000", "pbkdf2-p1$0000000000000000000000000000000000000000000000000000000000000000", PASSWORD_ITERATIONS, c.env.PASSWORD_PEPPER);
  if (!row || !matches || row.disabled_at) {
    await recordLoginFailure(c.env.DB, bucketHashes);
    return c.json({ error: "invalid_credentials" }, 401);
  }

  const factor = await activeStaffFactor(c.env.DB, row.id);
  if (factor) {
    if (!parsed.data.factorCode) return c.json({ error: "mfa_required" }, 401);
    if (!(await allowAuthAttempt(c.env, "mfa-login", row.id, 10)))
      return c.json({ error: "mfa_rate_limited" }, 429);
    if (!(await consumeStaffFactor(c.env, row.id, factor, parsed.data.factorCode)))
      return c.json({ error: "invalid_mfa_code" }, 401);
  }

  const rawToken = randomToken();
  const tokenHash = await sha256(rawToken);
  const sessionId = newId();
  const session = await c.env.DB.prepare(`
    INSERT INTO auth_sessions (id, user_id, token_hash, expires_at)
    SELECT ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '+12 hours')
    WHERE EXISTS(SELECT 1 FROM password_credentials p JOIN app_users u ON p.user_id=u.id
      WHERE p.user_id=? AND p.password_hash=? AND u.disabled_at IS NULL)
    AND (SELECT generation FROM staff_mfa WHERE user_id=? AND verified_at IS NOT NULL AND ${staffMfaEnabled}) IS ?
  `).bind(sessionId, row.id, tokenHash, row.id, row.password_hash, row.id, factor?.generation ?? null).run();
  if (session.meta.changes !== 1) return c.json({ error: "sign_in_state_changed" }, 409);
  await c.env.DB.prepare(`
    UPDATE auth_rate_limit_buckets SET failures = 0, blocked_until = NULL,
      updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
    WHERE bucket_hash = ?
  `).bind(bucketHashes[0]).run();

  c.header("Set-Cookie", sessionCookie(rawToken, c.env.APP_MODE, c.env.SESSION_COOKIE_STEM));
  c.header("Cache-Control", "no-store");
  return c.json({ authenticated: true, actor: actorFromRow(row) });
});

authRouter.post("/bootstrap", async (c) => {
  const expectedSecret = c.env.BOOTSTRAP_SECRET;
  const suppliedSecret = c.req.header("X-Setup-Secret") ?? "";
  if (!expectedSecret || !constantTimeEqual(expectedSecret, suppliedSecret)) {
    return c.json({ error: "setup_unavailable" }, expectedSecret ? 403 : 404);
  }
  if (new TextEncoder().encode(c.env.PASSWORD_PEPPER ?? "").byteLength < 32) {
    return c.json({ error: "password_hashing_unavailable" }, 503);
  }
  const parsed = bootstrapSchema.safeParse(await c.req.json().catch(() => undefined));
  if (!parsed.success) return c.json({ error: "invalid_bootstrap_details", details: parsed.error.flatten() }, 400);

  const state = await c.env.DB.prepare("SELECT state FROM system_bootstrap WHERE id = 1").first<{ state: string }>();
  if (!state || state.state !== "pending") return c.json({ error: "bootstrap_already_completed" }, 409);

  const userId = newId();
  const sessionId = newId();
  const rawToken = randomToken();
  const tokenHash = await sha256(rawToken);
  const credential = await hashPassword(parsed.data.password, c.env.PASSWORD_PEPPER ?? "");
  const results = await c.env.DB.batch([
    c.env.DB.prepare(`INSERT INTO app_users (id, email, display_name, global_role)
      SELECT ?, ?, ?, 'super_admin' WHERE EXISTS (SELECT 1 FROM system_bootstrap WHERE id = 1 AND state = 'pending')`)
      .bind(userId, normalizeEmail(parsed.data.email), parsed.data.displayName.trim()),
    c.env.DB.prepare(`UPDATE system_bootstrap SET state = 'claimed', user_id = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
      WHERE id = 1 AND state = 'pending' AND EXISTS (SELECT 1 FROM app_users WHERE id = ?)`)
      .bind(userId, userId),
    c.env.DB.prepare(`INSERT INTO password_credentials (user_id, password_hash, password_salt, iterations)
      SELECT ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM app_users WHERE id = ?)`)
      .bind(userId, credential.hash, credential.salt, credential.iterations, userId),
    c.env.DB.prepare(`INSERT INTO audit_events (id, actor_user_id, action, subject_type, subject_id, reason, after_json)
      SELECT ?, ?, 'bootstrap_admin_created', 'user', ?, 'Initial setup', json_object('global_role', 'super_admin')
      WHERE EXISTS (SELECT 1 FROM app_users WHERE id = ?)`)
      .bind(newId(), userId, userId, userId),
    c.env.DB.prepare(`INSERT INTO auth_sessions (id, user_id, token_hash, expires_at)
      SELECT ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '+12 hours')
      WHERE EXISTS (SELECT 1 FROM app_users WHERE id = ?)`)
      .bind(sessionId, userId, tokenHash, userId),
  ]);
  if (results[0]?.meta.changes !== 1 || results[1]?.meta.changes !== 1) return c.json({ error: "bootstrap_already_completed" }, 409);

  c.header("Set-Cookie", sessionCookie(rawToken, c.env.APP_MODE, c.env.SESSION_COOKIE_STEM));
  c.header("Cache-Control", "no-store");
  const actor: Actor = {
    id: userId,
    email: normalizeEmail(parsed.data.email),
    displayName: parsed.data.displayName.trim(),
    globalRole: "super_admin",
    mustChangePassword: false,
  };
  return c.json({ authenticated: true, actor }, 201);
});

authRouter.post("/demo", async (c) => {
  if (c.env.APP_MODE !== "development") return c.notFound();
  const parsed = z.object({ userId: z.string().min(1).max(100) }).safeParse(await c.req.json().catch(() => undefined));
  if (!parsed.success) return c.json({ error: "invalid_demo_user" }, 400);

  const row = await c.env.DB.prepare(`
    SELECT id, email, display_name, global_role, must_change_password
    FROM app_users WHERE id = ? AND id GLOB 'demo-*' AND email LIKE '%@example.test' AND disabled_at IS NULL
  `).bind(parsed.data.userId).first<SessionRow>();
  if (!row) return c.json({ error: "demo_user_not_found" }, 404);

  const rawToken = randomToken();
  const tokenHash = await sha256(rawToken);
  await c.env.DB.prepare(`INSERT INTO auth_sessions (id, user_id, token_hash, expires_at)
    VALUES (?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '+12 hours'))`)
    .bind(newId(), row.id, tokenHash).run();
  c.header("Set-Cookie", sessionCookie(rawToken, c.env.APP_MODE, c.env.SESSION_COOKIE_STEM));
  c.header("Cache-Control", "no-store");
  return c.json({ authenticated: true, actor: actorFromRow(row) });
});

authRouter.get("/session", async (c) => {
  c.header("Cache-Control", "no-store");
  const actor = c.get("actor");
  if (!actor) return c.json({ authenticated: false });
  const organizations = await listActorOrganizations(c.env.DB, actor);
  return c.json({ authenticated: true, actor, organizations });
});

authRouter.get("/sessions", async (c) => {
  const actor = c.get("actor");
  if (!actor) return c.json({ error: "unauthorized" }, 401);
  const rows = await c.env.DB.prepare(`
    SELECT id, created_at, expires_at FROM auth_sessions
    WHERE user_id=? AND revoked_at IS NULL AND expires_at>strftime('%Y-%m-%dT%H:%M:%fZ','now')
    ORDER BY created_at DESC
  `).bind(actor.id).all<{id: string; created_at: string; expires_at: string}>();
  return c.json({ sessions: rows.results.map((row) => ({ ...row, current: row.id === c.get("sessionId") })) });
});

const staffMfaEnabled = "EXISTS(SELECT 1 FROM staff_mfa_policy WHERE id=1 AND enabled=1)";
const readMfaPolicy = (db: D1Database) => db.prepare("SELECT enabled,version FROM staff_mfa_policy WHERE id=1")
  .first<{ enabled: number; version: number }>();
const activeStaffFactor = (db: D1Database, userId: string) => db.prepare(
  `SELECT generation,sealed_secret FROM staff_mfa WHERE user_id=? AND verified_at IS NOT NULL AND ${staffMfaEnabled}`,
).bind(userId).first<StaffFactor>();

authRouter.get("/mfa-policy", async (c) => {
  const actor = c.get("actor");
  if (!actor) return c.json({ error: "unauthorized" }, 401);
  if (!isAdminRole(actor.globalRole)) return c.json({ error: "forbidden" }, 403);
  const policy = await readMfaPolicy(c.env.DB);
  return c.json({ enabled: policy?.enabled === 1, version: policy?.version, configured: mfaConfigured(c.env) });
});

authRouter.put("/mfa-policy", async (c) => {
  const actor = c.get("actor");
  const session = c.get("sessionId");
  if (!actor || !session) return c.json({ error: "unauthorized" }, 401);
  if (!isAdminRole(actor.globalRole)) return c.json({ error: "forbidden" }, 403);
  const input = z.object({ enabled: z.boolean(), expectedVersion: z.number().int().positive(), password: z.string().min(1).max(256) })
    .safeParse(await c.req.json().catch(() => null));
  if (!input.success) return c.json({ error: "invalid_mfa_policy" }, 400);
  if (input.data.enabled && !mfaConfigured(c.env)) return c.json({ error: "mfa_setup_unavailable" }, 503);
  if (!(await allowAuthAttempt(c.env, "mfa-policy", actor.id, 10))) return c.json({ error: "mfa_rate_limited" }, 429);
  const credential = await c.env.DB.prepare("SELECT password_hash,password_salt,iterations FROM password_credentials WHERE user_id=?")
    .bind(actor.id).first<Pick<CredentialRow, "password_hash" | "password_salt" | "iterations">>();
  if (!credential || !(await verifyPassword(input.data.password, credential.password_salt, credential.password_hash, credential.iterations, c.env.PASSWORD_PEPPER)))
    return c.json({ error: "current_password_invalid" }, 401);
  const enabled = input.data.enabled ? 1 : 0;
  const [updated, , currentSession] = await c.env.DB.batch([
    c.env.DB.prepare(`UPDATE staff_mfa_policy SET enabled=?,version=version+1
      WHERE id=1 AND version=? AND EXISTS(SELECT 1 FROM auth_sessions s
        JOIN app_users u ON u.id=s.user_id JOIN password_credentials p ON p.user_id=u.id
        WHERE s.id=? AND u.id=? AND s.revoked_at IS NULL AND s.expires_at>strftime('%Y-%m-%dT%H:%M:%fZ','now')
          AND u.disabled_at IS NULL AND u.global_role IN ('admin','super_admin') AND p.password_hash=?)
      RETURNING version`).bind(enabled, input.data.expectedVersion, session, actor.id, credential.password_hash),
    c.env.DB.prepare(`INSERT INTO audit_events(id,actor_user_id,action,subject_type,subject_id,after_json)
      SELECT ?,?,'staff_mfa_policy_updated','studio_settings','staff_mfa',json_object('enabled',?) WHERE changes()=1`)
      .bind(newId(), actor.id, enabled),
    c.env.DB.prepare("SELECT 1 FROM auth_sessions WHERE id=? AND revoked_at IS NULL").bind(session),
  ]);
  if (!updated?.results.length) return c.json({ error: "mfa_state_changed" }, 409);
  return c.json({ enabled: input.data.enabled, version: input.data.expectedVersion + 1, signInAgain: !currentSession?.results.length });
});

authRouter.get("/mfa", async (c) => {
  const actor = c.get("actor");
  if (!actor) return c.json({ error: "unauthorized" }, 401);
  if (actor.globalRole === "client") return c.json({ error: "forbidden" }, 403);
  const enabled = (await readMfaPolicy(c.env.DB))?.enabled === 1;
  const factor = await activeStaffFactor(c.env.DB, actor.id);
  return c.json({ enabled, available: enabled && mfaConfigured(c.env), enrolled: Boolean(factor) });
});

authRouter.post("/mfa/enroll", async (c) => {
  const actor = c.get("actor");
  const session = c.get("sessionId");
  if (!actor || !session) return c.json({ error: "unauthorized" }, 401);
  if (actor.globalRole === "client") return c.json({ error: "forbidden" }, 403);
  if ((await readMfaPolicy(c.env.DB))?.enabled !== 1) return c.json({ error: "mfa_disabled_by_studio" }, 403);
  if (!mfaConfigured(c.env)) return c.json({ error: "mfa_setup_unavailable" }, 503);
  const parsed = z.object({ password: z.string().min(1).max(256) }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid_credentials" }, 400);
  if (!(await allowAuthAttempt(c.env, "mfa-enroll", actor.id, 10)))
    return c.json({ error: "mfa_rate_limited" }, 429);
  const credential = await c.env.DB.prepare("SELECT password_hash,password_salt,iterations FROM password_credentials WHERE user_id=?")
    .bind(actor.id).first<Pick<CredentialRow, "password_hash" | "password_salt" | "iterations">>();
  if (!credential || !(await verifyPassword(parsed.data.password, credential.password_salt, credential.password_hash, credential.iterations, c.env.PASSWORD_PEPPER)))
    return c.json({ error: "current_password_invalid" }, 401);
  const secret = crypto.getRandomValues(new Uint8Array(20));
  const result = await c.env.DB.prepare(`
    INSERT INTO staff_mfa(user_id,generation,sealed_secret,enrollment_session,enrollment_expires_at)
    SELECT ?,?,?,?,strftime('%Y-%m-%dT%H:%M:%fZ','now','+10 minutes')
    WHERE ${staffMfaEnabled} AND EXISTS(SELECT 1 FROM auth_sessions WHERE id=? AND revoked_at IS NULL)
    ON CONFLICT(user_id) DO UPDATE SET generation=excluded.generation,sealed_secret=excluded.sealed_secret,
      enrollment_session=excluded.enrollment_session,enrollment_expires_at=excluded.enrollment_expires_at
    WHERE staff_mfa.verified_at IS NULL
  `).bind(actor.id, newId(), await sealAuthenticatorSecret(c.env, actor.id, secret), session, session).run();
  if (result.meta.changes !== 1) return c.json({ error: "mfa_state_changed" }, 409);
  return c.json({ secret: encodeAuthenticatorSecret(secret) });
});

authRouter.post("/mfa/verify", async (c) => {
  const actor = c.get("actor");
  const session = c.get("sessionId");
  if (!actor || !session) return c.json({ error: "unauthorized" }, 401);
  if (actor.globalRole === "client") return c.json({ error: "forbidden" }, 403);
  if ((await readMfaPolicy(c.env.DB))?.enabled !== 1) return c.json({ error: "mfa_disabled_by_studio" }, 403);
  if (!mfaConfigured(c.env)) return c.json({ error: "mfa_setup_unavailable" }, 503);
  const parsed = z.object({ code: z.string().trim().regex(/^\d{6}$/) }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid_mfa_code" }, 400);
  if (!(await allowAuthAttempt(c.env, "mfa-verify", actor.id, 10)))
    return c.json({ error: "mfa_rate_limited" }, 429);
  const pending = await c.env.DB.prepare(`
    SELECT generation,sealed_secret FROM staff_mfa WHERE user_id=? AND enrollment_session=? AND verified_at IS NULL
      AND enrollment_expires_at>strftime('%Y-%m-%dT%H:%M:%fZ','now')
  `).bind(actor.id, session).first<StaffFactor>();
  if (!pending) return c.json({ error: "mfa_enrollment_expired" }, 409);
  const step = await matchAuthenticatorStep(c.env, actor.id, pending, parsed.data.code);
  if (step === null) return c.json({ error: "invalid_mfa_code" }, 401);
  const { codes, hashes } = await generateRecoveryCodes();
  const activation = newId();
  const [result] = await c.env.DB.batch([
    c.env.DB.prepare(`
      UPDATE staff_mfa SET generation=?,verified_at=strftime('%Y-%m-%dT%H:%M:%fZ','now'),last_step=?
      WHERE user_id=? AND generation=? AND verified_at IS NULL AND enrollment_session=?
        AND ${staffMfaEnabled}
        AND enrollment_expires_at>strftime('%Y-%m-%dT%H:%M:%fZ','now')
        AND EXISTS(SELECT 1 FROM auth_sessions WHERE id=? AND revoked_at IS NULL AND expires_at>strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    `).bind(activation, step, actor.id, pending.generation, session, session),
    ...hashes.map((hash) => c.env.DB.prepare(`
      INSERT INTO staff_mfa_recovery_codes(user_id,code_hash)
      SELECT ?,? WHERE EXISTS(SELECT 1 FROM staff_mfa WHERE user_id=? AND generation=?)
    `).bind(actor.id, hash, actor.id, activation)),
    c.env.DB.prepare(`
      UPDATE auth_sessions SET revoked_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')
      WHERE user_id=? AND id<>? AND revoked_at IS NULL
        AND EXISTS(SELECT 1 FROM staff_mfa WHERE user_id=? AND generation=?)
    `).bind(actor.id, session, actor.id, activation),
    c.env.DB.prepare(`
      INSERT INTO audit_events(id,actor_user_id,action,subject_type,subject_id)
      SELECT ?,?,'staff_mfa_enrolled','user',? WHERE EXISTS(SELECT 1 FROM staff_mfa WHERE user_id=? AND generation=?)
    `).bind(newId(), actor.id, actor.id, actor.id, activation),
  ]);
  if (result?.meta.changes !== 1) return c.json({ error: "mfa_state_changed" }, 409);
  return c.json({ codes });
});

authRouter.delete("/mfa", async (c) => {
  const actor = c.get("actor");
  const session = c.get("sessionId");
  if (!actor || !session) return c.json({ error: "unauthorized" }, 401);
  if (actor.globalRole === "client") return c.json({ error: "forbidden" }, 403);
  const parsed = z.object({ password: z.string().min(1).max(256), code: z.string().trim().min(1).max(32) })
    .safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid_credentials" }, 400);
  if (!(await allowAuthAttempt(c.env, "mfa-disable", actor.id, 10)))
    return c.json({ error: "mfa_rate_limited" }, 429);
  const credential = await c.env.DB.prepare("SELECT password_hash,password_salt,iterations FROM password_credentials WHERE user_id=?")
    .bind(actor.id).first<Pick<CredentialRow, "password_hash" | "password_salt" | "iterations">>();
  if (!credential || !(await verifyPassword(parsed.data.password, credential.password_salt, credential.password_hash, credential.iterations, c.env.PASSWORD_PEPPER)))
    return c.json({ error: "current_password_invalid" }, 401);
  const factor = await activeStaffFactor(c.env.DB, actor.id);
  if (!factor || !(await consumeStaffFactor(c.env, actor.id, factor, parsed.data.code)))
    return c.json({ error: "invalid_mfa_code" }, 401);
  const result = await c.env.DB.prepare(`
    DELETE FROM staff_mfa WHERE user_id=? AND generation=? AND verified_at IS NOT NULL
      AND EXISTS(SELECT 1 FROM password_credentials WHERE user_id=? AND password_hash=?)
      AND EXISTS(SELECT 1 FROM auth_sessions WHERE id=? AND revoked_at IS NULL AND expires_at>strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    RETURNING user_id
  `).bind(actor.id, factor.generation, actor.id, credential.password_hash, session).first();
  if (!result) return c.json({ error: "mfa_state_changed" }, 409);
  c.header("Set-Cookie", clearSessionCookie(c.env.APP_MODE, c.env.SESSION_COOKIE_STEM));
  return c.json({ ok: true });
});

authRouter.delete("/sessions/:id", async (c) => {
  const actor = c.get("actor");
  const id = c.req.param("id");
  if (!actor) return c.json({ error: "unauthorized" }, 401);
  if (id === c.get("sessionId")) return c.json({ error: "sign_out_current_session_instead" }, 409);
  const result = await c.env.DB.prepare(`
    UPDATE auth_sessions SET revoked_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')
    WHERE id=? AND user_id=? AND revoked_at IS NULL AND expires_at>strftime('%Y-%m-%dT%H:%M:%fZ','now')
  `).bind(id, actor.id).run();
  return result.meta.changes ? c.json({ ok: true }) : c.json({ error: "not_found" }, 404);
});

authRouter.post("/logout", async (c) => {
  const token = readCookie(c.req.raw, sessionCookieName(c.env.APP_MODE, c.env.SESSION_COOKIE_STEM));
  if (token) {
    await c.env.DB.prepare(`UPDATE auth_sessions SET revoked_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
      WHERE token_hash = ? AND revoked_at IS NULL`).bind(await sha256(token)).run();
  }
  c.header("Set-Cookie", clearSessionCookie(c.env.APP_MODE, c.env.SESSION_COOKIE_STEM));
  c.header("Cache-Control", "no-store");
  return c.json({ ok: true });
});

authRouter.post("/change-password", async (c) => {
  const actor = c.get("actor");
  if (!actor) return c.json({ error: "unauthorized" }, 401);
  const parsed = changePasswordSchema.safeParse(await c.req.json().catch(() => undefined));
  if (!parsed.success) return c.json({ error: "invalid_password", details: parsed.error.flatten() }, 400);

  const row = await c.env.DB.prepare(`SELECT password_hash, password_salt, iterations
    FROM password_credentials WHERE user_id = ?`).bind(actor.id).first<Pick<CredentialRow, "password_hash" | "password_salt" | "iterations">>();
  if (!row) return c.json({ error: "credential_unavailable" }, 409);
  if (!actor.mustChangePassword) {
    if (!parsed.data.currentPassword || !(await verifyPassword(parsed.data.currentPassword, row.password_salt, row.password_hash, row.iterations, c.env.PASSWORD_PEPPER))) {
      return c.json({ error: "current_password_invalid" }, 401);
    }
  }

  const nextCredential = await hashPassword(parsed.data.newPassword, c.env.PASSWORD_PEPPER ?? "");
  const rawToken = randomToken();
  const tokenHash = await sha256(rawToken);
  const sessionId = newId();
  await c.env.DB.batch([
    c.env.DB.prepare(`UPDATE password_credentials SET password_hash = ?, password_salt = ?, iterations = ?,
      changed_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE user_id = ?`)
      .bind(nextCredential.hash, nextCredential.salt, nextCredential.iterations, actor.id),
    c.env.DB.prepare("UPDATE app_users SET must_change_password = 0 WHERE id = ?").bind(actor.id),
    c.env.DB.prepare(`UPDATE auth_sessions SET revoked_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
      WHERE user_id = ? AND revoked_at IS NULL`).bind(actor.id),
    c.env.DB.prepare(`INSERT INTO auth_sessions (id, user_id, token_hash, expires_at)
      VALUES (?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '+12 hours'))`).bind(sessionId, actor.id, tokenHash),
    c.env.DB.prepare(`INSERT INTO audit_events (id, actor_user_id, action, subject_type, subject_id, reason)
      VALUES (?, ?, 'password_changed', 'user', ?, 'User changed password')`).bind(newId(), actor.id, actor.id),
  ]);
  c.header("Set-Cookie", sessionCookie(rawToken, c.env.APP_MODE, c.env.SESSION_COOKIE_STEM));
  c.header("Cache-Control", "no-store");
  return c.json({ ok: true, actor: { ...actor, mustChangePassword: false } });
});

export function routeAuth(app: Hono<AppEnv>): void {
  app.route("/api/auth", authRouter);
}

function actorFromRow(row: Pick<SessionRow, "id" | "email" | "display_name" | "global_role" | "must_change_password" | "job_title" | "avatar_key">): Actor {
  return {
    id: row.id,
    email: row.email,
    displayName: row.display_name,
    jobTitle: row.job_title ?? "",
    avatarUrl: row.avatar_key ? `/api/avatars/${row.id}` : null,
    globalRole: row.global_role,
    mustChangePassword: row.must_change_password === 1,
  };
}

async function listActorOrganizations(db: D1Database, actor: Actor) {
  if (actor.globalRole === "admin" || actor.globalRole === "super_admin") {
    return db.prepare(`SELECT id, name, status FROM organizations WHERE status <> 'closed' ORDER BY name`).all();
  }
  if (actor.globalRole === "pm") {
    return db.prepare(`SELECT o.id, o.name, o.status FROM organizations o JOIN pm_assignments p ON p.organization_id = o.id
      WHERE p.pm_user_id = ? AND p.ends_at IS NULL AND o.status <> 'closed' ORDER BY o.name`).bind(actor.id).all();
  }
  if (actor.globalRole === "client") {
    return db.prepare(`SELECT o.id, o.name, o.status FROM organizations o JOIN memberships m ON m.organization_id = o.id
      WHERE m.user_id = ? AND o.status <> 'closed' ORDER BY o.name`).bind(actor.id).all();
  }
  return db.prepare(`SELECT DISTINCT o.id, o.name, o.status FROM organizations o
    JOIN specialist_tasks t ON t.organization_id = o.id
    JOIN task_assignments a ON a.organization_id = t.organization_id AND a.task_id = t.id
    WHERE a.specialist_user_id = ? AND a.ended_at IS NULL AND o.status <> 'closed' ORDER BY o.name`).bind(actor.id).all();
}

async function loginBucketHashes(email: string, request: Request): Promise<[string, string]> {
  const ip = request.headers.get("CF-Connecting-IP") ?? "local-or-unknown";
  return [await sha256(`email:${email}`), await sha256(`ip:${ip}`)];
}

async function isRateLimited(db: D1Database, hashes: string[]): Promise<boolean> {
  const placeholders = hashes.map(() => "?").join(", ");
  const row = await db.prepare(`SELECT 1 AS blocked FROM auth_rate_limit_buckets
    WHERE bucket_hash IN (${placeholders}) AND blocked_until > strftime('%Y-%m-%dT%H:%M:%fZ', 'now') LIMIT 1`)
    .bind(...hashes).first<{ blocked: number }>();
  return Boolean(row);
}

async function recordLoginFailure(db: D1Database, hashes: string[]): Promise<void> {
  await db.batch(hashes.map((hash) => db.prepare(`
    INSERT INTO auth_rate_limit_buckets (bucket_hash, failures, window_started_at, blocked_until)
    VALUES (?, 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), NULL)
    ON CONFLICT(bucket_hash) DO UPDATE SET
      failures = CASE WHEN julianday('now') - julianday(auth_rate_limit_buckets.window_started_at) > 0.0104167
        THEN 1 ELSE auth_rate_limit_buckets.failures + 1 END,
      window_started_at = CASE WHEN julianday('now') - julianday(auth_rate_limit_buckets.window_started_at) > 0.0104167
        THEN strftime('%Y-%m-%dT%H:%M:%fZ', 'now') ELSE auth_rate_limit_buckets.window_started_at END,
      blocked_until = CASE WHEN (CASE WHEN julianday('now') - julianday(auth_rate_limit_buckets.window_started_at) > 0.0104167
        THEN 1 ELSE auth_rate_limit_buckets.failures + 1 END) >= 10
        THEN strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '+15 minutes') ELSE NULL END,
      updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
  `).bind(hash)));
}
