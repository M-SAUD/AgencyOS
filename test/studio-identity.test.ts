import { env } from "cloudflare:workers";
import { describe, expect, it, vi } from "vitest";
import { defaultStudioTimezone, effectiveStudioSettings, publicStudioIdentity, studioIdentity } from "../worker/studio-identity";
import { studioCalendar } from "../worker/calendar";
import { newId, sessionCookie, sessionCookieName, sha256 } from "../worker/security";
import { appUrl, invoicePdf, today } from "../worker/commerce";
import worker from "../worker/index";
import { createExecutionContext } from "cloudflare:test";
import type { Bindings } from "../worker/types";

describe("deployment studio identity", () => {
  it("uses the studio calendar for billing dates and requires a production URL for a named studio", async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2026-01-01T02:00:00Z"));
      expect(await today({ ...env, STUDIO_NAME: "Northwind", STUDIO_TIMEZONE: "America/Los_Angeles" })).toBe("2025-12-31");
      expect(await today(env)).toBe("2026-01-01");
    } finally { vi.useRealTimers(); }
    expect(() => appUrl({ ...env, APP_MODE: "production", APP_URL: undefined, STUDIO_NAME: "Northwind" })).toThrow("app_url_required");
    expect(appUrl({ ...env, APP_MODE: "production", APP_URL: "https://northwind.example", STUDIO_NAME: "Northwind" })).toBe("https://northwind.example");
    expect(appUrl({ ...env, APP_MODE: "production", APP_URL: "https://northwind.example/", STUDIO_NAME: "Northwind" })).toBe("https://northwind.example");
    for (const invalid of ["http://northwind.example", "https://northwind.example/path", "https://user@northwind.example", "https://northwind.example/?x=1", "not a URL"]) {
      expect(() => appUrl({ ...env, APP_MODE: "production", APP_URL: invalid, STUDIO_NAME: "Northwind" })).toThrow("invalid_app_url");
    }
    expect(() => appUrl({ ...env, APP_MODE: "production", APP_URL: undefined, STUDIO_NAME: undefined })).toThrow("app_url_required");
    expect(sessionCookieName("development", "zellink_session")).toBe("zellink_session");
    expect(sessionCookieName("production", "agencyos_session")).toBe("__Host-agencyos_session");
    expect(() => sessionCookieName("production", "__Host-agencyos_session")).toThrow("invalid_session_cookie_stem");
  });
  it("preserves legacy Zellink settings and uses neutral defaults for a named studio", () => {
    expect(studioIdentity({
      ...env,
      STUDIO_NAME: "Zellink Studio",
      STUDIO_SHORT_NAME: "Zellink",
      INVOICE_PREFIX: "ZEL",
      INVOICE_LOGO_PATH: "/zellink-logo.png",
    })).toEqual({ name: "Zellink Studio", shortName: "Zellink", invoicePrefix: "ZEL", logoPath: "/zellink-logo.png" });
    expect(studioIdentity({ ...env, STUDIO_NAME: "Northwind Studio" })).toEqual({
      name: "Northwind Studio", shortName: "Northwind Studio", invoicePrefix: "INV", logoPath: "",
    });
    expect(studioIdentity({ ...env, STUDIO_NAME: "Northwind Studio", STUDIO_SHORT_NAME: "Northwind", INVOICE_PREFIX: "NORTH", INVOICE_LOGO_PATH: "/northwind.png" }))
      .toEqual({ name: "Northwind Studio", shortName: "Northwind", invoicePrefix: "NORTH", logoPath: "/northwind.png" });
    const neutral = {
      ...env,
      STUDIO_NAME: undefined,
      STUDIO_SHORT_NAME: undefined,
      STUDIO_LOGO_PATH: undefined,
      INVOICE_PREFIX: undefined,
      INVOICE_LOGO_PATH: undefined,
      MARKETING_ENABLED: undefined,
    };
    expect(studioIdentity(neutral)).toEqual({ name: "Studio workspace", shortName: "Studio", invoicePrefix: "INV", logoPath: "" });
    expect(publicStudioIdentity(neutral)).toEqual({ name: "Studio workspace", shortName: "Studio", logoPath: "", marketingEnabled: false });
    expect(defaultStudioTimezone({ ...neutral, STUDIO_TIMEZONE: undefined })).toBe("UTC");
  });

  it("rejects invalid prefixes and external logo paths", () => {
    expect(() => studioIdentity({ ...env, INVOICE_PREFIX: "bad prefix" })).toThrow("invalid_invoice_prefix");
    expect(() => studioIdentity({ ...env, INVOICE_LOGO_PATH: "//external.test/logo.png" })).toThrow("invalid_invoice_logo_path");
    expect(() => studioIdentity({ ...env, STUDIO_NAME: "Name\nInjected" })).toThrow("invalid_studio_identity");
  });

  it("uses deployment identity for an untouched legacy seed without changing saved settings", async () => {
    const seed = '{"name":"Zellink Studio","timezone":"Asia/Colombo","weekdays":[1,2,3,4,5],"holidays":[]}';
    const configured = { ...env, STUDIO_NAME: "Northwind Studio", STUDIO_TIMEZONE: "Europe/London" };
    expect(effectiveStudioSettings(configured, { details_json: seed, updated_by: null })).toMatchObject({ name: "Northwind Studio", timezone: "Europe/London" });
    const neutral = { ...env, STUDIO_NAME: undefined, STUDIO_TIMEZONE: undefined };
    expect(effectiveStudioSettings(neutral, { details_json: seed, updated_by: null })).toMatchObject({ name: "Studio workspace", timezone: "UTC" });
    expect(effectiveStudioSettings(configured, { details_json: seed, updated_by: "admin" })).toMatchObject({ name: "Zellink Studio", timezone: "Asia/Colombo" });
    const modified = JSON.stringify({ name: "Existing Studio", timezone: "America/New_York" });
    expect(effectiveStudioSettings(configured, { details_json: modified, updated_by: null })).toMatchObject({ name: "Existing Studio", timezone: "America/New_York" });
    expect((await studioCalendar(configured)).timezone).toBe("Europe/London");
    expect(await env.DB.prepare("SELECT details_json FROM company_settings WHERE scope_id='studio'").first("details_json")).toBe(seed);
    expect(defaultStudioTimezone({ ...env, STUDIO_NAME: "Northwind", STUDIO_TIMEZONE: undefined })).toBe("UTC");
    expect(() => defaultStudioTimezone({ ...env, STUDIO_TIMEZONE: "Not/A_Timezone" })).toThrow("invalid_studio_timezone");
  });

  it("shows configured defaults to a new studio admin without modifying D1", async () => {
    const id = newId();
    const token = crypto.randomUUID();
    await env.DB.batch([
      env.DB.prepare("INSERT INTO app_users(id,email,display_name,global_role) VALUES(?,?,'Admin','admin')").bind(id, `${id}@test.invalid`),
      env.DB.prepare("INSERT INTO auth_sessions(id,user_id,token_hash,expires_at) VALUES(?,?,?,strftime('%Y-%m-%dT%H:%M:%fZ','now','+1 hour'))").bind(newId(), id, await sha256(token)),
    ]);
    const configured = { ...env, STUDIO_NAME: "Northwind Studio", STUDIO_TIMEZONE: "Europe/London" };
    const response = await worker.fetch(new Request("https://studio.example/api/settings/studio", {
      headers: { Cookie: sessionCookie(token, "test", configured.SESSION_COOKIE_STEM).split(";", 1)[0]! },
    }), configured, createExecutionContext());
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ details: { name: "Northwind Studio", timezone: "Europe/London" }, version: 1 });
    expect(await env.DB.prepare("SELECT updated_by FROM company_settings WHERE scope_id='studio'").first("updated_by")).toBeNull();
  });

  it("uses the studio timezone for new clients when the form omits it", async () => {
    const adminId = newId(), pmId = newId(), clientId = newId(), token = crypto.randomUUID();
    const ownerEmail = `${clientId}@test.invalid`;
    await env.DB.batch([
      env.DB.prepare("INSERT INTO app_users(id,email,display_name,global_role) VALUES(?,?,'Admin','admin')").bind(adminId, `${adminId}@test.invalid`),
      env.DB.prepare("INSERT INTO app_users(id,email,display_name,global_role) VALUES(?,?,'PM','pm')").bind(pmId, `${pmId}@test.invalid`),
      env.DB.prepare("INSERT INTO app_users(id,email,display_name,global_role) VALUES(?,?,'Owner','client')").bind(clientId, ownerEmail),
      env.DB.prepare("INSERT INTO auth_sessions(id,user_id,token_hash,expires_at) VALUES(?,?,?,strftime('%Y-%m-%dT%H:%M:%fZ','now','+1 hour'))").bind(newId(), adminId, await sha256(token)),
    ]);
    const configured = { ...env, STUDIO_NAME: "Northwind", STUDIO_TIMEZONE: "Europe/London" };
    const body = { name: "Example Client", ownerEmail, ownerDisplayName: "Owner", primaryPmUserId: pmId, reason: "New client", timezone: null };
    const send = (payload: unknown) => worker.fetch(new Request("https://studio.example/api/admin/organizations", {
      method: "POST", headers: { "Content-Type": "application/json", Cookie: sessionCookie(token, "test", configured.SESSION_COOKIE_STEM).split(";", 1)[0]! }, body: JSON.stringify(payload),
    }), configured, createExecutionContext());
    const response = await send(body);
    expect(response.status).toBe(201);
    const result = await response.json() as { organization: { id: string } };
    expect(await env.DB.prepare("SELECT timezone FROM organizations WHERE id=?").bind(result.organization.id).first("timezone")).toBe("Europe/London");
    expect((await send({ ...body, timezone: "Invalid/Zone" })).status).toBe(400);
  });

  it("exposes only public branding before sign-in", async () => {
    const bindings = { ...env, STUDIO_NAME: "Northwind Studio", STUDIO_SHORT_NAME: "Northwind", STUDIO_LOGO_PATH: "", INVOICE_PREFIX: "PRIVATE" };
    const response = await worker.fetch(new Request("https://studio.example/api/branding"), bindings, createExecutionContext());
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ name: "Northwind Studio", shortName: "Northwind", logoPath: "", marketingEnabled: false });
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("does not allow Zellink's marketing origin for a separate studio by default", async () => {
    const configured = { ...env, STUDIO_NAME: "Northwind", APP_URL: "https://northwind.example", MARKETING_SITE_ORIGIN: undefined };
    const status = (origin: string) => worker.fetch(new Request("https://northwind.example/api/auth/status", { headers: { Origin: origin } }), configured, createExecutionContext());
    expect((await status("https://zellinkstudio.com")).status).toBe(403);
    const own = await status("https://northwind.example");
    expect(own.status).toBe(200);
    expect(own.headers.get("access-control-allow-origin")).toBe("https://northwind.example");
  });

  it("keeps the Zellink marketing integration disabled for a neutral studio", async () => {
    const bindings = { ...env, STUDIO_NAME: "Northwind Studio", MARKETING_ENABLED: "false" };
    for (const path of ["/api/marketing/config", "/api/marketing/confirm", "/api/admin/marketing/leads"]) {
      const response = await worker.fetch(new Request(`https://studio.example${path}`), bindings, createExecutionContext());
      expect(response.status).toBe(404);
    }
  });

  it("reports whether the configured Zellink resource catalog is available", async () => {
    const bindings = { ...env, STUDIO_NAME: "Zellink Studio", MARKETING_ENABLED: "true" };
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    fetchSpy
      .mockResolvedValueOnce(new Response(JSON.stringify([{
        slug: "saas-website-launch-checklist",
        resourceName: "SaaS Website Launch Checklist",
        emailSubject: "Your SaaS Website Launch Checklist",
        pdfPath: "/resources/saas-website-launch-checklist.pdf",
      }]), { status: 200, headers: { "Content-Type": "application/json" } }))
      .mockResolvedValueOnce(new Response("Not found", { status: 404 }));
    try {
      const ready = await worker.fetch(new Request("https://studio.example/api/marketing/config", {
        headers: { Origin: "https://zellinkstudio.com" },
      }), bindings, createExecutionContext());
      expect(ready.status).toBe(200);
      expect(await ready.json()).toMatchObject({ resourceCatalogReady: true });
      const unavailable = await worker.fetch(new Request("https://studio.example/api/marketing/config", {
        headers: { Origin: "https://zellinkstudio.com" },
      }), bindings, createExecutionContext());
      expect(unavailable.status).toBe(200);
      expect(await unavailable.json()).toMatchObject({ resourceCatalogReady: false });
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("serves a studio-specific manifest without the Zellink logo", async () => {
    const bindings = { ...env, STUDIO_NAME: "Northwind Studio", STUDIO_SHORT_NAME: "Northwind", STUDIO_LOGO_PATH: "" };
    const response = await worker.fetch(new Request("https://studio.example/manifest.webmanifest"), bindings, createExecutionContext());
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("application/manifest+json");
    expect(await response.json()).toMatchObject({ name: "Northwind Studio", short_name: "Northwind", icons: [{ src: "/studio-icon.svg" }] });
  });

  it("does not load the Zellink logo for a neutral studio invoice", async () => {
    const fetchLogo = vi.fn();
    const neutral = { ...env, STUDIO_NAME: "Northwind Studio", INVOICE_LOGO_PATH: "", ASSETS: { fetch: fetchLogo } } as unknown as Bindings;
    const pdf = await invoicePdf({ state: "draft", due_on: "2026-12-31", snapshot_json: "{}", organization_id: "client", lines_json: "[]", subtotal_minor: 0, tax_bps: 0, total_minor: 0, currency: "USD" }, neutral);
    expect(pdf.byteLength).toBeGreaterThan(0);
    expect(fetchLogo).not.toHaveBeenCalled();
  });
});
