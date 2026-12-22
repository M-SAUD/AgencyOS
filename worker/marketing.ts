import { Hono } from "hono";
import { z } from "zod";
import { allowAuthAttempt } from "./auth-attempts";
import { isAdminRole } from "./types";
import type { Actor, AppEnv } from "./types";
import { constantTimeEqual, newId, normalizeEmail, randomToken, sha256 } from "./security";
import { verifyTurnstile } from "./turnstile";
import { appUrl } from "./commerce";
import { marketingSiteOrigin } from "./studio-identity";

const router = new Hono<AppEnv>();
const confirmationTokenPattern = /^[A-Za-z0-9_-]{43}$/u;
const consentText = "Email me occasional Zellink Studio insights about websites, SEO and lead follow-up. I can unsubscribe at any time.";
const sourceSchema = z.enum(["resource-page", "website-conversion", "technical-seo-foundation", "crm-form-fill"]);
const originalResource = {
  slug: "saas-website-launch-checklist",
  resourceName: "SaaS Website Launch Checklist",
  emailSubject: "Your SaaS Website Launch Checklist",
  pdfPath: "/resources/saas-website-launch-checklist.pdf",
};
const resourceSlugSchema = z.string().max(100).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/u);
const pdfPathSchema = z.string().regex(/^\/resources\/[A-Za-z0-9][A-Za-z0-9._-]{0,180}\.pdf$/iu);
const resourceSchema = z.object({
  slug: resourceSlugSchema,
  resourceName: z.string().min(1).max(150),
  emailSubject: z.string().min(1).max(150).regex(/^[^\r\n]+$/u),
  pdfPath: pdfPathSchema,
});
const signupSchema = z.object({
  email: z.string().trim().email().max(254),
  source: sourceSchema,
  resourceSlug: resourceSlugSchema.optional(),
  resourcePath: pdfPathSchema.optional(),
  marketingConsent: z.boolean().default(false),
  turnstileToken: z.string().max(2048).optional(),
  companyWebsite: z.string().max(200).optional(),
}).refine((value) => Boolean(value.resourceSlug || value.resourcePath));

type LeadRow = {
  id: string;
  email: string;
  marketing_status: string;
};

router.get("/api/marketing/config", async (c) => {
  const listId = parseListId(c.env.BREVO_MARKETING_LIST_ID);
  const senderReady = Boolean(c.env.BREVO_API_KEY && c.env.BREVO_SENDER_EMAIL);
  const catalogResource = await resolveResource(marketingOrigin(c.env), { resourceSlug: originalResource.slug });
  return c.json({
    resourceCatalogReady: catalogResource !== null && catalogResource !== undefined,
    turnstileEnabled: c.env.APP_MODE !== "test" && c.env.TURNSTILE_ENABLED === "true",
    turnstileSiteKey: c.env.APP_MODE === "test" ? "" : c.env.TURNSTILE_SITE_KEY ?? "",
    deliveryReady: senderReady,
    marketingSignupReady: senderReady && listId !== null,
  });
});

router.post("/api/marketing/leads", async (c) => {
  const payload = signupSchema.safeParse(await c.req.json().catch(() => undefined));
  if (!payload.success) return c.json({ error: "invalid_submission" }, 400);
  if (payload.data.companyWebsite?.trim()) return c.json({ ok: true, deliverySent: true, confirmationSent: false });

  const ip = c.req.header("CF-Connecting-IP") ?? "local-or-unknown";
  if (!(await allowAuthAttempt(c.env, "marketing-lead-ip", ip, 8))) return c.json({ error: "too_many_requests" }, 429);
  const email = normalizeEmail(payload.data.email);
  if (!(await allowAuthAttempt(c.env, "marketing-lead-email", email, 3))) return c.json({ error: "too_many_requests" }, 429);

  const expectedHostname = new URL(marketingOrigin(c.env)).hostname;
  const turnstile = await verifyTurnstile(c.env, c.req.raw, payload.data.turnstileToken, "lead_magnet", fetch, expectedHostname);
  if (turnstile === "invalid") return c.json({ error: "security_check_failed" }, 403);
  if (turnstile === "unavailable") return c.json({ error: "security_check_unavailable" }, 503);

  if (!c.env.BREVO_API_KEY || !c.env.BREVO_SENDER_EMAIL) return c.json({ error: "delivery_unavailable" }, 503);

  const origin = marketingOrigin(c.env);
  const resource = await resolveResource(origin, payload.data);
  if (resource === undefined) return c.json({ error: "catalog_unavailable" }, 503);
  if (resource === null) return c.json({ error: "resource_not_found" }, 404);

  const source = payload.data.source;
  await c.env.DB.prepare(
    "INSERT OR IGNORE INTO marketing_leads (id,email,first_source,latest_source) VALUES (?,?,?,?)",
  ).bind(newId(), email, source, source).run();
  const lead = await c.env.DB.prepare(
    "SELECT id,email,marketing_status FROM marketing_leads WHERE email=? COLLATE NOCASE",
  ).bind(email).first<LeadRow>();
  if (!lead) return c.json({ error: "submission_unavailable" }, 503);

  const requestId = newId();
  await c.env.DB.batch([
    c.env.DB.prepare(
      "INSERT INTO marketing_resource_requests (id,lead_id,resource_slug,resource_name,source) VALUES (?,?,?,?,?)",
    ).bind(requestId, lead.id, resource.slug, resource.resourceName, source),
    c.env.DB.prepare("UPDATE marketing_leads SET latest_source=? WHERE id=?").bind(source, lead.id),
  ]);
  const resourceUrl = new URL(resource.pdfPath, origin).href;
  const delivery = await sendBrevoEmail(c.env, email, {
    subject: resource.emailSubject,
    textContent: `${resource.resourceName}\n\nDownload your PDF: ${resourceUrl}\n\nZellink Studio`,
    htmlContent: `<p>${escapeHtml(resource.resourceName)}</p><p><a href="${resourceUrl}">Download your PDF</a></p><p>Zellink Studio</p>`,
    tag: resource.slug,
  });
  await c.env.DB.prepare("UPDATE marketing_resource_requests SET delivery_status=?, delivery_message_id=? WHERE id=?")
    .bind(delivery.ok ? "sent" : "failed", delivery.messageId, requestId).run();
  if (!delivery.ok) {
    return c.json({ error: "delivery_unavailable" }, 503);
  }

  const listId = parseListId(c.env.BREVO_MARKETING_LIST_ID);
  const maySendMarketingConfirmation = payload.data.marketingConsent && Boolean(listId);
  let confirmationSent = false;
  if (maySendMarketingConfirmation && lead.marketing_status !== "subscribed") {
    const rawToken = randomToken(32);
    const tokenHash = await sha256(rawToken);
    await c.env.DB.batch([
      c.env.DB.prepare(`UPDATE marketing_confirmation_tokens SET expires_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')
        WHERE lead_id=? AND used_at IS NULL`).bind(lead.id),
      c.env.DB.prepare(`UPDATE marketing_leads SET marketing_status='pending_confirmation', consent_requested_at=strftime('%Y-%m-%dT%H:%M:%fZ','now'),
        unsubscribed_at=NULL, updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?`).bind(lead.id),
      c.env.DB.prepare(`INSERT INTO marketing_consent_events(id,lead_id,event,source,consent_text)
        VALUES(?,?,'requested',?,?)`).bind(newId(), lead.id, source, consentText),
      c.env.DB.prepare(`INSERT INTO marketing_confirmation_tokens(id,lead_id,token_hash,expires_at)
        VALUES(?,?,?,strftime('%Y-%m-%dT%H:%M:%fZ','now','+2 days'))`).bind(newId(), lead.id, tokenHash),
    ]);
    const confirmUrl = new URL(`/api/marketing/confirm?token=${encodeURIComponent(rawToken)}`, appUrl(c.env)).href;
    const confirmation = await sendBrevoEmail(c.env, email, {
      subject: "Confirm Zellink Studio email updates",
      textContent: `Confirm that you want occasional Zellink Studio email updates: ${confirmUrl}\n\nIf you did not request these updates, you can ignore this message.`,
      htmlContent: `<p>Confirm that you want occasional Zellink Studio email updates.</p><p><a href="${confirmUrl}">Confirm email updates</a></p><p>If you did not request these updates, you can ignore this message.</p>`,
      tag: "website-resource-double-opt-in",
    });
    confirmationSent = confirmation.ok;
    await c.env.DB.prepare(`UPDATE marketing_leads SET marketing_status=?, updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?`)
      .bind(confirmation.ok ? "pending_confirmation" : "confirmation_failed", lead.id).run();
  }

  return c.json({
    ok: true,
    deliverySent: true,
    confirmationSent,
    marketingAlreadySubscribed: payload.data.marketingConsent && lead.marketing_status === "subscribed",
    marketingSignupReady: Boolean(listId),
  });
});

router.get("/api/marketing/confirm", (c) => {
  const rawToken = c.req.query("token") ?? "";
  if (!confirmationTokenPattern.test(rawToken)) return confirmationRedirect(c.env, "invalid");
  c.header("Referrer-Policy", "no-referrer");
  return c.html(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex, nofollow">
  <title>Confirm email updates | Zellink Studio</title>
  <style>
    body { margin: 0; padding: clamp(24px, 8vw, 80px); color: #24173b; background: #f7f3fb; font: 1rem/1.6 system-ui, sans-serif; }
    main { max-width: 36rem; margin: auto; padding: clamp(20px, 5vw, 40px); border: 1px solid #ded2ef; border-radius: 16px; background: white; }
    h1 { margin: 0; line-height: 1.2; }
    button { min-height: 44px; padding: 8px 18px; background: #5127bb; color: white; border: 0; border-radius: 8px; font: inherit; cursor: pointer; }
    button:focus-visible { outline: 3px solid #5127bb; outline-offset: 4px; }
  </style>
</head>
<body><main>
  <h1>Confirm email updates</h1>
  <p>Get occasional emails from Zellink Studio about websites, SEO, and lead follow-up. You can unsubscribe at any time.</p>
  <form method="post" action="/api/marketing/confirm">
    <input type="hidden" name="token" value="${rawToken}">
    <button type="submit">Confirm email updates</button>
  </form>
</main></body>
</html>`);
});

router.post("/api/marketing/confirm", async (c) => {
  c.header("Referrer-Policy", "no-referrer");
  const form = await c.req.parseBody().catch(() => null);
  const rawToken = form?.token;
  if (typeof rawToken !== "string" || !confirmationTokenPattern.test(rawToken)) {
    return confirmationRedirect(c.env, "invalid");
  }
  const listId = parseListId(c.env.BREVO_MARKETING_LIST_ID);
  if (!c.env.BREVO_API_KEY || !listId) return confirmationRedirect(c.env, "unavailable");

  const tokenHash = await sha256(rawToken);
  const token = await c.env.DB.prepare(`SELECT t.id AS token_id,t.lead_id,l.email
    FROM marketing_confirmation_tokens t JOIN marketing_leads l ON l.id=t.lead_id
    WHERE t.token_hash=? AND t.used_at IS NULL AND t.expires_at>strftime('%Y-%m-%dT%H:%M:%fZ','now')`)
    .bind(tokenHash).first<{ token_id: string; lead_id: string; email: string }>();
  if (!token) return confirmationRedirect(c.env, "invalid");

  const claim = await c.env.DB.prepare(`UPDATE marketing_confirmation_tokens SET processing_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')
    WHERE id=? AND used_at IS NULL AND expires_at>strftime('%Y-%m-%dT%H:%M:%fZ','now')
      AND (processing_at IS NULL OR processing_at<strftime('%Y-%m-%dT%H:%M:%fZ','now','-10 minutes'))
    RETURNING id`).bind(token.token_id).first<{ id: string }>();
  if (!claim) return confirmationRedirect(c.env, "processing");

  const contactResponse = await fetch("https://api.brevo.com/v3/contacts", {
    method: "POST",
    headers: { "api-key": c.env.BREVO_API_KEY, "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ email: token.email, listIds: [listId], updateEnabled: true }),
    signal: AbortSignal.timeout(10_000),
  }).catch(() => null);
  if (!contactResponse?.ok) {
    await c.env.DB.batch([
      c.env.DB.prepare(`UPDATE marketing_confirmation_tokens SET processing_at=NULL WHERE id=?`).bind(token.token_id),
      c.env.DB.prepare(`UPDATE marketing_leads SET marketing_status='sync_error', updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?`).bind(token.lead_id),
    ]);
    return confirmationRedirect(c.env, "unavailable");
  }
  const result = await contactResponse.json().catch(() => ({})) as { id?: number };
  await c.env.DB.batch([
    c.env.DB.prepare(`UPDATE marketing_confirmation_tokens SET used_at=strftime('%Y-%m-%dT%H:%M:%fZ','now'), processing_at=NULL WHERE id=?`).bind(token.token_id),
    c.env.DB.prepare(`UPDATE marketing_leads SET marketing_status='subscribed', consent_confirmed_at=strftime('%Y-%m-%dT%H:%M:%fZ','now'),
      brevo_contact_id=?, updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?`).bind(result.id ? String(result.id) : null, token.lead_id),
    c.env.DB.prepare(`INSERT INTO marketing_consent_events(id,lead_id,event,source,consent_text)
      SELECT ?,id,'confirmed',latest_source,? FROM marketing_leads WHERE id=?`).bind(newId(), consentText, token.lead_id),
  ]);
  return confirmationRedirect(c.env, "confirmed");
});

router.post("/api/marketing/brevo-webhook", async (c) => {
  const secret = c.env.BREVO_WEBHOOK_SECRET;
  const authorization = c.req.header("Authorization") ?? "";
  if (!secret || !constantTimeEqual(authorization, `Bearer ${secret}`)) return c.json({ error: "unauthorized" }, 401);
  const listId = parseListId(c.env.BREVO_MARKETING_LIST_ID);
  if (!listId) return c.json({ error: "integration_unavailable" }, 503);
  const body = await c.req.json().catch(() => undefined);
  const events = Array.isArray(body) ? body : [body];
  for (const item of events) {
    if (!item || typeof item !== "object") continue;
    const event = item as { event?: unknown; email?: unknown; list_id?: unknown };
    if (event.event !== "unsubscribe" || typeof event.email !== "string") continue;
    const ids = Array.isArray(event.list_id) ? event.list_id.map(Number) : [];
    if (!ids.includes(listId)) continue;
    const email = normalizeEmail(event.email);
    const lead = await c.env.DB.prepare(`SELECT id,latest_source,marketing_status FROM marketing_leads WHERE email=? COLLATE NOCASE`)
      .bind(email).first<{ id: string; latest_source: string; marketing_status: string }>();
    if (!lead || lead.marketing_status === "unsubscribed") continue;
    await c.env.DB.batch([
      c.env.DB.prepare(`UPDATE marketing_leads SET marketing_status='unsubscribed', unsubscribed_at=strftime('%Y-%m-%dT%H:%M:%fZ','now'),
        updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?`).bind(lead.id),
      c.env.DB.prepare(`INSERT INTO marketing_consent_events(id,lead_id,event,source) VALUES(?,?,'unsubscribed',?)`)
        .bind(newId(), lead.id, lead.latest_source),
    ]);
  }
  return c.json({ accepted: true });
});

router.get("/api/admin/marketing/leads", async (c) => {
  const actor = c.get("actor") as Actor | undefined;
  if (!actor || !isAdminRole(actor.globalRole)) return c.json({ error: "forbidden" }, 403);
  const requestedStatus = c.req.query("status") ?? "all";
  const statuses = ["all", "not_subscribed", "pending_confirmation", "confirmation_failed", "subscribed", "unsubscribed", "sync_error"];
  if (!statuses.includes(requestedStatus)) return c.json({ error: "invalid_status" }, 400);
  const limit = Math.min(100, Math.max(1, Number(c.req.query("limit")) || 50));
  const offset = Math.max(0, Number(c.req.query("offset")) || 0);
  const search = (c.req.query("q") ?? "").trim().slice(0, 254);
  const emailLike = search ? `%${search.replace(/[\\%_]/gu, "\\$&")}%` : null;
  const status = requestedStatus === "all" ? null : requestedStatus;
  const [leads, count] = await Promise.all([
    c.env.DB.prepare(`SELECT r.id,l.email,l.first_source,r.source AS latest_source,r.resource_slug,r.resource_name,
      r.delivery_status AS resource_delivery_status,l.marketing_status,r.requested_at AS resource_requested_at,
      l.consent_requested_at,l.consent_confirmed_at,l.unsubscribed_at,l.created_at,l.updated_at
      FROM marketing_resource_requests r JOIN marketing_leads l ON l.id=r.lead_id
      WHERE (? IS NULL OR l.marketing_status=?) AND (? IS NULL OR l.email LIKE ? ESCAPE '\\')
      ORDER BY r.requested_at DESC, r.rowid DESC LIMIT ? OFFSET ?`)
      .bind(status,status,emailLike,emailLike,limit,offset).all(),
    c.env.DB.prepare(`SELECT COUNT(*) AS count FROM marketing_resource_requests r
      JOIN marketing_leads l ON l.id=r.lead_id
      WHERE (? IS NULL OR l.marketing_status=?) AND (? IS NULL OR l.email LIKE ? ESCAPE '\\')`)
      .bind(status,status,emailLike,emailLike).first<{ count: number }>(),
  ]);
  return c.json({ leads: leads.results, count: count?.count ?? 0, limit, offset, status: requestedStatus, query: search });
});

export function routeMarketing(app: Hono<AppEnv>): void {
  app.route("/", router);
}

async function resolveResource(origin: string, input: { resourceSlug?: string; resourcePath?: string }) {
  const response = await fetch(new URL("/resources/catalog.json", origin), {
    redirect: "error",
    signal: AbortSignal.timeout(5_000),
    headers: { Accept: "application/json" },
  }).catch(() => null);
  if (response?.status === 404 && !input.resourceSlug && input.resourcePath === originalResource.pdfPath) {
    // The original form can keep working while the site deployment catches up.
    return originalResource;
  }
  if (!response?.ok) return undefined;
  const catalog = z.array(resourceSchema).safeParse(await response.json().catch(() => null));
  if (!catalog.success) return undefined;
  const slug = input.resourceSlug ?? originalResource.slug;
  return catalog.data.find((entry) => entry.slug === slug &&
    (input.resourceSlug !== undefined || entry.pdfPath === input.resourcePath)) ?? null;
}

function escapeHtml(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

async function sendBrevoEmail(
  env: AppEnv["Bindings"],
  email: string,
  message: { subject: string; textContent: string; htmlContent: string; tag: string },
): Promise<{ ok: boolean; messageId: string | null }> {
  if (!env.BREVO_API_KEY || !env.BREVO_SENDER_EMAIL) return { ok: false, messageId: null };
  const response = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: { "api-key": env.BREVO_API_KEY, "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({
      sender: { email: env.BREVO_SENDER_EMAIL, name: env.BREVO_SENDER_NAME ?? env.STUDIO_NAME?.trim() ?? "Studio" },
      to: [{ email }],
      subject: message.subject,
      textContent: message.textContent,
      htmlContent: message.htmlContent,
      tags: [message.tag],
    }),
    signal: AbortSignal.timeout(10_000),
  }).catch(() => null);
  if (!response?.ok) return { ok: false, messageId: null };
  const body = await response.json().catch(() => ({})) as { messageId?: unknown };
  return { ok: true, messageId: typeof body.messageId === "string" ? body.messageId : null };
}

function parseListId(value: string | undefined): number | null {
  if (!value || !/^\d+$/u.test(value)) return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

function marketingOrigin(env: AppEnv["Bindings"]): string {
  const origin = marketingSiteOrigin(env);
  if (!origin) throw new Error("marketing_site_origin_required");
  return origin;
}

function confirmationRedirect(env: AppEnv["Bindings"], state: "confirmed" | "invalid" | "unavailable" | "processing"): Response {
  const target = new URL("/resources/email-updates/", marketingOrigin(env));
  target.searchParams.set("subscription", state);
  return Response.redirect(target.href, 303);
}
