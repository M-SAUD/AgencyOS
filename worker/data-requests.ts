import { Hono } from "hono";
import { z } from "zod";
import { newId } from "./security";
import { isAdminRole, type AppEnv } from "./types";
import { organizationRole } from "./authorization";

const router = new Hono<AppEnv>();
const reviewDisposition = z.enum(["pending", "actioned", "retained", "not_applicable"]);
const deletionReviewSchema = z.object({
  identityVerified: z.boolean(),
  app: reviewDisposition,
  backups: reviewDisposition,
  external: reviewDisposition,
  notes: z.string().trim().max(2000),
});

router.get("/api/profile/export", async (c) => {
  const actor = c.get("actor");
  if (!actor) return c.json({ error: "unauthorized" }, 401);
  const [profile, memberships, deletions] = await c.env.DB.batch([
    c.env.DB.prepare("SELECT email,display_name,job_title,created_at FROM app_users WHERE id=?").bind(actor.id),
    c.env.DB.prepare(`
      SELECT o.name AS organization,m.client_role,m.can_submit,m.can_approve,m.can_manage_members,m.can_manage_billing
      FROM memberships m JOIN organizations o ON o.id=m.organization_id WHERE m.user_id=?
    `).bind(actor.id),
    c.env.DB.prepare("SELECT id,state,created_at,updated_at,resolution FROM data_deletion_requests WHERE user_id=? ORDER BY created_at DESC")
      .bind(actor.id),
  ]);
  c.header("Content-Disposition", 'attachment; filename="zellink-account-data.json"');
  return c.json({
    generatedAt: new Date().toISOString(),
    profile: profile.results[0],
    memberships: memberships.results,
    deletionRequests: deletions.results,
  });
});

router.get("/api/orgs/:org/export", async (c) => {
  const actor = c.get("actor");
  if (!actor) return c.json({ error: "unauthorized" }, 401);
  const org = c.req.param("org");
  const role = await organizationRole(c.env, actor, org);
  if (!role) return c.json({ error: "not_found" }, 404);
  if (role !== "client_owner" && role !== "admin" && role !== "super_admin")
    return c.json({ error: "forbidden" }, 403);
  const sections = {
    organization: "SELECT id,name,status,industry,website_url,timezone,created_at FROM organizations WHERE id=?",
    projects: "SELECT id,name,summary,state,created_at,updated_at FROM projects WHERE organization_id=?",
    requests: `SELECT id,project_id,title,summary,objective,service_type,status,priority,desired_timing,
      references_json,created_at,updated_at FROM requests WHERE organization_id=? AND deleted_at IS NULL`,
    approvals: `SELECT a.id,a.request_id,a.approval_kind,a.state,a.submitted_version,a.deliverables_json,a.decision_note,a.feedback_loom_url,a.decided_at
      FROM approvals a JOIN requests r ON r.id=a.request_id AND r.organization_id=a.organization_id
      WHERE a.organization_id=? AND r.deleted_at IS NULL AND a.approval_kind IN ('first_brief','deliverable')`,
    agreements: "SELECT id,name,kind,state,starts_on,ends_on,renewal,terms_json FROM agreements WHERE organization_id=?",
    invoices: `SELECT id,agreement_id,number,state,currency,lines_json,subtotal_minor,tax_bps,total_minor,due_on,issued_on
      FROM invoices WHERE organization_id=? AND state IN ('issued','void')`,
  };
  const statements = Object.entries(sections);
  const [access, ...rows] = await c.env.DB.batch([
    c.env.DB.prepare(`
      SELECT 1 FROM app_users u WHERE u.id=? AND u.disabled_at IS NULL
      AND (u.global_role IN ('admin','super_admin') OR
        (u.global_role='client' AND EXISTS(SELECT 1 FROM memberships WHERE user_id=u.id AND organization_id=? AND client_role='owner')))
    `).bind(actor.id, org),
    ...statements.map(([, sql]) => c.env.DB.prepare(sql).bind(org)),
  ]);
  if (!access?.results.length) return c.json({ error: "not_found" }, 404);
  if (!rows[0]?.results.length) return c.json({ error: "not_found" }, 404);
  c.header("Content-Disposition", 'attachment; filename="zellink-workspace-data.json"');
  return c.json({
    generatedAt: new Date().toISOString(),
    ...Object.fromEntries(statements.map(([name], index) => [name, rows[index]?.results ?? []])),
  });
});

router.get("/api/profile/deletion-request", async (c) => {
  const actor = c.get("actor");
  if (!actor) return c.json({ error: "unauthorized" }, 401);
  const latest = await c.env.DB.prepare(`
    SELECT id,state,created_at,updated_at,resolution FROM data_deletion_requests
    WHERE user_id=? ORDER BY created_at DESC,id DESC LIMIT 1
  `).bind(actor.id).first();
  return c.json({ request: latest });
});

router.post("/api/profile/deletion-request", async (c) => {
  const actor = c.get("actor");
  if (!actor) return c.json({ error: "unauthorized" }, 401);
  const id = newId();
  const [insert] = await c.env.DB.batch([
    c.env.DB.prepare("INSERT OR IGNORE INTO data_deletion_requests(id,user_id) VALUES(?,?)").bind(id, actor.id),
    c.env.DB.prepare(`
      INSERT INTO audit_events(id,actor_user_id,action,subject_type,subject_id)
      SELECT ?,?,'data_deletion_requested','data_request',? WHERE EXISTS(SELECT 1 FROM data_deletion_requests WHERE id=?)
    `).bind(newId(), actor.id, id, id),
  ]);
  if (!insert?.meta.changes) return c.json({ error: "deletion_request_already_open" }, 409);
  return c.json({ id, state: "open" }, 201);
});

router.get("/api/admin/data-requests", async (c) => {
  const actor = c.get("actor");
  if (!actor) return c.json({ error: "unauthorized" }, 401);
  if (!isAdminRole(actor.globalRole)) return c.json({ error: "forbidden" }, 403);
  const rows = await c.env.DB.prepare(`
    SELECT d.id,d.state,d.created_at,d.updated_at,d.resolution,d.review_json,d.review_version,u.display_name,u.email
    FROM data_deletion_requests d JOIN app_users u ON u.id=d.user_id
    ORDER BY d.state IN ('open','in_review') DESC,d.created_at DESC LIMIT 100
  `).all<{ review_json: string | null }>();
  return c.json({ requests: rows.results.map(({ review_json, ...row }) => ({
    ...row,
    review: review_json ? JSON.parse(review_json) : null,
  })) });
});

router.patch("/api/admin/data-requests/:id", async (c) => {
  const actor = c.get("actor");
  if (!actor) return c.json({ error: "unauthorized" }, 401);
  if (!isAdminRole(actor.globalRole)) return c.json({ error: "forbidden" }, 403);
  const id = c.req.param("id");
  const parsed = z.discriminatedUnion("state", [
    z.object({ state: z.literal("in_review") }),
    z.object({
      state: z.literal("save_review"), review: deletionReviewSchema, expectedVersion: z.number().int().nonnegative(),
    }),
    z.object({
      state: z.enum(["completed", "declined"]),
      resolution: z.string().trim().max(2000).optional(),
      expectedVersion: z.number().int().nonnegative(),
    }),
  ]).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid_deletion_review" }, 400);
  const action = parsed.data;
  const closing = action.state === "completed" || action.state === "declined";
  if (closing && !action.resolution) return c.json({ error: "deletion_resolution_required" }, 400);
  if (action.state === "completed") {
    const saved = await c.env.DB.prepare(`SELECT review_json FROM data_deletion_requests
      WHERE id=? AND state='in_review' AND review_version=?`).bind(id, action.expectedVersion).first<{ review_json: string | null }>();
    if (!saved) return c.json({ error: "deletion_request_state_changed" }, 409);
    const review = deletionReviewSchema.safeParse(saved.review_json ? JSON.parse(saved.review_json) : null);
    if (!review.success || !review.data.identityVerified || [review.data.app, review.data.backups, review.data.external].includes("pending"))
      return c.json({ error: "deletion_review_incomplete" }, 400);
  }
  const nextState = closing ? action.state : "in_review";
  const starting = action.state === "in_review";
  const [update] = await c.env.DB.batch([
    c.env.DB.prepare(`
      UPDATE data_deletion_requests SET state=?,resolution=?,resolved_by=?,
        review_json=COALESCE(?,review_json),review_version=review_version+1,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')
      WHERE id=? AND state=? AND (? IS NULL OR review_version=?)
    `).bind(nextState, closing ? action.resolution ?? null : null, closing ? actor.id : null,
      action.state === "save_review" ? JSON.stringify(action.review) : null, id, starting ? "open" : "in_review",
      starting ? null : action.expectedVersion, starting ? null : action.expectedVersion),
    c.env.DB.prepare(`
      INSERT INTO audit_events(id,actor_user_id,action,subject_type,subject_id,after_json)
      SELECT ?,?,?,'data_request',?,json_object('state',?) WHERE changes()=1
    `).bind(newId(), actor.id, action.state === "save_review" ? "data_deletion_review_progress_saved" : "data_deletion_reviewed", id, nextState),
  ]);
  if (!update?.meta.changes) return c.json({ error: "deletion_request_state_changed" }, 409);
  return c.json({ id, state: nextState });
});

export const routeDataRequests = (app: Hono<AppEnv>) => app.route("/", router);
