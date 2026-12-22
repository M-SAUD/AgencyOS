import { Hono } from "hono";
import { allowAuthAttempt } from "./auth-attempts";
import { newId, toBase64Url } from "./security";
import type { AppEnv, Bindings } from "./types";

const push = new Hono<AppEnv>();
const providers = new Set([
  "fcm.googleapis.com",
  "updates.push.services.mozilla.com",
  "web.push.apple.com",
  "wns2-bl2p.wns.windows.com",
]);

export function browserPushEndpoint(value: unknown): URL | null {
  if (typeof value !== "string" || value.length > 2048) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password || url.port || url.hash || url.pathname === "/") return null;
    if (providers.has(url.hostname) || /^(?:[a-z0-9-]+\.)+notify\.windows\.com$/.test(url.hostname)) return url;
  } catch {
    return null;
  }
  return null;
}

function pushConfig(env: Bindings) {
  if (!env.PUSH_VAPID_JWK || !env.PUSH_VAPID_SUBJECT || !/^(mailto:|https:\/\/)/.test(env.PUSH_VAPID_SUBJECT)) return null;
  try {
    const key = JSON.parse(env.PUSH_VAPID_JWK) as JsonWebKey;
    const isCoordinate = (s: unknown): s is string => typeof s === "string" && /^[A-Za-z0-9_-]{43}$/.test(s);
    if (key.kty !== "EC" || key.crv !== "P-256" || !isCoordinate(key.x) || !isCoordinate(key.y) || !isCoordinate(key.d)) return null;
    const decode = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
    const publicKey = toBase64Url(new Uint8Array([4, ...decode(key.x), ...decode(key.y)]));
    return { key, publicKey, subject: env.PUSH_VAPID_SUBJECT };
  } catch {
    return null;
  }
}

push.get("/api/push", async (c) => {
  const sessionId = c.get("sessionId");
  if (!sessionId) return c.json({ error: "unauthorized" }, 401);
  const current = await c.env.DB.prepare("SELECT 1 FROM browser_push_subscriptions WHERE session_id=?").bind(sessionId).first();
  return c.json({ publicKey: pushConfig(c.env)?.publicKey ?? null, enabled: Boolean(current) });
});

push.put("/api/push", async (c) => {
  const sessionId = c.get("sessionId");
  const actor = c.get("actor");
  if (!sessionId || !actor) return c.json({ error: "unauthorized" }, 401);
  if (!pushConfig(c.env)) return c.json({ error: "browser_push_unavailable" }, 503);
  const body: unknown = await c.req.json().catch(() => null);
  const url = browserPushEndpoint(body && typeof body === "object" && "endpoint" in body ? body.endpoint : null);
  if (!url) return c.json({ error: "unsupported_browser_push_endpoint" }, 400);
  await c.env.DB.prepare(`
    DELETE FROM browser_push_subscriptions WHERE endpoint=? AND session_id IN
      (SELECT id FROM auth_sessions WHERE user_id=? OR revoked_at IS NOT NULL OR expires_at<=strftime('%Y-%m-%dT%H:%M:%fZ','now'))
      AND session_id<>?
  `).bind(url.href, actor.id, sessionId).run();
  try {
    await c.env.DB.prepare(`
      INSERT INTO browser_push_subscriptions(session_id,endpoint,generation,cursor)
      VALUES(?,?,?,COALESCE((SELECT MAX(rowid) FROM notifications),0))
      ON CONFLICT(session_id) DO UPDATE SET endpoint=excluded.endpoint,
        generation=excluded.generation,cursor=excluded.cursor,next_attempt_at=''
    `).bind(sessionId, url.href, newId()).run();
  } catch (error) {
    if (String(error).includes("UNIQUE constraint failed: browser_push_subscriptions.endpoint"))
      return c.json({ error: "browser_push_in_use" }, 409);
    throw error;
  }
  return c.json({ enabled: true });
});

push.delete("/api/push", async (c) => {
  const sessionId = c.get("sessionId");
  if (!sessionId) return c.json({ error: "unauthorized" }, 401);
  await c.env.DB.prepare("DELETE FROM browser_push_subscriptions WHERE session_id=?").bind(sessionId).run();
  return c.json({ enabled: false });
});

type PushConfig = NonNullable<ReturnType<typeof pushConfig>>;

function importPushKey(config: PushConfig) {
  return crypto.subtle.importKey("jwk", config.key, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
}

async function sendPush(endpoint: URL, config: PushConfig, key: CryptoKey, topic: string, send: typeof fetch) {
  const encode = (value: object) => toBase64Url(new TextEncoder().encode(JSON.stringify(value)));
  const unsigned = encode({ typ: "JWT", alg: "ES256" }) + "." + encode({
    aud: endpoint.origin, exp: Math.floor(Date.now() / 1000) + 3600, sub: config.subject,
  });
  const signature = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, new TextEncoder().encode(unsigned));
  const response = await send(endpoint.href, {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(6000),
    headers: {
      Authorization: `vapid t=${unsigned}.${toBase64Url(new Uint8Array(signature))}, k=${config.publicKey}`,
      TTL: "300",
      Topic: topic,
    },
  });
  await response.body?.cancel().catch(() => undefined);
  return { status: response.status, ok: response.ok };
}

push.post("/api/push/test", async (c) => {
  const sessionId = c.get("sessionId");
  const actor = c.get("actor");
  if (!sessionId || !actor) return c.json({ error: "unauthorized" }, 401);
  const config = pushConfig(c.env);
  if (!config) return c.json({ error: "browser_push_unavailable" }, 503);
  const current = await c.env.DB.prepare("SELECT endpoint,generation FROM browser_push_subscriptions WHERE session_id=?")
    .bind(sessionId).first<{ endpoint: string; generation: string }>();
  const endpoint = browserPushEndpoint(current?.endpoint);
  if (!current || !endpoint) return c.json({ error: "browser_push_not_enabled" }, 409);
  if (!await allowAuthAttempt(c.env, "browser-push-test", actor.id, 3))
    return c.json({ error: "browser_push_test_rate_limited" }, 429);

  let response: Awaited<ReturnType<typeof sendPush>>;
  try {
    response = await sendPush(endpoint, config, await importPushKey(config), "studio-test", fetch);
  } catch {
    return c.json({ error: "browser_push_delivery_failed" }, 502);
  }
  if (response.status === 404 || response.status === 410) {
    await c.env.DB.prepare("DELETE FROM browser_push_subscriptions WHERE session_id=? AND generation=?")
      .bind(sessionId, current.generation).run();
    return c.json({ error: "browser_push_subscription_expired" }, 409);
  }
  if (!response.ok) return c.json({ error: "browser_push_delivery_failed" }, 502);
  return c.json({ accepted: true });
});

export const routeBrowserPush = (app: Hono<AppEnv>) => app.route("/", push);

export async function deliverBrowserPush(env: Bindings, send: typeof fetch = fetch) {
  const config = pushConfig(env);
  if (!config) return "disabled";
  let hadFailure = false;
  const key = await importPushKey(config);
  const rows = await env.DB.prepare(`
    SELECT b.session_id,b.endpoint,b.generation,b.cursor,MAX(n.rowid) AS latest
    FROM browser_push_subscriptions b JOIN auth_sessions s ON s.id=b.session_id
    JOIN app_users u ON u.id=s.user_id
    JOIN notifications n ON n.user_id=s.user_id AND n.rowid>b.cursor AND n.read_at IS NULL
    WHERE s.revoked_at IS NULL AND s.expires_at>strftime('%Y-%m-%dT%H:%M:%fZ','now')
      AND u.disabled_at IS NULL AND u.must_change_password=0
      AND b.next_attempt_at<=strftime('%Y-%m-%dT%H:%M:%fZ','now')
      AND (n.event_key NOT LIKE 'billing:%' OR u.global_role IN ('admin','super_admin')
        OR (u.global_role='client' AND EXISTS(
          SELECT 1 FROM memberships m WHERE m.user_id=u.id AND m.organization_id=n.organization_id
            AND (m.client_role='owner' OR m.can_manage_billing=1))))
      AND (n.organization_id IS NULL OR u.global_role IN ('admin','super_admin')
        OR (u.global_role='client' AND EXISTS(SELECT 1 FROM memberships m WHERE m.user_id=u.id AND m.organization_id=n.organization_id))
        OR (u.global_role='pm' AND EXISTS(SELECT 1 FROM pm_assignments p WHERE p.pm_user_id=u.id AND p.organization_id=n.organization_id AND p.ends_at IS NULL))
        OR (u.global_role='specialist' AND EXISTS(
          SELECT 1 FROM task_assignments x JOIN specialist_tasks t ON t.id=x.task_id AND t.organization_id=x.organization_id
          JOIN requests r ON r.id=t.request_id AND r.organization_id=t.organization_id AND r.deleted_at IS NULL
          WHERE x.specialist_user_id=u.id AND x.organization_id=n.organization_id AND x.ended_at IS NULL
            AND (n.request_id IS NULL OR t.request_id=n.request_id))))
    GROUP BY b.session_id ORDER BY b.next_attempt_at,b.session_id LIMIT 20
  `).all<{ session_id: string; endpoint: string; generation: string; cursor: number; latest: number }>();
  for (const batch of Array.from({ length: Math.ceil(rows.results.length / 5) }, (_, i) => rows.results.slice(i * 5, i * 5 + 5))) {
    await Promise.all(batch.map(async (row) => {
      const endpoint = browserPushEndpoint(row.endpoint);
      if (!endpoint) return;
      const claim = await env.DB.prepare(`
        UPDATE browser_push_subscriptions SET next_attempt_at=strftime('%Y-%m-%dT%H:%M:%fZ','now','+5 minutes')
        WHERE session_id=? AND generation=? AND cursor=? AND next_attempt_at<=strftime('%Y-%m-%dT%H:%M:%fZ','now')
          AND EXISTS(SELECT 1 FROM auth_sessions s WHERE s.id=session_id AND s.revoked_at IS NULL AND s.expires_at>strftime('%Y-%m-%dT%H:%M:%fZ','now'))
      `).bind(row.session_id, row.generation, row.cursor).run();
      if (!claim.meta.changes) return;
      try {
        const response = await sendPush(endpoint, config, key, "studio-updates", send);
        if (response.status === 404 || response.status === 410) {
          await env.DB.prepare("DELETE FROM browser_push_subscriptions WHERE session_id=? AND generation=?")
            .bind(row.session_id, row.generation).run();
        } else if (response.ok) {
          await env.DB.prepare("UPDATE browser_push_subscriptions SET cursor=?,next_attempt_at='' WHERE session_id=? AND generation=?")
            .bind(row.latest, row.session_id, row.generation).run();
        } else hadFailure = true;
      } catch {
        hadFailure = true;
        // The lease allows a later attempt without logging private endpoint URLs.
      }
    }));
  }
  return hadFailure ? "needs_attention" : "succeeded";
}
