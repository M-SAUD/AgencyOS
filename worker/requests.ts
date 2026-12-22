import { servicesForPool } from "./pool-services";
import { studioCalendar, calendarDay, addBusinessDays } from "./calendar";
import { Hono, type Context } from "hono";
import { z } from "zod";
import {
  activeAssignmentForRequest,
  canAccessRequest,
  organizationRole,
  type OrganizationRole,
} from "./authorization";
import { newId } from "./security";
import { queueWorkflowNotification, type WorkflowNotificationEvent } from "./workflow-notifications";
import type { Actor, AppEnv } from "./types";

const router = new Hono<AppEnv>();
const requestStatus = z.enum([
  "draft",
  "submitted",
  "pm_review",
  "needs_client_info",
  "brief_ready",
  "queued",
  "in_progress",
  "internal_review",
  "client_review",
  "revision_requested",
  "approved",
  "delivered",
  "waiting_on_client",
  "on_hold",
  "cancelled",
]);
const priority = z.enum(["low", "normal", "high"]);
const createRequestSchema = z.object({
  projectId: z.string().min(1).max(100),
  capacityPoolId: z.string().max(100).optional(),
  title: z.string().trim().min(3).max(180),
  summary: z.string().trim().max(10000).optional().default(""),
  objective: z.string().trim().max(4000).optional().default(""),
  serviceType: z.string().trim().max(120).optional().default(""),
  priority: priority.default("normal"),
  desiredTiming: z.string().trim().max(500).optional().default(""),
  references: z.array(z.string().trim().url().max(1000).regex(/^https?:\/\//i)).max(15).default([]),
  submit: z.boolean().default(true),
});
const transitionSchema = z.object({
  toStatus: requestStatus,
  expectedVersion: z.number().int().positive(),
  reason: z.string().trim().max(1000).optional().default(""),
});
const requiredWorkflowActions: Partial<Record<z.infer<typeof requestStatus>, string>> = {
  brief_ready: "use_brief_submission_action",
  internal_review: "use_task_review_action",
  client_review: "use_delivery_review_action",
  approved: "use_approval_decision_action",
  revision_requested: "use_approval_decision_action",
};
const commentSchema = z.object({
  body: z.string().trim().min(1).max(10000),
  visibility: z.enum(["client", "internal"]).default("client"),
});
const reorderSchema = z.object({
  requestIds: z
    .array(z.string().min(1).max(100))
    .min(1)
    .refine(
      (ids) => new Set(ids).size === ids.length,
      "Queue IDs must be unique.",
    ),
});
const allocateSchema = z.object({
  expectedVersion: z.number().int().positive(),
});
const releaseSchema = z.object({ reason: z.string().trim().min(3).max(500) });

interface RequestRow {
  id: string;
  organization_id: string;
  project_id: string;
  project_name: string;
  title: string;
  summary: string;
  objective: string;
  service_type: string | null;
  target_at: string | null;
  clock_paused_at: string | null;
  status: z.infer<typeof requestStatus>;
  version: number;
  priority: z.infer<typeof priority>;
  desired_timing: string | null;
  references_json: string;
  queue_position: number;
  created_by: string;
  created_by_name: string;
  created_at: string;
  updated_at: string;
  lane_number: number | null;
  active_task_count: number;
  pending_approval_kind: string | null;
  latest_brief_approval: string | null;
  pool_state: string | null;
  capacity_pool_id: string | null;
}

router.get("/api/orgs/:organizationId/requests", async (c) => {
  const actor = c.get("actor");
  if (!actor) return c.json({ error: "unauthorized" }, 401);
  const organizationId = c.req.param("organizationId");
  const role = await organizationRole(c.env, actor, organizationId);
  if (!role) return c.json({ error: "not_found" }, 404);
  const scope = await requestScopeClause(actor, role);
  const rows = await c.env.DB.prepare(
    `
    SELECT r.id, r.organization_id, r.project_id, p.name AS project_name, r.title, r.summary, r.objective, r.service_type,
      r.target_at, r.clock_paused_at, r.capacity_pool_id, (SELECT cp.state FROM capacity_pools cp WHERE cp.id=r.capacity_pool_id AND cp.organization_id=r.organization_id) AS pool_state,
      (SELECT a.approval_kind FROM approvals a WHERE a.organization_id = r.organization_id AND a.request_id = r.id AND a.state = 'pending' AND a.submitted_version = r.version ORDER BY a.created_at DESC LIMIT 1) AS pending_approval_kind,
      (SELECT a.state FROM approvals a JOIN brief_versions b ON b.id = a.brief_version_id AND b.organization_id = a.organization_id WHERE a.organization_id = r.organization_id AND a.request_id = r.id AND a.approval_kind = 'first_brief' ORDER BY b.version_number DESC LIMIT 1) AS latest_brief_approval,
      r.status, r.version, r.priority, r.desired_timing, r.references_json, r.queue_position, r.created_by,
      creator.display_name AS created_by_name, r.created_at, r.updated_at,
      a.lane_number, (SELECT COUNT(*) FROM specialist_tasks t WHERE t.organization_id = r.organization_id
        AND t.request_id = r.id AND t.status <> 'done') AS active_task_count
    FROM requests r
    JOIN projects p ON p.organization_id = r.organization_id AND p.id = r.project_id
    JOIN app_users creator ON creator.id = r.created_by
    LEFT JOIN lane_allocations a ON a.organization_id = r.organization_id AND a.request_id = r.id AND a.released_at IS NULL
    WHERE r.organization_id = ? AND r.deleted_at IS NULL ${scope.sql}
    ORDER BY CASE WHEN r.status = 'queued' THEN 0 ELSE 1 END, r.queue_position, r.updated_at DESC
  `,
  )
    .bind(organizationId, ...scope.params)
    .all<RequestRow>();
  const viewer = await requestViewer(c.env, actor.id, organizationId, role);
  return c.json({
    requests: await Promise.all(rows.results.map((row) => shapeRequestForViewer(c.env, row, viewer))),
  });
});

router.get("/api/orgs/:organizationId/requests/:requestId", async (c) => {
  const actor = c.get("actor");
  if (!actor) return c.json({ error: "unauthorized" }, 401);
  const organizationId = c.req.param("organizationId");
  const requestId = c.req.param("requestId");
  const role = await organizationRole(c.env, actor, organizationId);
  if (!role || !(await canAccessRequest(c.env, actor.id, organizationId, requestId, role)))
    return c.json({ error: "not_found" }, 404);
  const row = await getRequest(c.env, organizationId, requestId);
  if (!row) return c.json({ error: "not_found" }, 404);
  return c.json({ request: await shapeRequestForViewer(c.env, row, await requestViewer(c.env, actor.id, organizationId, role)) });
});

router.post("/api/orgs/:organizationId/requests", async (c) => {
  const actor = c.get("actor");
  if (!actor) return c.json({ error: "unauthorized" }, 401);
  const organizationId = c.req.param("organizationId");
  const role = await organizationRole(c.env, actor, organizationId);
  if (!role) return c.json({ error: "not_found" }, 404);
  if (
    !["admin", "super_admin", "pm", "client_owner", "client_member"].includes(
      role,
    )
  )
    return c.json({ error: "forbidden" }, 403);
  if (role === "client_member") {
    const permission = await c.env.DB.prepare(
      `SELECT can_submit FROM memberships WHERE organization_id = ? AND user_id = ?`,
    )
      .bind(organizationId, actor.id)
      .first<{ can_submit: number }>();
    if (permission?.can_submit !== 1)
      return c.json({ error: "request_permission_required" }, 403);
  }

  const parsed = createRequestSchema.safeParse(
    await c.req.json().catch(() => undefined),
  );
  if (!parsed.success)
    return c.json(
      { error: "invalid_request", details: parsed.error.flatten() },
      400,
    );
  const org = await c.env.DB.prepare(
    `SELECT status, (SELECT subscription_state FROM organization_entitlements e
    WHERE e.organization_id = organizations.id) AS subscription_state FROM organizations WHERE id = ?`,
  )
    .bind(organizationId)
    .first<{ status: string; subscription_state: string | null }>();
  if (!org || org.status === "closed")
    return c.json({ error: "not_found" }, 404);
  if (org.status === "paused")
    return c.json({ error: "organization_paused" }, 409);
  const onboarding = await c.env.DB.prepare(
    `SELECT status FROM onboarding_records WHERE organization_id = ?`,
  )
    .bind(organizationId)
    .first<{ status: string }>();
  if (
    (role === "client_owner" || role === "client_member") &&
    onboarding?.status !== "complete"
  ) {
    return c.json({ error: "onboarding_incomplete" }, 409);
  }

  const project = await c.env.DB.prepare(
    `SELECT id FROM projects WHERE organization_id = ? AND id = ? AND state <> 'closed'`,
  )
    .bind(organizationId, parsed.data.projectId)
    .first<{ id: string }>();
  if (!project) return c.json({ error: "project_not_found" }, 404);

  const pool = parsed.data.capacityPoolId
    ? await c.env.DB.prepare(
        "SELECT id FROM capacity_pools WHERE id=? AND organization_id=? AND state='active' AND (project_id IS NULL OR project_id=?)",
      )
        .bind(parsed.data.capacityPoolId, organizationId, project.id)
        .first<{ id: string }>()
    : await c.env.DB.prepare(
        "SELECT id FROM capacity_pools WHERE organization_id=? AND state='active' AND (project_id IS NULL OR project_id=?) ORDER BY project_id IS NULL LIMIT 1",
      )
        .bind(organizationId, project.id)
        .first<{ id: string }>();
  if (!pool) return c.json({ error: "active_agreement_required" }, 409);
  if (!parsed.data.capacityPoolId) {
    const eligible = await c.env.DB.prepare(
      "SELECT COUNT(*) AS n FROM capacity_pools WHERE organization_id=? AND state='active' AND (project_id IS NULL OR project_id=?)",
    )
      .bind(organizationId, project.id)
      .first<{ n: number }>();
    if ((eligible?.n ?? 0) > 1)
      return c.json({ error: "choose_funding_agreement" }, 400);
  }
  const services = await servicesForPool(c.env, organizationId, pool.id, project.id);
  if (!services.length) return c.json({ error: "agreement_services_unconfigured" }, 409);
  const serviceName = services.find((name) => name.toLowerCase() === parsed.data.serviceType.toLowerCase());
  if (!serviceName) return c.json({ error: "service_not_in_agreement" }, 400);
  const requestId = newId();
  const status =
    parsed.data.submit && (role === "client_owner" || role === "client_member")
      ? "submitted"
      : "draft";
  const transitionRole =
    role === "client_owner" || role === "client_member" ? role : null;
  const maxPosition = await c.env.DB.prepare(
    `SELECT COALESCE(MAX(queue_position), 0) AS position FROM requests
    WHERE organization_id = ? AND status = 'queued' AND deleted_at IS NULL`,
  )
    .bind(organizationId)
    .first<{ position: number }>();
  const position = (maxPosition?.position ?? 0) + 1;
  const commonInsert = c.env.DB.prepare(
    `INSERT INTO requests
    (id, organization_id, project_id, capacity_pool_id, title, summary, objective, service_type, status, created_by, updated_by,
     last_transition_role, last_transition_reason, priority, desired_timing, references_json, queue_position)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?, ?, NULL, ?, ?, ?, ?)`,
  ).bind(
    requestId,
    organizationId,
    project.id,
    pool.id,
    parsed.data.title,
    parsed.data.summary,
    parsed.data.objective,
    serviceName,
    actor.id,
    actor.id,
    transitionRole,
    parsed.data.priority,
    parsed.data.desiredTiming || null,
    JSON.stringify(parsed.data.references),
    position,
  );
  const statements = [commonInsert];
  if (status === "submitted") {
    statements.push(
      c.env.DB.prepare(
        `UPDATE requests SET status = 'submitted', version = version + 1,
      last_transition_role = ?, updated_by = ?, last_transition_reason = 'Client submitted request',
      updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE organization_id = ? AND id = ? AND status = 'draft'`,
      ).bind(transitionRole, actor.id, organizationId, requestId),
    );
    statements.push(...queueWorkflowNotification(c.env.DB, {
      type: "request_submitted",
      organizationId,
      requestId,
      eventId: requestId,
      expectedStatus: "submitted",
      expectedVersion: 2,
    }));
  }
  try {
    await c.env.DB.batch(statements);
  } catch (error) {
    return mapRequestError(c, error);
  }
  const row = await getRequest(c.env, organizationId, requestId);
  return c.json(
    {
      request: row
        ? await shapeRequestForViewer(c.env, row, await requestViewer(c.env, actor.id, organizationId, role))
        : null,
    },
    201,
  );
});

router.post(
  "/api/orgs/:organizationId/requests/:requestId/transition",
  async (c) => {
    const actor = c.get("actor");
    if (!actor) return c.json({ error: "unauthorized" }, 401);
    const organizationId = c.req.param("organizationId");
    const requestId = c.req.param("requestId");
    const role = await organizationRole(c.env, actor, organizationId);
    if (!role) return c.json({ error: "not_found" }, 404);
    const parsed = transitionSchema.safeParse(
      await c.req.json().catch(() => undefined),
    );
    if (!parsed.success)
      return c.json(
        { error: "invalid_transition", details: parsed.error.flatten() },
        400,
      );
    if (
      role === "specialist" &&
      !(await canAccessRequest(
        c.env,
        actor.id,
        organizationId,
        requestId,
        role,
      ))
    ) {
      return c.json({ error: "not_found" }, 404);
    }
    const action = requiredWorkflowActions[parsed.data.toStatus];
    if (action) return c.json({ error: action }, 409);
    if (role === "client_member" && parsed.data.toStatus === "submitted") {
      const membership = await c.env.DB.prepare(
        `SELECT can_submit FROM memberships WHERE organization_id = ? AND user_id = ?`,
      )
        .bind(organizationId, actor.id)
        .first<{ can_submit: number }>();
      if (membership?.can_submit !== 1)
        return c.json({ error: "request_permission_required" }, 403);
    }

    const current = await c.env.DB.prepare(
      `SELECT status,version,capacity_pool_id,project_id,service_type FROM requests
    WHERE organization_id = ? AND id = ? AND deleted_at IS NULL`,
    )
      .bind(organizationId, requestId)
      .first<{ status: z.infer<typeof requestStatus>; version: number; capacity_pool_id: string | null; project_id: string; service_type: string | null }>();
    if (!current) return c.json({ error: "not_found" }, 404);
    if (current.version !== parsed.data.expectedVersion)
      return c.json({ error: "request_changed_or_stale" }, 409);
    if (current.status === "draft" && parsed.data.toStatus === "submitted" && current.service_type?.trim()) {
      const services = current.capacity_pool_id
        ? await servicesForPool(c.env, organizationId, current.capacity_pool_id, current.project_id)
        : [];
      if (!services.some((name) => name.toLowerCase() === current.service_type?.trim().toLowerCase()))
        return c.json({ error: "service_not_in_agreement" }, 409);
    }
    const reopensProduction = ["revision_requested", "internal_review"].includes(current.status) &&
      parsed.data.toStatus === "in_progress";
    if (reopensProduction && !parsed.data.reason)
      return c.json({ error: "revision_reason_required" }, 400);
    const permitted = await c.env.DB.prepare(
      `SELECT client_visible FROM workflow_transitions
    WHERE organization_id = ? AND from_status = ? AND to_status = ? AND actor_role = ? AND enabled = 1`,
    )
      .bind(organizationId, current.status, parsed.data.toStatus, role)
      .first<{ client_visible: number }>();
    if (!permitted)
      return c.json(
        {
          error: "transition_not_configured",
          from: current.status,
          to: parsed.data.toStatus,
        },
        409,
      );
    const clientVisible = !reopensProduction && permitted.client_visible === 1;
    let update: D1Result;
    const statements = [c.env.DB.prepare(
      `UPDATE requests SET status = ?, version = version + 1, updated_by = ?,
      last_transition_role = ?, last_transition_reason = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
      WHERE organization_id = ? AND id = ? AND status = ? AND version = ?`,
    ).bind(
      parsed.data.toStatus,
      actor.id,
      role,
      parsed.data.reason || null,
      organizationId,
      requestId,
      current.status,
      parsed.data.expectedVersion,
    )];
    let notificationType: WorkflowNotificationEvent["type"] | undefined;
    if (parsed.data.toStatus === "submitted") notificationType = "request_submitted";
    else if (["needs_client_info", "waiting_on_client"].includes(parsed.data.toStatus)) notificationType = "client_info_requested";
    else if (parsed.data.toStatus === "delivered") notificationType = "request_delivered";
    if (notificationType) statements.push(...queueWorkflowNotification(c.env.DB, {
      type: notificationType,
      organizationId,
      requestId,
      eventId: `${requestId}:${current.version + 1}`,
      expectedStatus: parsed.data.toStatus,
      expectedVersion: current.version + 1,
    }));
    else if (reopensProduction) statements.push(...queueWorkflowNotification(c.env.DB, {
      type: "task_returned",
      organizationId,
      requestId,
      eventId: `${requestId}:${current.version + 1}`,
      expectedStatus: "in_progress",
      expectedVersion: current.version + 1,
    }));
    try {
      const results = await c.env.DB.batch(statements);
      update = results[0]!;
    } catch (error) {
      return mapRequestError(c, error);
    }
    // D1 includes trigger side effects in meta.changes, so a valid transition can affect several rows.
    if (update.meta.changes === 0)
      return c.json({ error: "request_changed_or_stale" }, 409);
    const row = await getRequest(c.env, organizationId, requestId);
    return c.json({
      request: row
        ? await shapeRequestForViewer(c.env, row, await requestViewer(c.env, actor.id, organizationId, role))
        : null,
      clientVisible,
    });
  },
);

router.post(
  "/api/orgs/:organizationId/requests/:requestId/allocate",
  async (c) => {
    const actor = c.get("actor");
    if (!actor) return c.json({ error: "unauthorized" }, 401);
    const organizationId = c.req.param("organizationId");
    const requestId = c.req.param("requestId");
    const role = await organizationRole(c.env, actor, organizationId);
    if (!role) return c.json({ error: "not_found" }, 404);
    if (!(role === "admin" || role === "super_admin" || role === "pm"))
      return c.json({ error: "forbidden" }, 403);
    const parsed = allocateSchema.safeParse(
      await c.req.json().catch(() => undefined),
    );
    if (!parsed.success)
      return c.json(
        { error: "invalid_allocation", details: parsed.error.flatten() },
        400,
      );
    const request = await c.env.DB.prepare(
      `SELECT status, version FROM requests WHERE organization_id = ? AND id = ? AND deleted_at IS NULL`,
    )
      .bind(organizationId, requestId)
      .first<{ status: string; version: number }>();
    if (!request) return c.json({ error: "not_found" }, 404);
    if (
      request.status !== "queued" ||
      request.version !== parsed.data.expectedVersion
    )
      return c.json({ error: "request_changed_or_stale" }, 409);

    const pool = await c.env.DB.prepare(
      `SELECT p.id,p.lanes,p.agreement_id,r.project_id,r.service_type FROM requests r
       JOIN capacity_pools p ON p.id=r.capacity_pool_id AND p.organization_id=r.organization_id
         AND (p.project_id IS NULL OR p.project_id=r.project_id)
       WHERE r.id=? AND r.organization_id=? AND p.state='active'`,
    )
      .bind(requestId, organizationId)
      .first<{ id: string; lanes: number; agreement_id: string | null; project_id: string; service_type: string | null }>();
    if (!pool) return c.json({ error: "active_agreement_required" }, 409);
    const requestedService = pool.service_type?.trim().toLowerCase();
    if (requestedService) {
      const services = await servicesForPool(c.env, organizationId, pool.id, pool.project_id);
      if (!services.some((name) => name.toLowerCase() === requestedService))
        return c.json({ error: "service_not_in_agreement" }, 409);
    }
    const allocationId = newId();
    try {
      const result = await c.env.DB.prepare(
        `WITH RECURSIVE slots(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM slots WHERE n<?)
      INSERT INTO lane_allocations(id,organization_id,request_id,lane_number,allocated_by,capacity_pool_id)
      SELECT ?,?,?,n,?,? FROM slots WHERE NOT EXISTS(SELECT 1 FROM lane_allocations WHERE capacity_pool_id=? AND lane_number=n AND released_at IS NULL) AND ?>0 ORDER BY n LIMIT 1`,
      )
        .bind(
          pool.lanes,
          allocationId,
          organizationId,
          requestId,
          actor.id,
          pool.id,
          pool.id,
          pool.lanes,
        )
        .run();
      // The insert trigger also changes the request and appends history, audit, and notifications.
      if (result.meta.changes === 0)
        return c.json({ error: "no_lane_available" }, 409);
    } catch (error) {
      return mapRequestError(c, error);
    }
    const eligibility = await c.env.DB.prepare("SELECT terms_json FROM agreements WHERE id=? AND organization_id=?")
      .bind(pool.agreement_id, organizationId).first<{ terms_json: string }>();
    if (eligibility) {
      const t = JSON.parse(eligibility.terms_json);
      if (t.turnaroundDays) {
        const calendar = await studioCalendar(c.env);
        const target = addBusinessDays(
          calendarDay(new Date(), calendar.timezone),
          t.turnaroundDays,
          calendar.weekdays,
          calendar.holidays,
        );
        await c.env.DB.prepare(
          "UPDATE requests SET target_at=? WHERE id=? AND target_at IS NULL",
        )
          .bind(target, requestId)
          .run();
      }
    }
    const allocation = await c.env.DB.prepare(
      `SELECT lane_number, allocated_at FROM lane_allocations WHERE id = ?`,
    )
      .bind(allocationId)
      .first<{ lane_number: number; allocated_at: string }>();
    return c.json({ allocation }, 201);
  },
);

router.post(
  "/api/orgs/:organizationId/requests/:requestId/release-lane",
  async (c) => {
    const actor = c.get("actor");
    if (!actor) return c.json({ error: "unauthorized" }, 401);
    const organizationId = c.req.param("organizationId");
    const requestId = c.req.param("requestId");
    const role = await organizationRole(c.env, actor, organizationId);
    if (!role) return c.json({ error: "not_found" }, 404);
    if (!(role === "admin" || role === "super_admin" || role === "pm"))
      return c.json({ error: "forbidden" }, 403);
    const parsed = releaseSchema.safeParse(
      await c.req.json().catch(() => undefined),
    );
    if (!parsed.success)
      return c.json(
        { error: "invalid_release", details: parsed.error.flatten() },
        400,
      );
    const result = await c.env.DB.prepare(
      `UPDATE lane_allocations SET released_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
      released_by = ?, release_reason = ?
    WHERE organization_id = ? AND request_id = ? AND released_at IS NULL
      AND EXISTS (SELECT 1 FROM requests r WHERE r.organization_id = lane_allocations.organization_id
        AND r.id = lane_allocations.request_id AND r.status = 'delivered')`,
    )
      .bind(actor.id, parsed.data.reason, organizationId, requestId)
      .run();
    // The release trigger records lane history and audit details in the same statement.
    if (result.meta.changes === 0 && !(await c.env.DB.prepare(
      "SELECT 1 FROM requests WHERE organization_id=? AND id=? AND status='delivered' AND deleted_at IS NULL",
    ).bind(organizationId, requestId).first()))
      return c.json({ error: "lane_release_requires_delivered_request" }, 409);
    return c.json({ released: true });
  },
);

router.post("/api/orgs/:organizationId/requests/reorder", async (c) => {
  const actor = c.get("actor");
  if (!actor) return c.json({ error: "unauthorized" }, 401);
  const organizationId = c.req.param("organizationId");
  const role = await organizationRole(c.env, actor, organizationId);
  if (!role) return c.json({ error: "not_found" }, 404);
  if (!(
    role === "admin" ||
    role === "super_admin" ||
    role === "pm" ||
    role === "client_owner" ||
    role === "client_member"
  )) {
    return c.json({ error: "forbidden" }, 403);
  }
  if (role === "client_member") {
    const membership = await c.env.DB.prepare(
      `SELECT can_submit FROM memberships WHERE organization_id = ? AND user_id = ?`,
    )
      .bind(organizationId, actor.id)
      .first<{ can_submit: number }>();
    if (membership?.can_submit !== 1)
      return c.json({ error: "request_permission_required" }, 403);
  }
  const parsed = reorderSchema.safeParse(
    await c.req.json().catch(() => undefined),
  );
  if (!parsed.success)
    return c.json(
      { error: "invalid_queue_order", details: parsed.error.flatten() },
      400,
    );
  const current = await c.env.DB.prepare(
    `SELECT id FROM requests WHERE organization_id = ? AND status = 'queued' AND deleted_at IS NULL ORDER BY queue_position`,
  )
    .bind(organizationId)
    .all<{ id: string }>();
  const currentIds = current.results.map((row) => row.id).sort();
  const proposedIds = [...parsed.data.requestIds].sort();
  if (
    currentIds.length !== proposedIds.length ||
    currentIds.some((id, index) => id !== proposedIds[index])
  ) {
    return c.json({ error: "queue_changed_or_incomplete" }, 409);
  }
  const orderedBefore = current.results.map((row) => row.id);
  const orderedAfterJson = JSON.stringify(parsed.data.requestIds);
  const beforeJson = JSON.stringify(orderedBefore);
  try {
    const results = await c.env.DB.batch([
      c.env.DB.prepare(
        `WITH proposed AS (
          SELECT value AS id, CAST(key AS INTEGER) + 1 AS position FROM json_each(?)
        )
        UPDATE requests SET queue_position = (SELECT position FROM proposed WHERE proposed.id = requests.id),
          version = version + 1, updated_by = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
        WHERE organization_id = ? AND status = 'queued' AND deleted_at IS NULL
          AND id IN (SELECT id FROM proposed)
          AND (SELECT COUNT(*) FROM requests WHERE organization_id = ? AND status = 'queued' AND deleted_at IS NULL)
            = (SELECT COUNT(*) FROM proposed)
          AND NOT EXISTS (SELECT 1 FROM requests q WHERE q.organization_id = ? AND q.status = 'queued'
            AND q.deleted_at IS NULL AND q.id NOT IN (SELECT id FROM proposed))`,
      ).bind(
        orderedAfterJson,
        actor.id,
        organizationId,
        organizationId,
        organizationId,
      ),
      c.env.DB.prepare(
        `INSERT INTO audit_events
        (id, actor_user_id, organization_id, action, subject_type, subject_id, reason, before_json, after_json)
        SELECT ?, ?, ?, 'request_queue_reordered', 'organization', ?, 'Queue order changed', ?, ?
        WHERE (SELECT COUNT(*) FROM requests WHERE organization_id = ? AND status = 'queued' AND deleted_at IS NULL)
            = (SELECT COUNT(*) FROM json_each(?))
          AND NOT EXISTS (SELECT 1 FROM requests q WHERE q.organization_id = ? AND q.status = 'queued'
            AND q.deleted_at IS NULL AND q.id NOT IN (SELECT value FROM json_each(?)))
          AND NOT EXISTS (SELECT 1 FROM json_each(?) p WHERE NOT EXISTS (
            SELECT 1 FROM requests r WHERE r.organization_id = ? AND r.id = p.value AND r.status = 'queued'
              AND r.deleted_at IS NULL AND r.queue_position = CAST(p.key AS INTEGER) + 1))`,
      ).bind(
        newId(),
        actor.id,
        organizationId,
        organizationId,
        beforeJson,
        orderedAfterJson,
        organizationId,
        orderedAfterJson,
        organizationId,
        orderedAfterJson,
        orderedAfterJson,
        organizationId,
      ),
    ]);
    if (
      results[0]?.meta.changes !== parsed.data.requestIds.length ||
      results[1]?.meta.changes !== 1
    ) {
      return c.json({ error: "queue_changed_or_incomplete" }, 409);
    }
  } catch {
    return c.json({ error: "queue_changed_or_incomplete" }, 409);
  }
  return c.json({ orderedRequestIds: parsed.data.requestIds });
});

router.get(
  "/api/orgs/:organizationId/requests/:requestId/events",
  async (c) => {
    const actor = c.get("actor");
    if (!actor) return c.json({ error: "unauthorized" }, 401);
    const organizationId = c.req.param("organizationId");
    const requestId = c.req.param("requestId");
    const role = await organizationRole(c.env, actor, organizationId);
    if (
      !role ||
      !(await canAccessRequest(
        c.env,
        actor.id,
        organizationId,
        requestId,
        role,
      ))
    )
      return c.json({ error: "not_found" }, 404);
    const client = role === "client_owner" || role === "client_member";
    const events = await c.env.DB.prepare(
      `SELECT e.id, e.event_type, e.from_status, e.to_status, e.reason,
      e.client_visible, e.created_at, u.display_name AS actor_name
    FROM request_events e LEFT JOIN app_users u ON u.id = e.actor_user_id
    WHERE e.organization_id = ? AND e.request_id = ? ${client ? "AND e.client_visible = 1" : ""}
    ORDER BY e.created_at DESC`,
    )
      .bind(organizationId, requestId)
      .all();
    return c.json({ events: events.results });
  },
);

router.get(
  "/api/orgs/:organizationId/requests/:requestId/comments",
  async (c) => {
    const actor = c.get("actor");
    if (!actor) return c.json({ error: "unauthorized" }, 401);
    const organizationId = c.req.param("organizationId");
    const requestId = c.req.param("requestId");
    const role = await organizationRole(c.env, actor, organizationId);
    if (
      !role ||
      !(await canAccessRequest(
        c.env,
        actor.id,
        organizationId,
        requestId,
        role,
      ))
    )
      return c.json({ error: "not_found" }, 404);
    const client = role === "client_owner" || role === "client_member";
    const comments = await c.env.DB.prepare(
      `SELECT c.id, c.body, c.visibility, c.created_at, u.id AS author_id, u.display_name AS author_name
    FROM comments c JOIN app_users u ON u.id = c.author_user_id
    WHERE c.organization_id = ? AND c.request_id = ? AND c.deleted_at IS NULL ${client ? "AND c.visibility = 'client'" : ""}
    ORDER BY c.created_at ASC`,
    )
      .bind(organizationId, requestId)
      .all();
    return c.json({ comments: comments.results });
  },
);

router.post(
  "/api/orgs/:organizationId/requests/:requestId/comments",
  async (c) => {
    const actor = c.get("actor");
    if (!actor) return c.json({ error: "unauthorized" }, 401);
    const organizationId = c.req.param("organizationId");
    const requestId = c.req.param("requestId");
    const role = await organizationRole(c.env, actor, organizationId);
    if (
      !role ||
      !(await canAccessRequest(
        c.env,
        actor.id,
        organizationId,
        requestId,
        role,
      ))
    )
      return c.json({ error: "not_found" }, 404);
    const parsed = commentSchema.safeParse(
      await c.req.json().catch(() => undefined),
    );
    if (!parsed.success)
      return c.json(
        { error: "invalid_comment", details: parsed.error.flatten() },
        400,
      );
    if (role === "client_owner" || role === "client_member")
      return c.json({ error: "conversation_uses_slack" }, 410);
    if (parsed.data.visibility !== "internal")
      return c.json({ error: "new_notes_must_be_internal" }, 400);
    const id = newId();
    await c.env.DB.batch([
      c.env.DB.prepare(
        `INSERT INTO comments (id, organization_id, request_id, author_user_id, body, visibility)
      VALUES (?, ?, ?, ?, ?, ?)`,
      ).bind(
        id,
        organizationId,
        requestId,
        actor.id,
        parsed.data.body,
        parsed.data.visibility,
      ),
      c.env.DB.prepare(
        `INSERT INTO audit_events (id, actor_user_id, organization_id, action, subject_type, subject_id, reason, client_visible, request_id)
      VALUES (?, ?, ?, 'comment_added', 'comment', ?, ?, ?, ?)`,
      ).bind(
        newId(),
        actor.id,
        organizationId,
        id,
        "Internal production note",
        0,
        requestId,
      ),
    ]);
    return c.json(
      {
        comment: {
          id,
          body: parsed.data.body,
          visibility: parsed.data.visibility,
          authorId: actor.id,
          authorName: actor.displayName,
        },
      },
      201,
    );
  },
);

export function routeRequests(app: Hono<AppEnv>): void {
  app.route("/", router);
}

type RequestViewer = { client: boolean; canSubmit: boolean; canApprove: boolean; onboardingComplete: boolean; organizationPaused: boolean; transitions: Set<string>; services: Map<string, Promise<string[]>> };

async function requestViewer(env: AppEnv["Bindings"], userId: string, organizationId: string, role: OrganizationRole): Promise<RequestViewer> {
  const client = role === "client_owner" || role === "client_member";
  if (!client) return { client: false, canSubmit: false, canApprove: false, onboardingComplete: false, organizationPaused: false, transitions: new Set(), services: new Map() };
  const [membership, transitions, setup] = await Promise.all([
    env.DB.prepare("SELECT client_role, can_submit, can_approve FROM memberships WHERE organization_id = ? AND user_id = ?")
      .bind(organizationId, userId).first<{ client_role: string; can_submit: number; can_approve: number }>(),
    env.DB.prepare("SELECT from_status, to_status FROM workflow_transitions WHERE organization_id = ? AND actor_role = ? AND enabled = 1")
      .bind(organizationId, role).all<{ from_status: string; to_status: string }>(),
    env.DB.prepare(`SELECT o.status, EXISTS(SELECT 1 FROM onboarding_records ob WHERE ob.organization_id=o.id AND ob.status='complete') AS onboarding_complete
      FROM organizations o WHERE o.id=?`).bind(organizationId).first<{ status: string; onboarding_complete: number }>(),
  ]);
  return {
    client: true,
    canSubmit: membership?.client_role === "owner" || membership?.can_submit === 1,
    canApprove: membership?.client_role === "owner" || membership?.can_approve === 1,
    onboardingComplete: setup?.onboarding_complete === 1,
    organizationPaused: setup?.status === "paused" || setup?.status === "closed",
    transitions: new Set(transitions.results.map((transition) => `${transition.from_status}:${transition.to_status}`)),
    services: new Map(),
  };
}

async function shapeRequestForViewer(env: AppEnv["Bindings"], row: RequestRow, viewer: RequestViewer) {
  let serviceAllowed = true;
  if (viewer.client && row.status === "draft" && row.service_type?.trim()) {
    if (!row.capacity_pool_id) serviceAllowed = false;
    else {
      const key = JSON.stringify([row.capacity_pool_id, row.project_id]);
      let services = viewer.services.get(key);
      if (!services) {
        services = servicesForPool(env, row.organization_id, row.capacity_pool_id, row.project_id);
        viewer.services.set(key, services);
      }
      serviceAllowed = (await services).some((name) => name.toLowerCase() === row.service_type?.trim().toLowerCase());
    }
  }
  return shapeRequest(row, viewer, serviceAllowed);
}

function nextRequestAction(row: RequestRow, viewer: RequestViewer, serviceAllowed: boolean) {
  const result = (owner: "client" | "studio" | "complete", label: string, kind: string | null = null, canAct = false, allowedDecisions: string[] = []) => ({ owner, label, kind, canAct, allowedDecisions });
  const canReview = viewer.client && viewer.canApprove;
  const decisions = (firstBrief: boolean) => canReview ? [
    ...(firstBrief || viewer.transitions.has(`${row.status}:approved`) ? ["approved"] : []),
    ...(viewer.transitions.has(`${row.status}:revision_requested`) ? ["revision_requested"] : []),
  ] : [];
  switch (row.status) {
    case "draft":
      if (viewer.client && !viewer.onboardingComplete) return result("client", "Complete onboarding and have your project manager review it before submitting");
      if (viewer.client && (viewer.organizationPaused || row.pool_state === "paused")) return result("studio", "Your plan is paused; your project manager can help");
      if (viewer.client && !serviceAllowed) return result("studio", "A studio admin needs to update the agreement's services");
      if (viewer.client && viewer.canSubmit && !viewer.transitions.has(`${row.status}:submitted`)) return result("studio", "The studio needs to enable request submission");
      return result("client", "Submit the request to your project manager", "submit_request", viewer.client && viewer.canSubmit && viewer.transitions.has(`${row.status}:submitted`));
    case "needs_client_info":
    case "waiting_on_client":
      if (viewer.client && !viewer.onboardingComplete) return result("client", "Complete onboarding and have your project manager review it before sending this request");
      if (viewer.client && viewer.canSubmit && !viewer.transitions.has(`${row.status}:submitted`)) return result("studio", "The studio needs to enable the return for review");
      return result("client", "Provide the information your project manager requested", "provide_information", viewer.client && viewer.canSubmit && viewer.transitions.has(`${row.status}:submitted`));
    case "brief_ready":
      return row.pending_approval_kind === "first_brief"
        ? result("client", "Review the brief", "review_brief", decisions(true).length > 0, decisions(true))
        : result("studio", row.latest_brief_approval === "approved" ? "Your project manager will queue the request" : "Your project manager is preparing the brief");
    case "client_review":
      if (viewer.client && viewer.canApprove && row.pending_approval_kind === "deliverable" && decisions(false).length === 0)
        return result("studio", "The studio needs to enable the review decisions");
      return row.pending_approval_kind === "deliverable"
        ? result("client", "Review the work", "review_deliverable", decisions(false).length > 0, decisions(false))
        : result("studio", "Your project manager is checking the review");
    case "submitted":
    case "pm_review": return result("studio", "Your project manager is preparing the brief");
    case "queued": return result("studio", "Your project manager will schedule the work");
    case "in_progress":
    case "internal_review": return result("studio", "Your studio team is working on the request");
    case "revision_requested": return result("studio", "Your project manager is reviewing the requested changes");
    case "approved": return result("studio", "Your project manager will close the request");
    case "on_hold": return result("studio", "Your project manager will update you when work resumes");
    case "delivered": return result("complete", "This request has been delivered");
    case "cancelled": return result("complete", "This request was cancelled");
    default: return result("studio", "Your project manager will provide the next update");
  }
}

function shapeRequest(row: RequestRow, viewer: RequestViewer, serviceAllowed: boolean) {
  return {
    id: row.id,
    organizationId: row.organization_id,
    projectId: row.project_id,
    projectName: row.project_name,
    title: row.title,
    summary: row.summary,
    objective: row.objective,
    serviceType: row.service_type,
    targetAt: row.target_at,
    clockPausedAt: row.clock_paused_at,
    status:
      viewer.client && row.status === "internal_review"
        ? "in_progress"
        : row.status,
    version: row.version,
    priority: row.priority,
    desiredTiming: row.desired_timing,
    references: JSON.parse(row.references_json) as string[],
    queuePosition: row.queue_position,
    createdBy: row.created_by,
    createdByName: row.created_by_name,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    laneNumber: row.lane_number,
    activeTaskCount: row.active_task_count,
    nextAction: nextRequestAction(row, viewer, serviceAllowed),
  };
}

async function getRequest(
  env: AppEnv["Bindings"],
  organizationId: string,
  requestId: string,
) {
  return env.DB.prepare(
    `SELECT r.id, r.organization_id, r.project_id, p.name AS project_name, r.title, r.summary,
      r.target_at,r.clock_paused_at,r.objective, r.service_type, r.status, r.version, r.priority, r.desired_timing, r.references_json, r.queue_position, r.capacity_pool_id,
      (SELECT cp.state FROM capacity_pools cp WHERE cp.id=r.capacity_pool_id AND cp.organization_id=r.organization_id) AS pool_state,
      r.created_by, creator.display_name AS created_by_name, r.created_at, r.updated_at, a.lane_number,
      (SELECT ap.approval_kind FROM approvals ap WHERE ap.organization_id = r.organization_id AND ap.request_id = r.id AND ap.state = 'pending' AND ap.submitted_version = r.version ORDER BY ap.created_at DESC LIMIT 1) AS pending_approval_kind,
      (SELECT ap.state FROM approvals ap JOIN brief_versions b ON b.id = ap.brief_version_id AND b.organization_id = ap.organization_id WHERE ap.organization_id = r.organization_id AND ap.request_id = r.id AND ap.approval_kind = 'first_brief' ORDER BY b.version_number DESC LIMIT 1) AS latest_brief_approval,
      (SELECT COUNT(*) FROM specialist_tasks t WHERE t.organization_id = r.organization_id AND t.request_id = r.id AND t.status <> 'done') AS active_task_count
    FROM requests r JOIN projects p ON p.organization_id = r.organization_id AND p.id = r.project_id
    JOIN app_users creator ON creator.id = r.created_by
    LEFT JOIN lane_allocations a ON a.organization_id = r.organization_id AND a.request_id = r.id AND a.released_at IS NULL
    WHERE r.organization_id = ? AND r.id = ? AND r.deleted_at IS NULL`,
  )
    .bind(organizationId, requestId)
    .first<RequestRow>();
}

async function requestScopeClause(
  actor: Actor,
  role: OrganizationRole,
): Promise<{ sql: string; params: string[] }> {
  if (role === "admin" || role === "super_admin")
    return { sql: "", params: [] };
  if (role === "pm")
    return {
      sql: `AND EXISTS (SELECT 1 FROM pm_assignments a2 WHERE a2.organization_id = r.organization_id AND a2.pm_user_id = ? AND a2.ends_at IS NULL)`,
      params: [actor.id],
    };
  if (role === "client_owner" || role === "client_member")
    return {
      sql: `AND EXISTS (SELECT 1 FROM memberships m2 WHERE m2.organization_id = r.organization_id AND m2.user_id = ?)`,
      params: [actor.id],
    };
  return {
    sql: `AND ${activeAssignmentForRequest}`,
    params: [actor.id],
  };
}

async function mapRequestError(c: Context<AppEnv>, error: unknown) {
  const message = String(error);
  if (message.includes("approval_required_for_transition"))
    return c.json({ error: "approval_required_for_transition" }, 409);
  if (message.includes("delivery_requires_completed_tasks"))
    return c.json({ error: "delivery_requires_completed_tasks" }, 409);
  if (message.includes("delivery_requires_client_approval"))
    return c.json({ error: "delivery_requires_client_approval" }, 409);
  if (message.includes("organization_paused"))
    return c.json({ error: "organization_paused" }, 409);
  if (message.includes("onboarding_incomplete"))
    return c.json({ error: "onboarding_incomplete" }, 409);
  if (message.includes("workflow_transition_not_configured"))
    return c.json({ error: "transition_not_configured" }, 409);
  if (message.includes("lane_unavailable_or_policy_pending"))
    return c.json({ error: "no_lane_available" }, 409);
  return c.json({ error: "request_conflict" }, 409);
}
