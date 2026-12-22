import { studioCalendar, calendarDay } from "./calendar";
import { Hono } from "hono";
import { z } from "zod";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { newId } from "./security";
import { studioIdentity } from "./studio-identity";
import { queueWorkflowNotification } from "./workflow-notifications";
import type { AppEnv, Actor, Bindings } from "./types";

const router = new Hono<AppEnv>();
const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine(
    (v) =>
      !Number.isNaN(Date.parse(v)) &&
      new Date(v).toISOString().slice(0, 10) === v,
  );
export const termsSchema = z.object({
  description: z.string().max(5000).default(""),
  currency: z.string().regex(/^[A-Z]{3}$/),
  priceMinor: z.number().int().min(0).max(100_000_000_000),
  interval: z.enum(["monthly", "annual", "one_off"]),
  lanes: z.number().int().min(0).max(100),
  services: z.array(z.string().trim().min(1).max(120)).max(100).default([]),
  turnaroundDays: z.number().int().min(1).max(365).nullable().default(null),
  durationMonths: z.number().int().min(1).max(120).nullable().default(null),
  pricing: z.enum(["fixed", "percentage"]).default("fixed"),
  percentage: z.number().min(0).max(100).default(25),
  taxBps: z.number().int().min(0).max(10000),
});
export type Terms = z.infer<typeof termsSchema>;
type Agreement = {
  id: string;
  organization_id: string;
  product_version_id: string;
  kind: string;
  parent_id: string | null;
  project_id: string | null;
  name: string;
  terms_json: string;
  state: string;
  starts_on: string;
  ends_on: string | null;
  next_bill_on: string | null;
  renewal: string;
  pause_billing: string | null;
  resume_on: string | null;
  version: number;
  billing_anchor_day?: number | null;
};
const admin = (a: Actor | undefined) =>
  a && ["admin", "super_admin"].includes(a.globalRole);
export const today = async (env: Bindings) => calendarDay(new Date(), (await studioCalendar(env)).timezone);
export function nextPeriod(
  day: string,
  interval: string,
  anchor?: number,
): string {
  const d = new Date(day + "T12:00:00Z"),
    targetMonth = d.getUTCMonth() + (interval === "annual" ? 12 : 1),
    target = new Date(Date.UTC(d.getUTCFullYear(), targetMonth + 1, 0, 12));
  target.setUTCDate(Math.min(anchor ?? d.getUTCDate(), target.getUTCDate()));
  return target.toISOString().slice(0, 10);
}
export async function audit(
  env: Bindings,
  actor: string,
  org: string | null,
  action: string,
  id: string,
  reason: string,
  after: unknown,
) {
  await env.DB.prepare(
    "INSERT INTO audit_events(id,actor_user_id,organization_id,action,subject_type,subject_id,reason,after_json) VALUES(?,?,?,?,?,?,?,?)",
  )
    .bind(
      newId(),
      actor,
      org,
      action,
      "studio",
      id,
      reason,
      JSON.stringify(after),
    )
    .run();
}
async function billingAccess(env: Bindings, a: Actor, org: string) {
  if (admin(a)) return true;
  if (a.globalRole !== "client") return false;
  return Boolean(
    await env.DB.prepare(
      "SELECT 1 FROM memberships WHERE organization_id=? AND user_id=? AND (client_role='owner' OR can_manage_billing=1)",
    )
      .bind(org, a.id)
      .first(),
  );
}
router.get("/api/products", async (c) => {
  const a = c.get("actor");
  if (!a) return c.json({ error: "unauthorized" }, 401);
  if (!admin(a)) return c.json({ error: "forbidden" }, 403);
  const rows = await c.env.DB.prepare(
    "SELECT p.*,v.id AS version_id,v.number,v.terms_json FROM products p JOIN product_versions v ON v.product_id=p.id WHERE v.number=(SELECT MAX(number) FROM product_versions WHERE product_id=p.id) ORDER BY p.created_at DESC",
  ).all();
  return c.json({
    products: rows.results.map((r) => ({
      ...r,
      terms: JSON.parse(String(r.terms_json)),
    })),
  });
});
router.post("/api/products", async (c) => {
  const a = c.get("actor");
  if (!a) return c.json({ error: "unauthorized" }, 401);
  if (!admin(a)) return c.json({ error: "forbidden" }, 403);
  const p = z
    .object({
      name: z.string().trim().min(2).max(120),
      kind: z.enum(["base", "addon", "one_off"]),
      terms: termsSchema,
      productId: z.string().optional(),
    })
    .safeParse(await c.req.json());
  if (!p.success)
    return c.json(
      { error: "invalid_product", details: p.error.flatten() },
      400,
    );
  const d = p.data;
  try {
    if (
      new Intl.NumberFormat("en", {
        style: "currency",
        currency: d.terms.currency,
      }).resolvedOptions().maximumFractionDigits !== 2
    )
      return c.json(
        { error: "currency_requires_supported_two_decimal_unit" },
        400,
      );
  } catch {
    return c.json({ error: "invalid_currency" }, 400);
  }
  if (d.kind === "addon" && d.terms.lanes > 0 && d.terms.interval !== "monthly")
    return c.json({ error: "extra_lane_addons_bill_monthly" }, 400);
  if (
    (d.kind === "one_off") !== (d.terms.interval === "one_off") ||
    (d.kind !== "addon" && d.terms.lanes < 1) ||
    (d.kind !== "addon" && d.terms.pricing === "percentage")
  )
    return c.json({ error: "incompatible_product_terms" }, 400);
  const existing = d.productId
    ? await c.env.DB.prepare("SELECT * FROM products WHERE id=? AND archived=0")
        .bind(d.productId)
        .first<{ id: string; kind: string }>()
    : null;
  if (d.productId && (!existing || existing.kind !== d.kind))
    return c.json({ error: "product_not_available" }, 409);
  const id = existing?.id ?? newId(),
    versionId = newId();
  await c.env.DB.batch([
    c.env.DB.prepare(
      "INSERT OR IGNORE INTO products(id,name,kind,created_by) VALUES(?,?,?,?)",
    ).bind(id, d.name, d.kind, a.id),
    c.env.DB.prepare("UPDATE products SET name=? WHERE id=?").bind(d.name, id),
    c.env.DB.prepare(
      "INSERT INTO product_versions(id,product_id,number,terms_json,created_by) SELECT ?,?,COALESCE(MAX(number),0)+1,?,? FROM product_versions WHERE product_id=?",
    ).bind(versionId, id, JSON.stringify(d.terms), a.id, id),
  ]);
  await audit(
    c.env,
    a.id,
    null,
    "product_version_published",
    versionId,
    "Published immutable product terms",
    d,
  );
  return c.json({ id, versionId }, 201);
});
router.patch("/api/products/:id", async (c) => {
  const a = c.get("actor");
  if (!a) return c.json({ error: "unauthorized" }, 401);
  if (!admin(a)) return c.json({ error: "forbidden" }, 403);
  const p = z.object({ archived: z.boolean() }).safeParse(await c.req.json());
  if (!p.success) return c.json({ error: "invalid_product" }, 400);
  await c.env.DB.prepare("UPDATE products SET archived=? WHERE id=?")
    .bind(Number(p.data.archived), c.req.param("id"))
    .run();
  return c.json({ ok: true });
});
router.get("/api/orgs/:org/agreements", async (c) => {
  const a = c.get("actor"),
    org = c.req.param("org");
  if (!a) return c.json({ error: "unauthorized" }, 401);
  if (!(await billingAccess(c.env, a, org)))
    return c.json({ error: "forbidden" }, 403);
  const agreements = await c.env.DB.prepare(
    "SELECT * FROM agreements WHERE organization_id=? ORDER BY created_at DESC",
  )
    .bind(org)
    .all();
  const milestones = await c.env.DB.prepare(
    "SELECT m.* FROM agreement_milestones m JOIN agreements a ON a.id=m.agreement_id WHERE a.organization_id=?",
  )
    .bind(org)
    .all();
  const changes = await c.env.DB.prepare(
    "SELECT ch.* FROM change_orders ch JOIN agreements a ON a.id=ch.agreement_id WHERE a.organization_id=?",
  )
    .bind(org)
    .all();
  return c.json({
    agreements: agreements.results.map((r) => ({
      ...r,
      terms: JSON.parse(String(r.terms_json)),
    })),
    milestones: milestones.results,
    changes: changes.results,
  });
});
router.post("/api/orgs/:org/agreements", async (c) => {
  const a = c.get("actor"),
    org = c.req.param("org");
  if (!a) return c.json({ error: "unauthorized" }, 401);
  if (!admin(a)) return c.json({ error: "forbidden" }, 403);
  const p = z
    .object({
      productVersionId: z.string(),
      projectId: z.string().nullable().default(null),
      parentId: z.string().nullable().default(null),
      startsOn: date,
      endsOn: date.nullable().default(null),
      renewal: z.enum(["end", "auto"]),
      reason: z.string().trim().min(3).max(500),
      milestones: z
        .array(
          z.object({
            name: z.string().min(1).max(120),
            amountMinor: z.number().int().min(0),
            dueOn: date,
            requiredToStart: z.boolean(),
            trigger: z.enum(["acceptance", "delivery", "manual"]).optional(),
          }),
        )
        .max(30)
        .default([]),
    })
    .safeParse(await c.req.json());
  if (!p.success) return c.json({ error: "invalid_agreement" }, 400);
  const d = p.data;
  const pv = await c.env.DB.prepare(
    "SELECT v.*,p.name,p.kind FROM product_versions v JOIN products p ON p.id=v.product_id WHERE v.id=? AND p.archived=0",
  )
    .bind(d.productVersionId)
    .first<{ id: string; name: string; kind: string; terms_json: string }>();
  if (!pv) return c.json({ error: "product_not_available" }, 404);
  const valid = termsSchema.safeParse(JSON.parse(pv.terms_json));
  if (!valid.success) return c.json({ error: "commercial_terms_missing" }, 409);
  const terms = valid.data;
  if (pv.kind === "one_off" && d.renewal !== "end")
    return c.json({ error: "one_off_agreements_do_not_auto_renew" }, 400);
  if (d.endsOn && d.endsOn < d.startsOn)
    return c.json({ error: "end_before_start" }, 400);
  if (
    pv.kind === "one_off" &&
    (!d.projectId ||
      !d.milestones.length ||
      d.milestones.reduce((s, m) => s + m.amountMinor, 0) !== terms.priceMinor)
  )
    return c.json(
      { error: "one_off_requires_project_and_balanced_milestones" },
      400,
    );
  if (
    d.projectId &&
    !(await c.env.DB.prepare(
      "SELECT 1 FROM projects WHERE id=? AND organization_id=? AND state<>'closed'",
    )
      .bind(d.projectId, org)
      .first())
  )
    return c.json({ error: "project_not_found" }, 404);
  if (pv.kind === "addon") {
    const base = await c.env.DB.prepare(
      "SELECT * FROM agreements WHERE id=? AND organization_id=? AND kind='base' AND state NOT IN ('ended','cancelled')",
    )
      .bind(d.parentId, org)
      .first<Agreement>();
    if (!base) return c.json({ error: "base_agreement_required" }, 400);
    if (base.project_id && d.projectId && base.project_id !== d.projectId)
      return c.json({ error: "addon_project_outside_base_agreement" }, 400);
    const bt = JSON.parse(base.terms_json) as Terms;
    if (bt.currency !== terms.currency)
      return c.json({ error: "currency_mismatch" }, 400);
    if (terms.pricing === "percentage") {
      terms.priceMinor = Math.round(
        ((bt.interval === "annual" ? bt.priceMinor / 12 : bt.priceMinor) *
          terms.percentage) /
          100,
      );
    }
  } else if (d.parentId)
    return c.json({ error: "parent_only_for_addons" }, 400);
  let end = d.endsOn;
  if (!end && terms.durationMonths) {
    end = d.startsOn;
    for (let n = 0; n < terms.durationMonths; n++)
      end = nextPeriod(end, "monthly", Number(d.startsOn.slice(8)));
  }
  const id = newId();
  await c.env.DB.batch([
    c.env.DB.prepare(
      "INSERT INTO agreements(id,organization_id,product_version_id,kind,parent_id,project_id,name,terms_json,starts_on,ends_on,next_bill_on,renewal,reason,created_by,billing_anchor_day) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
    ).bind(
      id,
      org,
      pv.id,
      pv.kind,
      d.parentId,
      d.projectId,
      pv.name,
      JSON.stringify(terms),
      d.startsOn,
      end,
      terms.interval === "one_off" ? null : d.startsOn,
      d.renewal,
      d.reason,
      a.id,
      Number(d.startsOn.slice(8)),
    ),
    ...d.milestones.map((m) =>
      c.env.DB.prepare(
        "INSERT INTO agreement_milestones(id,agreement_id,name,amount_minor,due_on,required_to_start,ready,trigger_kind) VALUES(?,?,?,?,?,?,?,?)",
      ).bind(
        newId(),
        id,
        m.name,
        m.amountMinor,
        m.dueOn,
        Number(m.requiredToStart),
        Number(m.trigger === "acceptance" || m.requiredToStart),
        m.trigger ?? (m.requiredToStart ? "acceptance" : "manual"),
      ),
    ),
  ]);
  await audit(c.env, a.id, org, "agreement_created", id, d.reason, { terms });
  return c.json({ id }, 201);
});
router.patch("/api/orgs/:org/agreements/:id", async (c) => {
  const a = c.get("actor"),
    org = c.req.param("org"),
    id = c.req.param("id");
  if (!a) return c.json({ error: "unauthorized" }, 401);
  if (!admin(a)) return c.json({ error: "forbidden" }, 403);
  const p = z
    .object({
      state: z.enum(["active", "paused", "ended", "cancelled", "scheduled"]),
      expectedVersion: z.number().int().positive(),
      reason: z.string().trim().min(3).max(500),
      pauseBilling: z.enum(["continue", "stop"]).nullable().default(null),
      resumeOn: date.nullable().default(null),
      settlementNote: z.string().trim().max(3000).optional(),
    })
    .safeParse(await c.req.json());
  if (!p.success) return c.json({ error: "invalid_agreement_change" }, 400);
  const d = p.data,
    row = await c.env.DB.prepare(
      "SELECT * FROM agreements WHERE id=? AND organization_id=?",
    )
      .bind(id, org)
      .first<Agreement>();
  if (!row) return c.json({ error: "not_found" }, 404);
  if (row.version !== d.expectedVersion)
    return c.json({ error: "agreement_changed_or_stale" }, 409);
  if (["ended", "cancelled"].includes(row.state))
    return c.json({ error: "agreement_already_ended" }, 409);
  if (
    d.state === "paused" &&
    (!d.pauseBilling || !d.resumeOn || d.resumeOn <= await today(c.env))
  )
    return c.json(
      { error: "pause_requires_billing_choice_and_future_resume_date" },
      400,
    );
  if (d.state === "cancelled" && row.kind === "one_off" && !d.settlementNote)
    return c.json({ error: "cancellation_settlement_required" }, 400);
  if (d.state === "active" && row.starts_on > await today(c.env))
    return c.json({ error: "agreement_has_not_started" }, 409);
  if (d.state === "active" && row.ends_on && row.ends_on < await today(c.env))
    return c.json({ error: "agreement_expired" }, 409);
  if (
    d.state === "active" &&
    row.kind === "addon" &&
    !(await c.env.DB.prepare(
      "SELECT 1 FROM agreements WHERE id=? AND state='active'",
    )
      .bind(row.parent_id)
      .first())
  )
    return c.json({ error: "base_agreement_not_active" }, 409);
  if (d.state === "active" && row.kind === "one_off") {
    const missing = await c.env.DB.prepare(
      "SELECT 1 FROM agreement_milestones m WHERE m.agreement_id=? AND m.required_to_start=1 AND NOT EXISTS(SELECT 1 FROM invoices i WHERE i.source_key='milestone:'||m.id AND i.state='issued' AND i.total_minor<=(SELECT COALESCE(SUM(amount_minor),0) FROM invoice_payments WHERE invoice_id=i.id))",
    )
      .bind(id)
      .first();
    if (missing)
      return c.json({ error: "required_milestone_payment_missing" }, 409);
  }
  const t = JSON.parse(row.terms_json) as Terms;
  const mutationId = newId();
  const poolId = row.kind === "addon" ? row.parent_id! : row.id;
  const ops = [
    c.env.DB.prepare(
      `UPDATE agreements SET state=?,pause_billing=?,resume_on=?,reason=?,mutation_id=?,approved_at=CASE WHEN ? IN ('active','scheduled') THEN COALESCE(approved_at,strftime('%Y-%m-%dT%H:%M:%fZ','now')) ELSE approved_at END,version=version+1 WHERE id=? AND version=?`,
    ).bind(
      d.state,
      d.pauseBilling,
      d.resumeOn,
      d.reason,
      mutationId,
      d.state,
      id,
      d.expectedVersion,
    ),
  ];
  if (row.kind !== "addon")
    ops.push(
      c.env.DB.prepare(
        "INSERT INTO capacity_pools(id,organization_id,agreement_id,project_id,lanes,state,name) SELECT ?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM agreements WHERE id=? AND mutation_id=?) ON CONFLICT(id) DO UPDATE SET lanes=excluded.lanes,state=excluded.state",
      ).bind(
        poolId,
        org,
        id,
        row.project_id,
        t.lanes,
        d.state === "active"
          ? "active"
          : d.state === "paused"
            ? "paused"
            : "ended",
        row.name,
        id,
        mutationId,
      ),
    );
  try {
    const results = await c.env.DB.batch(ops);
    if (results[0]?.meta.changes === 0)
      return c.json({ error: "agreement_changed_or_stale" }, 409);
  } catch {
    return c.json({ error: "agreement_conflict_end_existing_base_first" }, 409);
  }
  await refreshPool(c.env, poolId);
  if (row.kind === "base") {
    if (["ended", "cancelled"].includes(d.state))
      await c.env.DB.prepare(
        "UPDATE agreements SET state='ended',version=version+1 WHERE parent_id=? AND state NOT IN ('ended','cancelled')",
      )
        .bind(id)
        .run();
    if (d.state === "paused") {
      await c.env.DB.prepare(
        "UPDATE agreements SET state='paused',pause_billing=?,resume_on=?,version=version+1 WHERE parent_id=? AND state='active'",
      )
        .bind(d.pauseBilling, d.resumeOn, id)
        .run();
      if (d.pauseBilling === "stop" && d.resumeOn) {
        const addons = await c.env.DB.prepare(
          "SELECT id,next_bill_on,terms_json,billing_anchor_day FROM agreements WHERE parent_id=? AND next_bill_on IS NOT NULL",
        )
          .bind(id)
          .all<Agreement>();
        for (const addon of addons.results) {
          let bill = addon.next_bill_on!;
          while (bill < d.resumeOn)
            bill = nextPeriod(
              bill,
              JSON.parse(addon.terms_json).interval,
              addon.billing_anchor_day ?? undefined,
            );
          await c.env.DB.prepare(
            "UPDATE agreements SET next_bill_on=?,version=version+1 WHERE id=?",
          )
            .bind(bill, addon.id)
            .run();
        }
      }
    }
    if (d.state === "active" && row.state === "paused")
      await c.env.DB.prepare(
        "UPDATE agreements SET state='active',pause_billing=NULL,resume_on=NULL,version=version+1 WHERE parent_id=? AND state='paused' AND resume_on=?",
      )
        .bind(id, row.resume_on)
        .run();
  }
  if (
    d.state === "paused" &&
    d.pauseBilling === "stop" &&
    row.next_bill_on &&
    d.resumeOn
  ) {
    let bill = row.next_bill_on;
    while (bill < d.resumeOn)
      bill = nextPeriod(bill, t.interval, row.billing_anchor_day ?? undefined);
    await c.env.DB.prepare(
      "UPDATE agreements SET next_bill_on=?,version=version+1 WHERE id=?",
    )
      .bind(bill, id)
      .run();
  }
  await audit(c.env, a.id, org, "agreement_state_changed", id, d.reason, d);
  return c.json({ ok: true });
});
export async function refreshPool(env: Bindings, id: string) {
  await env.DB.prepare(
    "UPDATE capacity_pools SET lanes=COALESCE((SELECT CAST(json_extract(terms_json,'$.lanes') AS INTEGER) FROM agreements WHERE id=?),lanes)+COALESCE((SELECT SUM(CAST(json_extract(terms_json,'$.lanes') AS INTEGER)) FROM agreements WHERE parent_id=? AND state='active'),0) WHERE id=?",
  )
    .bind(id, id, id)
    .run();
}
router.post("/api/orgs/:org/agreements/:id/changes", async (c) => {
  const a = c.get("actor"),
    org = c.req.param("org");
  if (!a) return c.json({ error: "unauthorized" }, 401);
  if (!admin(a)) return c.json({ error: "forbidden" }, 403);
  const p = z
    .object({
      terms: termsSchema,
      reason: z.string().trim().min(3).max(1000),
      effectiveOn: date,
      adjustmentInvoiceId: z.string().optional(),
    })
    .safeParse(await c.req.json());
  if (!p.success) return c.json({ error: "invalid_change_order" }, 400);
  const row = await c.env.DB.prepare(
    "SELECT * FROM agreements WHERE id=? AND organization_id=?",
  )
    .bind(c.req.param("id"), org)
    .first<Agreement>();
  if (!row) return c.json({ error: "not_found" }, 404);
  if (["ended", "cancelled"].includes(row.state))
    return c.json({ error: "agreement_already_ended" }, 409);
  if (p.data.effectiveOn < await today(c.env))
    return c.json({ error: "effective_date_cannot_be_in_past" }, 400);
  if (
    row.kind !== "one_off" &&
    row.next_bill_on &&
    p.data.effectiveOn < row.next_bill_on &&
    p.data.terms.priceMinor > JSON.parse(row.terms_json).priceMinor
  ) {
    if (
      !p.data.adjustmentInvoiceId ||
      !(await c.env.DB.prepare(
        "SELECT 1 FROM invoices WHERE id=? AND organization_id=? AND state='issued'",
      )
        .bind(p.data.adjustmentInvoiceId, org)
        .first())
    )
      return c.json(
        { error: "immediate_upgrade_requires_issued_adjustment_invoice" },
        409,
      );
  }
  const old = JSON.parse(row.terms_json) as Terms;
  if (row.kind === "one_off" && p.data.terms.priceMinor < old.priceMinor) {
    const delta = old.priceMinor - p.data.terms.priceMinor;
    if (
      !p.data.adjustmentInvoiceId ||
      !(await c.env.DB.prepare(
        "SELECT 1 FROM invoices i WHERE id=? AND organization_id=? AND agreement_id=? AND (SELECT -COALESCE(SUM(amount_minor),0) FROM invoice_adjustments WHERE invoice_id=i.id)>=?",
      )
        .bind(p.data.adjustmentInvoiceId, org, row.id, delta)
        .first())
    )
      return c.json(
        { error: "one_off_reduction_requires_recorded_credit_reference" },
        409,
      );
  }
  if (
    old.currency !== p.data.terms.currency ||
    old.interval !== p.data.terms.interval
  )
    return c.json(
      { error: "new_agreement_required_for_currency_or_interval_change" },
      400,
    );
  const id = newId();
  await c.env.DB.prepare(
    "INSERT INTO change_orders(id,agreement_id,terms_json,reason,created_by) VALUES(?,?,?,?,?)",
  )
    .bind(
      id,
      row.id,
      JSON.stringify({
        ...p.data.terms,
        effectiveOn: p.data.effectiveOn,
        adjustmentInvoiceId: p.data.adjustmentInvoiceId ?? null,
      }),
      p.data.reason,
      a.id,
    )
    .run();
  return c.json({ id }, 201);
});
router.post("/api/orgs/:org/changes/:id/decision", async (c) => {
  const a = c.get("actor"),
    org = c.req.param("org");
  if (!a) return c.json({ error: "unauthorized" }, 401);
  if (a.globalRole !== "client" || !(await billingAccess(c.env, a, org)))
    return c.json({ error: "client_billing_approval_required" }, 403);
  const p = z.object({ accept: z.boolean() }).safeParse(await c.req.json());
  if (!p.success) return c.json({ error: "invalid_decision" }, 400);
  const row = await c.env.DB.prepare(
    "SELECT ch.* FROM change_orders ch JOIN agreements a ON a.id=ch.agreement_id WHERE ch.id=? AND a.organization_id=? AND ch.state='pending'",
  )
    .bind(c.req.param("id"), org)
    .first<{ id: string }>();
  if (!row) return c.json({ error: "not_found" }, 404);
  await c.env.DB.prepare(
    "UPDATE change_orders SET state=?,decided_by=?,decided_at=? WHERE id=? AND state='pending'",
  )
    .bind(
      p.data.accept ? "accepted" : "rejected",
      a.id,
      new Date().toISOString(),
      row.id,
    )
    .run();
  return c.json({ ok: true });
});
const lineSchema = z.object({
  description: z.string().trim().min(1).max(500),
  quantity: z.number().int().min(1).max(10000),
  unitMinor: z.number().int().min(0).max(100_000_000),
});
export function invoiceTotal(
  lines: z.infer<typeof lineSchema>[],
  taxBps: number,
) {
  const subtotal = lines.reduce((s, l) => s + l.quantity * l.unitMinor, 0);
  return {
    subtotal,
    total: subtotal + Math.round((subtotal * taxBps) / 10000),
  };
}
export async function draftInvoice(
  env: Bindings,
  org: string,
  agreementId: string | null,
  key: string,
  currency: string,
  lines: z.infer<typeof lineSchema>[],
  tax: number,
  due: string,
  actor: string | null,
) {
  const sum = invoiceTotal(lines, tax),
    id = newId();
  await env.DB.prepare(
    "INSERT OR IGNORE INTO invoices(id,organization_id,agreement_id,source_key,currency,lines_json,subtotal_minor,tax_bps,total_minor,due_on,created_by) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
  )
    .bind(
      id,
      org,
      agreementId,
      key,
      currency,
      JSON.stringify(lines),
      sum.subtotal,
      tax,
      sum.total,
      due,
      actor,
    )
    .run();
  return id;
}
router.get("/api/orgs/:org/invoices", async (c) => {
  const a = c.get("actor"),
    org = c.req.param("org");
  if (!a) return c.json({ error: "unauthorized" }, 401);
  if (!(await billingAccess(c.env, a, org)))
    return c.json({ error: "forbidden" }, 403);
  const rows = await c.env.DB.prepare(
    "SELECT i.*,COALESCE((SELECT SUM(amount_minor) FROM invoice_payments p WHERE p.invoice_id=i.id),0)-COALESCE((SELECT SUM(amount_minor) FROM invoice_adjustments cr WHERE cr.invoice_id=i.id),0) AS paid_minor,-COALESCE((SELECT SUM(amount_minor) FROM invoice_adjustments cr WHERE cr.invoice_id=i.id),0) AS credit_minor FROM invoices i WHERE organization_id=? ORDER BY created_at DESC",
  )
    .bind(org)
    .all();
  return c.json({ invoices: rows.results });
});
router.post("/api/orgs/:org/invoices", async (c) => {
  const a = c.get("actor");
  if (!a) return c.json({ error: "unauthorized" }, 401);
  if (!admin(a)) return c.json({ error: "forbidden" }, 403);
  const p = z
    .object({
      currency: z.string().regex(/^[A-Z]{3}$/),
      lines: z.array(lineSchema).min(1).max(100),
      taxBps: z.number().int().min(0).max(10000),
      dueOn: date,
      key: z.string().min(10).max(100),
    })
    .safeParse(await c.req.json());
  if (!p.success) return c.json({ error: "invalid_invoice" }, 400);
  const d = p.data;
  return c.json(
    {
      id: await draftInvoice(
        c.env,
        c.req.param("org"),
        null,
        "manual:" + d.key,
        d.currency,
        d.lines,
        d.taxBps,
        d.dueOn,
        a.id,
      ),
    },
    201,
  );
});
router.post("/api/orgs/:org/invoices/generate", async (c) => {
  const a = c.get("actor");
  if (!a) return c.json({ error: "unauthorized" }, 401);
  if (!admin(a)) return c.json({ error: "forbidden" }, 403);
  await generateInvoices(c.env, c.req.param("org"));
  return c.json({ ok: true });
});
router.post("/api/orgs/:org/invoices/:id/:action", async (c) => {
  const a = c.get("actor"),
    org = c.req.param("org"),
    id = c.req.param("id"),
    action = c.req.param("action");
  if (!a) return c.json({ error: "unauthorized" }, 401);
  if (!admin(a)) return c.json({ error: "forbidden" }, 403);
  const row = await c.env.DB.prepare(
    "SELECT * FROM invoices WHERE id=? AND organization_id=?",
  )
    .bind(id, org)
    .first<Record<string, unknown>>();
  if (!row) return c.json({ error: "not_found" }, 404);
  const data = (await c.req.json().catch(() => ({}))) as Record<
    string,
    unknown
  >;
  if (action === "issue") {
    if (row.state !== "draft")
      return c.json({ error: "invoice_not_draft" }, 409);
    const settings = await c.env.DB.prepare(
      "SELECT scope_id,details_json FROM company_settings WHERE scope_id IN (?,?)",
    )
      .bind("studio", org)
      .all<{ scope_id: string; details_json: string }>();
    const studio = JSON.parse(
        settings.results.find((s) => s.scope_id === "studio")?.details_json ??
          "{}",
      ),
      client = JSON.parse(
        settings.results.find((s) => s.scope_id === org)?.details_json ?? "{}",
      );
    if (
      !studio.legalName ||
      !studio.address ||
      !studio.paymentInstructions ||
      !client.legalName ||
      !client.billingEmail ||
      !client.address
    )
      return c.json({ error: "invoice_company_details_incomplete" }, 409);
    const identity = studioIdentity(c.env);
    // Resolve the link before issuing: a configuration error must leave the invoice in draft.
    appUrl(c.env);
    const year = new Date().getUTCFullYear();
    const seq = await c.env.DB.prepare(
      "INSERT INTO invoice_sequences(year,number) VALUES(?,1) ON CONFLICT(year) DO UPDATE SET number=number+1 RETURNING number",
    )
      .bind(year)
      .first<{ number: number }>();
    const [issued] = await c.env.DB.batch([
      c.env.DB.prepare(
      "UPDATE invoices SET number=?,state='issued',issued_on=?,snapshot_json=?,version=version+1 WHERE id=? AND state='draft'",
      ).bind(
        `${identity.invoicePrefix}-${year}-${String(seq!.number).padStart(6, "0")}`,
        await today(c.env),
        JSON.stringify({ studio, client }),
        id,
      ),
      ...queueWorkflowNotification(c.env.DB, {
        type: "invoice_issued",
        organizationId: org,
        invoiceId: id,
        eventId: id,
      }),
    ]);
    if (issued.meta.changes !== 1)
      return c.json({ error: "invoice_changed" }, 409);
  } else if (action === "payment") {
    const p = z
      .object({
        amountMinor: z.number().int().positive(),
        paidOn: date,
        reference: z.string().trim().min(2).max(200),
        key: z.string().min(10).max(100),
      })
      .safeParse(data);
    if (!p.success) return c.json({ error: "invalid_payment" }, 400);
    const prior = await c.env.DB.prepare(
      "SELECT invoice_id,amount_minor,reference FROM invoice_payments WHERE idempotency_key=?",
    )
      .bind(p.data.key)
      .first<{ invoice_id: string; amount_minor: number; reference: string }>();
    if (prior)
      return prior.invoice_id === id &&
        prior.amount_minor === p.data.amountMinor &&
        prior.reference === p.data.reference
        ? c.json({ ok: true })
        : c.json({ error: "payment_key_reused" }, 409);
    const paymentId = newId();
    try {
      const [payment] = await c.env.DB.batch([
        c.env.DB.prepare(
        "INSERT OR IGNORE INTO invoice_payments(id,invoice_id,amount_minor,paid_on,reference,recorded_by,idempotency_key) VALUES(?,?,?,?,?,?,?)",
        ).bind(
          paymentId,
          id,
          p.data.amountMinor,
          p.data.paidOn,
          p.data.reference,
          a.id,
          p.data.key,
        ),
        ...queueWorkflowNotification(c.env.DB, {
          type: "payment_recorded",
          organizationId: org,
          invoiceId: id,
          paymentId,
          eventId: paymentId,
        }),
      ]);
      if (payment.meta.changes !== 1) {
        const raced = await c.env.DB.prepare(
          "SELECT invoice_id,amount_minor,reference FROM invoice_payments WHERE idempotency_key=?",
        ).bind(p.data.key).first<{ invoice_id: string; amount_minor: number; reference: string }>();
        return raced?.invoice_id === id && raced.amount_minor === p.data.amountMinor && raced.reference === p.data.reference
          ? c.json({ ok: true })
          : c.json({ error: "payment_key_reused" }, 409);
      }
    } catch {
      return c.json({ error: "invalid_payment_amount" }, 409);
    }
  } else if (action === "credit") {
    const p = z
      .object({
        amountMinor: z.number().int().positive(),
        reason: z.string().trim().min(3).max(1000),
      })
      .safeParse(data);
    if (!p.success) return c.json({ error: "invalid_credit" }, 400);
    try {
      await c.env.DB.prepare(
        "INSERT INTO invoice_adjustments(id,invoice_id,amount_minor,reason,recorded_by) VALUES(?,?,?,?,?)",
      )
        .bind(newId(), id, -p.data.amountMinor, p.data.reason, a.id)
        .run();
    } catch {
      return c.json({ error: "credit_exceeds_unpaid_balance" }, 409);
    }
  } else if (action === "void") {
    if (typeof data.reason !== "string" || data.reason.trim().length < 3)
      return c.json({ error: "reason_required" }, 400);
    const payments = await c.env.DB.prepare(
      "SELECT 1 FROM invoice_payments WHERE invoice_id=?",
    )
      .bind(id)
      .first();
    if (payments)
      return c.json({ error: "settle_recorded_payments_before_voiding" }, 409);
    await c.env.DB.prepare(
      "UPDATE invoices SET state='void',version=version+1 WHERE id=?",
    )
      .bind(id)
      .run();
  } else return c.json({ error: "not_found" }, 404);
  await audit(
    c.env,
    a.id,
    org,
    "invoice_" + action,
    id,
    String(data.reason ?? "Invoice " + action),
    { paymentVerified: false },
  );
  return c.json({ ok: true });
});
router.get("/api/orgs/:org/invoices/:id/pdf", async (c) => {
  const a = c.get("actor"),
    org = c.req.param("org");
  if (!a) return c.json({ error: "unauthorized" }, 401);
  if (!(await billingAccess(c.env, a, org)))
    return c.json({ error: "forbidden" }, 403);
  const i = await c.env.DB.prepare(
    "SELECT * FROM invoices WHERE id=? AND organization_id=?",
  )
    .bind(c.req.param("id"), org)
    .first<Record<string, unknown>>();
  if (!i) return c.json({ error: "not_found" }, 404);
  return new Response((await invoicePdf(i, c.env)).buffer as ArrayBuffer, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${i.number ?? "draft-invoice"}.pdf"`,
    },
  });
});
export async function invoicePdf(i: Record<string, unknown>, env: Bindings) {
  const pdf = await PDFDocument.create(),
    font = await pdf.embedFont(StandardFonts.Helvetica);
  let page = pdf.addPage(),
    y = 790;
  try {
    const logoPath = studioIdentity(env).logoPath;
    const logo = logoPath ? await env.ASSETS.fetch(new Request(new URL(logoPath, appUrl(env)))) : null;
    if (logo?.ok) {
      const png = await pdf.embedPng(await logo.arrayBuffer());
      page.drawRectangle({
        x: 45,
        y: 740,
        width: 52,
        height: 52,
        color: rgb(0.38, 0.26, 0.65),
      });
      page.drawImage(png, { x: 52, y: 747, width: 38, height: 38 });
      y = 715;
    }
  } catch {
    /* Business identity remains in the text header. */
  }
  const write = (text: string) => {
    for (const chunk of text.match(/.{1,85}/g) ?? [""]) {
      if (y < 60) {
        page = pdf.addPage();
        y = 790;
      }
      page.drawText(chunk.replace(/[^\x20-\x7e]/g, "?"), {
        x: 45,
        y,
        size: 11,
        font,
        color: rgb(0.15, 0.12, 0.22),
      });
      y -= 20;
    }
  };
  const snap = JSON.parse(String(i.snapshot_json ?? "{}"));
  write(snap.studio?.legalName ?? studioIdentity(env).name);
  write(`${i.state === "draft" ? "DRAFT" : i.number} | Due ${i.due_on}`);
  write(snap.studio?.address ?? "");
  write("Bill to: " + (snap.client?.legalName ?? String(i.organization_id)));
  write(snap.client?.address ?? "");
  y -= 20;
  for (const l of JSON.parse(String(i.lines_json)))
    write(
      `${l.description} | ${l.quantity} x ${(l.unitMinor / 100).toFixed(2)} ${i.currency}`,
    );
  write(
    `Subtotal: ${(Number(i.subtotal_minor) / 100).toFixed(2)} ${i.currency}`,
  );
  write(`Tax: ${Number(i.tax_bps) / 100}%`);
  write(`Total: ${(Number(i.total_minor) / 100).toFixed(2)} ${i.currency}`);
  write(snap.studio?.paymentInstructions ?? "");

  return pdf.save();
}

export const appUrl = (env: Bindings) => {
  if (env.APP_URL?.trim()) {
    let url: URL;
    try { url = new URL(env.APP_URL.trim()); }
    catch { throw new Error("invalid_app_url"); }
    if ((url.protocol !== "https:" && !(env.APP_MODE === "development" && url.protocol === "http:")) ||
      url.username || url.password || url.pathname !== "/" || url.search || url.hash)
      throw new Error("invalid_app_url");
    return url.origin;
  }
  if (env.APP_MODE === "development" || env.APP_MODE === "test") return "http://127.0.0.1:5173";
  throw new Error("app_url_required");
};
export async function enqueue(
  env: Bindings,
  org: string | null,
  kind: string,
  key: string,
  payload: unknown,
) {
  await env.DB.prepare(
    "INSERT OR IGNORE INTO notification_outbox(id,organization_id,event_key,delivery_kind,payload_json) VALUES(?,?,?,?,?)",
  )
    .bind(newId(), org, key, kind, JSON.stringify(payload))
    .run();
}
export async function generateInvoices(env: Bindings, org?: string) {
  const calendar = await studioCalendar(env),
    billingDay = calendarDay(new Date(), calendar.timezone);
  const rows = await env.DB.prepare(
    "SELECT * FROM agreements WHERE state IN ('draft','active','paused') AND (? IS NULL OR organization_id=?)",
  )
    .bind(org ?? null, org ?? null)
    .all<Agreement>();
  for (const a of rows.results) {
    const parsed = termsSchema.safeParse(JSON.parse(a.terms_json));
    if (!parsed.success) continue;
    const t = parsed.data;
    if (a.kind === "one_off") {
      const ms = await env.DB.prepare(
        "SELECT * FROM agreement_milestones WHERE agreement_id=? AND ready=1",
      )
        .bind(a.id)
        .all<{
          id: string;
          name: string;
          amount_minor: number;
          due_on: string;
        }>();
      for (const m of ms.results)
        await draftInvoice(
          env,
          a.organization_id,
          a.id,
          "milestone:" + m.id,
          t.currency,
          [{ description: m.name, quantity: 1, unitMinor: m.amount_minor }],
          t.taxBps,
          m.due_on,
          null,
        );
    } else if (
      a.state === "active" ||
      (a.state === "paused" && a.pause_billing === "continue")
    ) {
      if (a.kind === "addon") {
        const parent = await env.DB.prepare(
          "SELECT state,pause_billing FROM agreements WHERE id=?",
        )
          .bind(a.parent_id)
          .first<{ state: string; pause_billing: string | null }>();
        if (
          !parent ||
          ["ended", "cancelled", "draft", "scheduled"].includes(parent.state) ||
          (parent.state === "paused" && parent.pause_billing !== "continue")
        )
          continue;
      }
      let bill = a.next_bill_on;
      if (
        !bill ||
        bill > billingDay ||
        (a.ends_on && bill >= a.ends_on && a.renewal === "end")
      )
        continue;
      await draftInvoice(
        env,
        a.organization_id,
        a.id,
        `period:${a.id}:${bill}`,
        t.currency,
        [
          {
            description: `${a.name}: ${bill} to ${nextPeriod(bill, t.interval, a.billing_anchor_day ?? undefined)}`,
            quantity: 1,
            unitMinor: t.priceMinor,
          },
        ],
        t.taxBps,
        bill,
        null,
      );
      await env.DB.prepare(
        "UPDATE agreements SET next_bill_on=?,version=version+1 WHERE id=? AND next_bill_on=?",
      )
        .bind(
          nextPeriod(bill, t.interval, a.billing_anchor_day ?? undefined),
          a.id,
          bill,
        )
        .run();
    }
  }
}
export function routeCommerce(app: Hono<AppEnv>) {
  app.route("/", router);
}
