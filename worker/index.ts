import { Hono } from "hono";
import { routeCommerce } from './commerce';
import { routeStudio, studioScheduled } from './studio';
import { routeAdministration } from "./admin";
import { routeAuth, loadActor, enforcePasswordChange } from "./auth";
import { routeDashboard } from "./dashboard";
import { routeClientChecklist } from "./client-checklist";
import { routeFiles } from "./files";
import { routeOnboarding } from "./onboarding";
import { routeOrganizations } from "./organizations";
import { routeProduction } from "./production";
import { routeRequests } from "./requests";
import { deliverBrowserPush, routeBrowserPush } from "./web-push";
import { routeDataRequests } from "./data-requests";
import { routeTimeTracking } from "./time-tracking";
import { routeMarketing } from "./marketing";
import { runAutomationJob } from "./automation-jobs";
import { marketingEnabled, marketingSiteOrigin, publicStudioIdentity } from "./studio-identity";
import type { AppEnv } from "./types";

const app = new Hono<AppEnv>();

app.use("*", async (c, next) => {
  const requestId = crypto.randomUUID();
  c.header("X-Request-ID", requestId);
  c.header("X-Content-Type-Options", "nosniff");
  c.header("X-Frame-Options", "DENY");
  c.header("Referrer-Policy", "strict-origin-when-cross-origin");
  c.header("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  c.header("Cross-Origin-Resource-Policy", "same-origin");
  c.header("Content-Security-Policy", "default-src 'self'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; object-src 'none'; img-src 'self' data: blob:; font-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self' https://challenges.cloudflare.com; frame-src https://challenges.cloudflare.com; connect-src 'self' https://challenges.cloudflare.com https://us.i.posthog.com https://eu.i.posthog.com");
  if (c.env.APP_MODE !== "development") c.header("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  if (new URL(c.req.url).pathname.startsWith("/api/")) c.header("Cache-Control", "no-store");
  await next();
});

// Emit privacy-minimized API telemetry. Hono's route path is the registered
// template (for example /api/requests/:requestId), not the incoming URL.
app.use("/api/*", async (c, next) => {
  const startedAt = performance.now();
  await next();
  console.log({
    event: "api_request",
    requestId: c.res.headers.get("X-Request-ID") ?? "unknown",
    method: c.req.method,
    route: safeRouteTemplate(c.req.routePath),
    status: c.res.status,
    statusClass: `${Math.floor(c.res.status / 100)}xx`,
    durationMs: Math.max(0, Math.round(performance.now() - startedAt)),
  });
});

const publicMarketingPaths = new Set([
  "/api/marketing/config",
  "/api/marketing/leads",
  "/api/marketing/confirm",
  "/api/marketing/brevo-webhook",
]);
const marketingFormPaths = new Set(["/api/marketing/config", "/api/marketing/leads"]);

app.use("/api/*", async (c, next) => {
  if ((c.req.path.startsWith("/api/marketing/") || c.req.path.startsWith("/api/admin/marketing/")) && !marketingEnabled(c.env))
    return c.json({ error: "not_found" }, 404);
  return next();
});

app.use("/api/*", async (c, next) => {
  if (publicMarketingPaths.has(c.req.path)) return next();
  return loadActor(c, next);
});
app.use("/api/*", async (c, next) => {
  if (publicMarketingPaths.has(c.req.path)) return next();
  return enforcePasswordChange(c, next);
});
app.use("/api/*", async (c, next) => {
  const origin = c.req.header("Origin");
  if (marketingFormPaths.has(c.req.path)) {
    const allowedOrigin = marketingSiteOrigin(c.env);
    const approved = allowedMarketingOrigin(origin, allowedOrigin, c.env.APP_MODE);
    if (!approved || !origin) return c.json({ error: "origin_not_allowed" }, 403);
    c.header("Access-Control-Allow-Origin", origin);
    c.header("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    c.header("Access-Control-Allow-Headers", "content-type");
    c.header("Access-Control-Max-Age", "600");
    c.header("Vary", "Origin");
    if (c.req.method === "OPTIONS") return c.body(null, 204);
    return next();
  }
  // Confirmation links and the bearer-authenticated webhook are intentionally
  // cross-origin public routes. Their own single-use token / bearer check is
  // the authorization boundary.
  if (publicMarketingPaths.has(c.req.path)) return next();
  if (["GET", "HEAD", "OPTIONS"].includes(c.req.method)) return next();
  if (origin) {
    try {
      const source = new URL(origin);
      const destination = new URL(c.req.url);
      const localDevelopment = c.env.APP_MODE === "development" &&
        ["127.0.0.1", "localhost"].includes(source.hostname) && ["127.0.0.1", "localhost"].includes(destination.hostname);
      if (!localDevelopment && source.origin !== destination.origin) return c.json({ error: "cross_origin_request_rejected" }, 403);
    } catch {
      return c.json({ error: "cross_origin_request_rejected" }, 403);
    }
  } else if (c.req.header("Sec-Fetch-Site") === "cross-site") {
    return c.json({ error: "cross_origin_request_rejected" }, 403);
  }
  return next();
});

app.get("/api/health", (c) => c.json({
  ok: true,
  mode: c.env.APP_MODE,
  fileUploadsEnabled: c.env.FILE_UPLOADS_ENABLED !== "false",
}));
app.get("/api/branding", (c) => c.json(publicStudioIdentity(c.env)));

routeAuth(app);
routeCommerce(app);
routeStudio(app);
routeAdministration(app);
routeOrganizations(app);
routeOnboarding(app);
routeRequests(app);
routeProduction(app);
routeDashboard(app);
routeClientChecklist(app);
routeBrowserPush(app);
routeDataRequests(app);
routeFiles(app);
routeMarketing(app);
routeTimeTracking(app);

app.all("/api/*", (c) => c.json({ error: "not_found" }, 404));
app.get("/manifest.webmanifest", (c) => {
  const brand = publicStudioIdentity(c.env);
  return c.json({
    id: "/", name: brand.name, short_name: brand.shortName,
    start_url: "/app/overview", scope: "/", display: "standalone",
    background_color: "#f8f6fc", theme_color: "#663cb0",
    icons: [{ src: brand.logoPath || "/studio-icon.svg", sizes: "any" }],
  }, 200, { "Content-Type": "application/manifest+json", "Cache-Control": "no-store" });
});
app.all("*", async (c) => c.env.ASSETS.fetch(c.req.raw));

app.onError((error, c) => {
  if(error instanceof SyntaxError && new URL(c.req.url).pathname.startsWith('/api/'))return c.json({error:'invalid_json'},400);
  const requestId = c.res.headers.get("X-Request-ID") ?? "unknown";
  console.error({
    event: "request_error",
    requestId,
    method: c.req.method,
    route: safeRouteTemplate(c.req.routePath),
    errorType: error.name,
  });
  return c.json({ error: "internal_server_error", requestId }, 500);
});

function safeRouteTemplate(route: string): string {
  if (!route.startsWith("/api/") || route.length > 200) return "/api/unmatched";
  return route.replace(/:([A-Za-z0-9_]+)(?:\{[^}]*\})?/gu, ":$1");
}

function allowedMarketingOrigin(origin: string | undefined, canonical: string, mode: string): boolean {
  if (origin === canonical) return true;
  if (mode !== "development") return false;
  return origin === "http://localhost:4321" || origin === "http://127.0.0.1:4321";
}

export default {
  fetch: app.fetch,
  async scheduled(_event: ScheduledController, env: AppEnv["Bindings"], ctx: ExecutionContext) {
    ctx.waitUntil(studioScheduled(env, "scheduled"));
    ctx.waitUntil(runAutomationJob(env, "scheduled", "maintenance", () => runMaintenance(env)));
    ctx.waitUntil(runAutomationJob(env, "scheduled", "browser_push", () => deliverBrowserPush(env)));
  },
};

async function runMaintenance(env: AppEnv["Bindings"]): Promise<"succeeded"> {
  await env.DB.batch([
    env.DB.prepare(`DELETE FROM staff_mfa WHERE verified_at IS NULL AND enrollment_expires_at<=strftime('%Y-%m-%dT%H:%M:%fZ','now')`),
    env.DB.prepare(`DELETE FROM auth_sessions WHERE (revoked_at IS NOT NULL OR expires_at < strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-7 days'))`),
    env.DB.prepare(`DELETE FROM auth_rate_limit_buckets WHERE updated_at < strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-24 hours')`),
  ]);
  return "succeeded";
}
