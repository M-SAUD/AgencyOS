import { env } from "cloudflare:workers";
import { createExecutionContext } from "cloudflare:test";
import { describe, it, expect } from "vitest";
import worker from "../worker/index";
import { newId, sessionCookie, sha256 } from "../worker/security";
import { nextPeriod, invoiceTotal, generateInvoices } from "../worker/commerce";
import { addBusinessDays, businessDaysBetween } from "../worker/calendar";
import { studioScheduled } from "../worker/studio";

async function user(role = "admin") {
  const id = newId(),
    raw = newId();
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO app_users(id,email,display_name,global_role) VALUES(?,?,?,?)",
    ).bind(id, `${id}@test.invalid`, "Commerce test", role),
    env.DB.prepare(
      "INSERT INTO auth_sessions(id,user_id,token_hash,expires_at) VALUES(?,?,?,strftime('%Y-%m-%dT%H:%M:%fZ','now','+1 day'))",
    ).bind(newId(), id, await sha256(raw)),
  ]);
  return { id, cookie: sessionCookie(raw, "test", env.SESSION_COOKIE_STEM).split(";")[0]! };
}
async function req(
  cookie: string,
  path: string,
  method = "GET",
  body?: unknown,
) {
  return worker.fetch(
    new Request("https://zellink.test" + path, {
      method,
      headers: {
        Cookie: cookie,
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    }),
    env,
    createExecutionContext(),
  );
}
async function fixture() {
  const a = await user(),
    owner = await user("client"),
    org = newId(),
    project = newId();
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO organizations(id,name,status) VALUES(?,'Commerce client','active')",
    ).bind(org),
    env.DB.prepare(
      "INSERT INTO memberships(organization_id,user_id,client_role,can_manage_billing) VALUES(?,?,'owner',1)",
    ).bind(org, owner.id),
    env.DB.prepare(
      "INSERT INTO projects(id,organization_id,name,created_by) VALUES(?,?,'Commerce project',?)",
    ).bind(project, org, a.id),
  ]);
  return { a, owner, org, project };
}
const terms = {
  description: "Approved test scope",
  priceMinor: 10000,
  currency: "USD",
  interval: "monthly",
  lanes: 2,
  services: ["Design"],
  turnaroundDays: 3,
  durationMonths: null,
  pricing: "fixed",
  percentage: 25,
  taxBps: 0,
};
async function product(
  cookie: string,
  kind = "base",
  extra: Record<string, unknown> = {},
) {
  const r = await req(cookie, "/api/products", "POST", {
    name: "Acceptance product",
    kind,
    terms: { ...terms, ...extra },
  });
  expect(r.status, await r.clone().text()).toBe(201);
  return r.json() as Promise<{ id: string; versionId: string }>;
}
describe("studio commerce and permissions", () => {
  it("keeps an invoice in draft if a named studio has no production app URL", async () => {
    const f = await fixture();
    const draft = await req(f.a.cookie, `/api/orgs/${f.org}/invoices`, "POST", {
      currency: "USD", lines: [{ description: "Project", quantity: 1, unitMinor: 10000 }],
      taxBps: 0, dueOn: "2026-12-31", key: newId(),
    });
    expect(draft.status).toBe(201);
    const { id } = await draft.json() as { id: string };
    const studio = await env.DB.prepare("SELECT details_json FROM company_settings WHERE scope_id='studio'").first<{ details_json: string }>();
    await env.DB.batch([
      env.DB.prepare("UPDATE company_settings SET details_json=? WHERE scope_id='studio'").bind(JSON.stringify({ legalName: "Studio", address: "Studio address", paymentInstructions: "Bank transfer" })),
      env.DB.prepare("INSERT INTO company_settings(scope_id,details_json) VALUES(?,?)").bind(f.org, JSON.stringify({ legalName: "Client", address: "Client address", billingEmail: "billing@example.test" })),
    ]);
    try {
      const response = await worker.fetch(new Request(`https://studio.example/api/orgs/${f.org}/invoices/${id}/issue`, {
        method: "POST", headers: { Cookie: f.a.cookie, "Content-Type": "application/json" }, body: "{}",
      }), { ...env, APP_MODE: "production", STUDIO_NAME: "Northwind", APP_URL: undefined }, createExecutionContext());
      expect(response.status).toBe(500);
      expect(await env.DB.prepare("SELECT state,number FROM invoices WHERE id=?").bind(id).first()).toMatchObject({ state: "draft", number: null });
    } finally {
      await env.DB.prepare("UPDATE company_settings SET details_json=? WHERE scope_id='studio'").bind(studio!.details_json).run();
    }
  });
  it("limits the service menu to assigned active agreement snapshots and active add-ons", async () => {
    const f = await fixture();
    const other = await fixture();
    const base = await product(f.a.cookie);
    const addon = await product(f.a.cookie, "addon", { services: ["Motion", " design "] });
    const extras = { startsOn: "2026-01-01", renewal: "auto", reason: "Approved account scope" };
    const create = async (version: string, parentId?: string, projectId?: string) => {
      const response = await req(f.a.cookie, `/api/orgs/${f.org}/agreements`, "POST", {
        productVersionId: version, parentId, projectId, ...extras,
      });
      expect(response.status, await response.clone().text()).toBe(201);
      return (await response.json() as { id: string }).id;
    };
    const activate = async (id: string) => {
      const response = await req(f.a.cookie, `/api/orgs/${f.org}/agreements/${id}`, "PATCH", {
        state: "active", expectedVersion: 1, reason: "Begin approved services",
      });
      expect(response.status, await response.clone().text()).toBe(200);
    };
    const baseId = await create(base.versionId);
    await activate(baseId);
    const addonId = await create(addon.versionId, baseId);
    const menu = (cookie = f.owner.cookie) => req(cookie, `/api/orgs/${f.org}/pools`);
    expect(await (await menu()).json()).toMatchObject({ pools: [{ services: ["Design"] }] });
    await activate(addonId);
    expect(await (await menu()).json()).toMatchObject({ pools: [{ services: ["Design", "Motion"] }] });
    expect((await menu(other.owner.cookie)).status).toBe(404);
    const newVersion = await req(f.a.cookie, "/api/products", "POST", {
      productId: base.id, name: "Acceptance product", kind: "base", terms: { ...terms, services: ["Web"] },
    });
    expect(newVersion.status).toBe(201);
    expect(await (await menu()).json()).toMatchObject({ pools: [{ services: ["Design", "Motion"] }] });

    const otherProject = newId();
    await env.DB.batch([
      env.DB.prepare("INSERT INTO projects(id,organization_id,name,created_by) VALUES(?,?,'Second project',?)").bind(otherProject, f.org, f.a.id),
      env.DB.prepare("INSERT INTO onboarding_records(id,organization_id,status,created_by) VALUES(?,?,'complete',?)").bind(newId(), f.org, f.owner.id),
    ]);
    const scoped = await product(f.a.cookie, "addon", { services: ["Brand audit"] });
    const scopedId = await create(scoped.versionId, baseId, f.project);
    await activate(scopedId);
    const projectMenu = (id: string) => req(f.owner.cookie, `/api/orgs/${f.org}/pools?projectId=${id}`);
    expect(await (await projectMenu(f.project)).json()).toMatchObject({ pools: [{ services: expect.arrayContaining(["Design", "Motion", "Brand audit"]) }] });
    expect(await (await projectMenu(otherProject)).json()).toMatchObject({ pools: [{ services: ["Design", "Motion"] }] });
    expect((await projectMenu(other.project)).status).toBe(404);
    const requestPath = `/api/orgs/${f.org}/requests`;
    const input = { title: "Scoped brand audit", serviceType: "Brand audit", capacityPoolId: baseId, submit: false };
    const unrelated = await req(f.owner.cookie, requestPath, "POST", { ...input, projectId: otherProject });
    expect(await unrelated.json()).toEqual({ error: "service_not_in_agreement" });
    const request = await req(f.owner.cookie, requestPath, "POST", { ...input, projectId: f.project });
    expect(request.status).toBe(201);
    const { request: draft } = await request.json() as { request: { id: string; version: number } };
    const ended = await req(f.a.cookie, `/api/orgs/${f.org}/agreements/${scopedId}`, "PATCH", {
      state: "ended", expectedVersion: 2, reason: "End the scoped add-on",
    });
    expect(ended.status, await ended.clone().text()).toBe(200);
    const stale = await req(f.owner.cookie, `${requestPath}/${draft.id}/transition`, "POST", { toStatus: "submitted", expectedVersion: draft.version });
    expect(await stale.json()).toEqual({ error: "service_not_in_agreement" });
    expect(await (await projectMenu(f.project)).json()).toMatchObject({ pools: [{ services: ["Design", "Motion"] }] });
  });

  it("keeps minor-unit invoice math and leap-year billing dates correct", () => {
    expect(
      invoiceTotal(
        [{ description: "Work", quantity: 3, unitMinor: 1999 }],
        750,
      ),
    ).toEqual({ subtotal: 5997, total: 6447 });
    expect(nextPeriod("2028-01-31", "monthly")).toBe("2028-02-29");
    expect(nextPeriod("2028-02-29", "annual")).toBe("2029-02-28");
    expect(
      addBusinessDays("2026-11-27", 2, [1, 2, 3, 4, 5], ["2026-11-30"]),
    ).toBe("2026-12-02");
    expect(
      businessDaysBetween(
        "2026-11-27",
        "2026-12-02",
        [1, 2, 3, 4, 5],
        ["2026-11-30"],
      ),
    ).toBe(2);
  });
  it("allows profile edits without allowing role escalation", async () => {
    const a = await user("specialist");
    const r = await req(a.cookie, "/api/profile", "PATCH", {
      displayName: "Updated name",
      jobTitle: "Lead designer",
      globalRole: "super_admin",
    });
    expect(r.status).toBe(200);
    expect(
      await env.DB.prepare(
        "SELECT display_name,job_title,global_role FROM app_users WHERE id=?",
      )
        .bind(a.id)
        .first(),
    ).toMatchObject({
      display_name: "Updated name",
      job_title: "Lead designer",
      global_role: "specialist",
    });
  });
  it("denies product creation to clients and company reads across tenants", async () => {
    const f = await fixture(),
      other = await fixture();
    expect(
      (
        await req(f.owner.cookie, "/api/products", "POST", {
          name: "Forbidden",
          kind: "base",
          terms,
        })
      ).status,
    ).toBe(403);
    expect(
      (await req(f.owner.cookie, `/api/settings/${other.org}`)).status,
    ).toBe(404);
    expect(
      (await req(f.owner.cookie, `/api/orgs/${other.org}/invoices`)).status,
    ).toBe(403);
  });
  it("publishes immutable versions and snapshots agreed terms", async () => {
    const f = await fixture(),
      p = await product(f.a.cookie);
    const result = await req(
      f.a.cookie,
      `/api/orgs/${f.org}/agreements`,
      "POST",
      {
        productVersionId: p.versionId,
        startsOn: "2026-01-01",
        renewal: "auto",
        reason: "Approved terms",
      },
    );
    expect(result.status).toBe(201);
    const a = (await result.json()) as { id: string };
    expect(
      (
        await req(f.a.cookie, "/api/products", "POST", {
          productId: p.id,
          name: "Acceptance product",
          kind: "base",
          terms: { ...terms, priceMinor: 20000, lanes: 5 },
        })
      ).status,
    ).toBe(201);
    const row = await env.DB.prepare(
      "SELECT terms_json FROM agreements WHERE id=?",
    )
      .bind(a.id)
      .first<{ terms_json: string }>();
    expect(JSON.parse(row!.terms_json)).toMatchObject({
      priceMinor: 10000,
      lanes: 2,
    });
    await expect(
      env.DB.prepare("UPDATE product_versions SET terms_json='{}' WHERE id=?")
        .bind(p.versionId)
        .run(),
    ).rejects.toThrow(/immutable/);
  });
  it("requires balanced one-off milestones and payment before activation", async () => {
    const f = await fixture(),
      p = await product(f.a.cookie, "one_off", { interval: "one_off" }),
      body = {
        productVersionId: p.versionId,
        projectId: f.project,
        startsOn: "2026-01-01",
        renewal: "end",
        reason: "Project signed",
        milestones: [
          {
            name: "Deposit",
            amountMinor: 5000,
            dueOn: "2026-01-01",
            requiredToStart: true,
          },
        ],
      };
    expect(
      (await req(f.a.cookie, `/api/orgs/${f.org}/agreements`, "POST", body))
        .status,
    ).toBe(400);
    body.milestones.push({
      name: "Final",
      amountMinor: 5000,
      dueOn: "2026-12-31",
      requiredToStart: false,
    });
    const created = await req(
      f.a.cookie,
      `/api/orgs/${f.org}/agreements`,
      "POST",
      body,
    );
    expect(created.status).toBe(201);
    const agreement = (await created.json()) as { id: string };
    expect(
      (
        await req(
          f.a.cookie,
          `/api/orgs/${f.org}/agreements/${agreement.id}`,
          "PATCH",
          { state: "active", expectedVersion: 1, reason: "Start work" },
        )
      ).status,
    ).toBe(409);
    await generateInvoices(env, f.org);
    await generateInvoices(env, f.org);
    const count = await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM invoices WHERE agreement_id=?",
    )
      .bind(agreement.id)
      .first<{ n: number }>();
    expect(count?.n).toBe(1);
    const final = await env.DB.prepare(
      "SELECT id FROM agreement_milestones WHERE agreement_id=? AND required_to_start=0",
    )
      .bind(agreement.id)
      .first<{ id: string }>();
    expect(
      (
        await req(
          f.a.cookie,
          `/api/orgs/${f.org}/milestones/${final!.id}/ready`,
          "POST",
          {},
        )
      ).status,
    ).toBe(200);
    expect(
      (
        await env.DB.prepare(
          "SELECT COUNT(*) AS n FROM invoices WHERE agreement_id=?",
        )
          .bind(agreement.id)
          .first<{ n: number }>()
      )?.n,
    ).toBe(2);
  });
  it("requires explicit pause billing choices and rejects stale agreement changes", async () => {
    const f = await fixture(),
      p = await product(f.a.cookie);
    const created = await req(
      f.a.cookie,
      `/api/orgs/${f.org}/agreements`,
      "POST",
      {
        productVersionId: p.versionId,
        startsOn: "2026-01-01",
        renewal: "auto",
        reason: "Signed",
      },
    );
    const { id } = (await created.json()) as { id: string };
    expect(
      (
        await req(f.a.cookie, `/api/orgs/${f.org}/agreements/${id}`, "PATCH", {
          state: "active",
          expectedVersion: 1,
          reason: "Approved credit",
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await req(f.a.cookie, `/api/orgs/${f.org}/agreements/${id}`, "PATCH", {
          state: "paused",
          expectedVersion: 1,
          reason: "Stale",
        })
      ).status,
    ).toBe(409);
    expect(
      (
        await req(f.a.cookie, `/api/orgs/${f.org}/agreements/${id}`, "PATCH", {
          state: "paused",
          expectedVersion: 2,
          reason: "Pause work",
        })
      ).status,
    ).toBe(400);
  });
  it("blocks issue until company details are configured and rejects overpayments", async () => {
    const f = await fixture();
    const draft = await req(f.a.cookie, `/api/orgs/${f.org}/invoices`, "POST", {
      currency: "USD",
      lines: [{ description: "Project", quantity: 1, unitMinor: 10000 }],
      taxBps: 0,
      dueOn: "2026-12-31",
      key: newId(),
    });
    expect(draft.status).toBe(201);
    const { id } = (await draft.json()) as { id: string };
    expect(
      (
        await req(
          f.a.cookie,
          `/api/orgs/${f.org}/invoices/${id}/issue`,
          "POST",
          {},
        )
      ).status,
    ).toBe(409);
    const studioSettings = await env.DB.prepare("SELECT details_json FROM company_settings WHERE scope_id='studio'")
      .first<{ details_json: string }>();
    await env.DB.batch([
      env.DB.prepare("UPDATE company_settings SET details_json=? WHERE scope_id='studio'")
        .bind(JSON.stringify({ legalName: "Studio", address: "Studio address", paymentInstructions: "Bank transfer" })),
      env.DB.prepare(`INSERT INTO company_settings(scope_id,details_json) VALUES(?,?)
        ON CONFLICT(scope_id) DO UPDATE SET details_json=excluded.details_json`)
        .bind(f.org, JSON.stringify({ legalName: "Client", address: "Client address", billingEmail: "billing@example.test" })),
    ]);
    try {
      const issued = await req(f.a.cookie, `/api/orgs/${f.org}/invoices/${id}/issue`, "POST", {});
      expect(issued.status, await issued.clone().text()).toBe(200);
      expect(await env.DB.prepare("SELECT event_key,json_extract(payload_json,'$.to') AS recipient,json_extract(payload_json,'$.path') AS path FROM notification_outbox WHERE event_key=?")
        .bind(`workflow:invoice_issued:${id}`).first()).toEqual({
          event_key: `workflow:invoice_issued:${id}`,
          recipient: "billing@example.test",
          path: `/app/clients/${f.org}/invoices/${id}`,
        });
      expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM notifications WHERE organization_id=? AND user_id=? AND event_key=?")
        .bind(f.org, f.owner.id, `billing:${id}:invoice_issued:${id}:${f.owner.id}`).first<number>("n")).toBe(1);
      await env.DB.prepare("UPDATE notification_outbox SET created_at='2000-01-01T00:00:00.000Z',next_attempt_at=NULL WHERE event_key=?")
        .bind(`workflow:invoice_issued:${id}`).run();
      await studioScheduled({ ...env, APP_MODE: "development" }, "manual");
      expect(await env.DB.prepare("SELECT state FROM notification_outbox WHERE event_key=?")
        .bind(`workflow:invoice_issued:${id}`).first()).toEqual({ state: "sent" });

    const pay = {
      amountMinor: 7500,
      paidOn: "2026-11-29",
      reference: "Bank reference",
      key: newId(),
    };
    expect(
      (
        await req(
          f.a.cookie,
          `/api/orgs/${f.org}/invoices/${id}/payment`,
          "POST",
          pay,
        )
      ).status,
    ).toBe(200);
    const paymentEvent = await env.DB.prepare(`SELECT event_key,payload_json FROM notification_outbox
      WHERE json_extract(payload_json,'$.workflowEvent')='payment_recorded' AND json_extract(payload_json,'$.invoiceId')=?`)
      .bind(id).first<{ event_key: string; payload_json: string }>();
    expect(paymentEvent!.event_key).toMatch(/^workflow:payment_recorded:/u);
    expect(JSON.parse(paymentEvent!.payload_json)).toMatchObject({
      to: "billing@example.test",
      invoiceId: id,
      workflowEvent: "payment_recorded",
      path: `/app/clients/${f.org}/invoices/${id}`,
    });
    expect(paymentEvent!.payload_json).not.toContain("Bank reference");
    const paymentPayload = JSON.parse(paymentEvent!.payload_json) as { paymentId: string };
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM notifications WHERE organization_id=? AND user_id=? AND event_key=?")
      .bind(f.org, f.owner.id, `billing:${id}:payment_recorded:${paymentPayload.paymentId}:${f.owner.id}`).first<number>("n")).toBe(1);
    expect(
      (
        await req(
          f.a.cookie,
          `/api/orgs/${f.org}/invoices/${id}/payment`,
          "POST",
          pay,
        )
      ).status,
    ).toBe(200);
    expect(
      (
        await req(
          f.a.cookie,
          `/api/orgs/${f.org}/invoices/${id}/payment`,
          "POST",
          { ...pay, key: newId(), amountMinor: 3000 },
        )
      ).status,
    ).toBe(409);
    await expect(
      env.DB.prepare("UPDATE invoices SET total_minor=1 WHERE id=?")
        .bind(id)
        .run(),
    ).rejects.toThrow(/immutable/);
    const paymentEventKey = paymentEvent!.event_key;
    await env.DB.batch([
      env.DB.prepare("UPDATE memberships SET client_role='member',can_manage_billing=0 WHERE organization_id=? AND user_id=?")
        .bind(f.org, f.owner.id),
      env.DB.prepare("UPDATE notification_outbox SET created_at='2000-01-01T00:00:00.000Z',next_attempt_at=NULL WHERE event_key IN (?,?)")
        .bind(`workflow:invoice_issued:${id}`, paymentEventKey),
    ]);
    const inbox = await req(f.owner.cookie, "/api/notifications");
    expect(await inbox.text()).not.toContain(`billing:${id}:`);
    await studioScheduled({ ...env, APP_MODE: "development" }, "manual");
    expect(await env.DB.prepare("SELECT state,payload_json FROM notification_outbox WHERE event_key=?")
      .bind(paymentEventKey).first()).toEqual({ state: "skipped", payload_json: "{}" });
    } finally {
      if (studioSettings) await env.DB.prepare("UPDATE company_settings SET details_json=? WHERE scope_id='studio'")
        .bind(studioSettings.details_json).run();
    }
  });
  it("blocks demo authentication outside development and malformed avatar formats", async () => {
    expect(
      (await req("", "/api/auth/demo", "POST", { userId: "demo-admin" }))
        .status,
    ).toBe(404);
    const a = await user();
    const result = await req(a.cookie, "/api/profile", "PATCH", {
      displayName: "",
      jobTitle: "Designer",
    });
    expect(result.status).toBe(400);
  });
  it("consumes a reset token once and revokes previous sessions", async () => {
    const a = await user("client"),
      token = newId() + newId();
    await env.DB.prepare(
      "INSERT INTO account_tokens(id,user_id,token_hash,purpose,expires_at) VALUES(?,?,?,'reset',?)",
    )
      .bind(
        newId(),
        a.id,
        await sha256(token),
        new Date(Date.now() + 60000).toISOString(),
      )
      .run();
    const data = { token, password: "A-test-only-password-2026!" };
    expect((await req("", "/api/auth/accept-token", "POST", data)).status).toBe(
      200,
    );
    expect((await req("", "/api/auth/accept-token", "POST", data)).status).toBe(
      409,
    );
    expect((await req(a.cookie, "/api/profile")).status).toBe(401);
  });
  it("rejects cross-project capacity and task production before lane allocation", async () => {
    const f = await fixture(),
      p = await product(f.a.cookie, "one_off", { interval: "one_off" }),
      specialist = await user("specialist");
    const result = await req(
      f.a.cookie,
      `/api/orgs/${f.org}/agreements`,
      "POST",
      {
        productVersionId: p.versionId,
        projectId: f.project,
        startsOn: "2026-01-01",
        renewal: "end",
        reason: "Signed one-off",
        milestones: [
          {
            name: "Final",
            amountMinor: 10000,
            dueOn: "2026-12-31",
            requiredToStart: false,
          },
        ],
      },
    );
    const a = (await result.json()) as { id: string };
    expect(
      (
        await req(
          f.a.cookie,
          `/api/orgs/${f.org}/agreements/${a.id}`,
          "PATCH",
          {
            state: "active",
            expectedVersion: 1,
            reason: "Approved credit terms",
          },
        )
      ).status,
    ).toBe(200);
    const other = newId();
    await env.DB.prepare(
      "INSERT INTO projects(id,organization_id,name,created_by) VALUES(?,?,'Different project',?)",
    )
      .bind(other, f.org, f.a.id)
      .run();
    await expect(
      env.DB.prepare(
        "INSERT INTO requests(id,organization_id,project_id,title,status,created_by,capacity_pool_id) VALUES(?,?,?,'Out of scope','queued',?,?)",
      )
        .bind(newId(), f.org, other, f.a.id, a.id)
        .run(),
    ).rejects.toThrow(/scope_mismatch/);
    const request = newId(),
      task = newId();
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO requests(id,organization_id,project_id,title,status,created_by,capacity_pool_id) VALUES(?,?,?,'Within scope','queued',?,?)",
      ).bind(request, f.org, f.project, f.a.id, a.id),
      env.DB.prepare(
        "INSERT INTO specialist_tasks(id,organization_id,request_id,title,status,created_by) VALUES(?,?,?,'Design task','assigned',?)",
      ).bind(task, f.org, request, f.a.id),
      env.DB.prepare(
        "INSERT INTO task_assignments(id,organization_id,task_id,specialist_user_id,assigned_by,reason) VALUES(?,?,?,?,?,'Test assignment')",
      ).bind(newId(), f.org, task, specialist.id, f.a.id),
    ]);
    expect(
      (
        await req(
          specialist.cookie,
          `/api/orgs/${f.org}/tasks/${task}`,
          "PATCH",
          { status: "in_progress", expectedVersion: 1 },
        )
      ).status,
    ).toBe(409);
  });
  it("keeps occupied high-numbered lanes after a downgrade and blocks more starts", async () => {
    const f = await fixture(),
      p = await product(f.a.cookie),
      created = await req(f.a.cookie, `/api/orgs/${f.org}/agreements`, "POST", {
        productVersionId: p.versionId,
        startsOn: "2026-01-01",
        renewal: "auto",
        reason: "Capacity test",
      }),
      a = (await created.json()) as { id: string };
    expect(
      (
        await req(
          f.a.cookie,
          `/api/orgs/${f.org}/agreements/${a.id}`,
          "PATCH",
          { state: "active", expectedVersion: 1, reason: "Capacity approved" },
        )
      ).status,
    ).toBe(200);
    const ids = [newId(), newId(), newId()];
    for (const id of ids)
      await env.DB.prepare(
        "INSERT INTO requests(id,organization_id,project_id,title,status,created_by,capacity_pool_id) VALUES(?,?,?,'Capacity work','queued',?,?)",
      )
        .bind(id, f.org, f.project, f.a.id, a.id)
        .run();
    for (let i = 0; i < 2; i++)
      await env.DB.prepare(
        "INSERT INTO lane_allocations(id,organization_id,request_id,lane_number,allocated_by,capacity_pool_id) VALUES(?,?,?,?,?,?)",
      )
        .bind(newId(), f.org, ids[i], i + 1, f.a.id, a.id)
        .run();
    await env.DB.prepare("UPDATE capacity_pools SET lanes=1 WHERE id=?")
      .bind(a.id)
      .run();
    await expect(
      env.DB.prepare(
        "INSERT INTO lane_allocations(id,organization_id,request_id,lane_number,allocated_by,capacity_pool_id) VALUES(?,?,?,1,?,?)",
      )
        .bind(newId(), f.org, ids[2], f.a.id, a.id)
        .run(),
    ).rejects.toThrow(/lane_unavailable/);
    expect(
      (
        await env.DB.prepare(
          "SELECT COUNT(*) AS n FROM lane_allocations WHERE capacity_pool_id=? AND released_at IS NULL",
        )
          .bind(a.id)
          .first<{ n: number }>()
      )?.n,
    ).toBe(2);
  });
});
