import { Hono } from "hono";
import { z } from "zod";
import {
  canClientApprove,
  canAccessRequest as requestAccessible,
  organizationRole,
} from "./authorization";
import { newId } from "./security";
import { queueWorkflowNotification } from "./workflow-notifications";
import type { AppEnv } from "./types";

const router = new Hono<AppEnv>();
const figmaReviewUrl = z.string().trim().max(2048).refine((value) => {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && ["figma.com", "www.figma.com"].includes(url.hostname)
      && !url.username && !url.password && !url.port
      && /^\/(design|file|proto|board|slides|make)\/[^/]+/.test(url.pathname);
  } catch {
    return false;
  }
}, "Paste an HTTPS link to a Figma design or prototype.");
const loomReviewUrl = z.string().trim().max(2048).refine((value) => {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && ["loom.com", "www.loom.com"].includes(url.hostname)
      && !url.username && !url.password && !url.port && /^\/share\/[a-z0-9_-]+\/?$/i.test(url.pathname);
  } catch { return false; }
});
const briefSchema = z.object({ content: z.string().trim().min(20).max(30000) });
const decisionSchema = z.object({
  decision: z.enum(["approved", "revision_requested"]),
  note: z.string().trim().max(3000).optional().default(""),
  loomUrl: loomReviewUrl.optional(),
  expectedRequestVersion: z.number().int().positive().optional(),
});
const taskCreateSchema = z.object({
  title: z.string().trim().min(3).max(180),
  internalScope: z.string().trim().max(10000).optional().default(""),
  specialistIds: z.array(z.string().min(1).max(100)).min(1).max(20)
    .refine((ids) => new Set(ids).size === ids.length, "Specialists must be unique."),
});
const assignmentSchema = z.object({
  specialistUserId: z.string().min(1).max(100),
  reason: z.string().trim().min(3).max(500),
});
const taskUpdateSchema = z.object({
  expectedVersion: z.number().int().positive().optional(),
  reason: z.string().trim().max(1000).optional(),
  status: z
    .enum([
      "assigned",
      "in_progress",
      "submitted",
      "pm_review",
      "complete",
      "blocked",
    ])
    .transform((value) => {
      const mapped: Record<string, string> = {
        submitted: "internal_review",
        pm_review: "internal_review",
        complete: "done",
      };
      return mapped[value] ?? value;
    }),
  blockReason: z.string().trim().max(2000).optional().default(""),
  reviewUrl: figmaReviewUrl.optional(),
});

router.get("/api/orgs/:organizationId/specialists", async (c) => {
  const actor = c.get("actor");
  if (!actor) return c.json({ error: "unauthorized" }, 401);
  const organizationId = c.req.param("organizationId");
  const role = await organizationRole(c.env, actor, organizationId);
  if (!role) return c.json({ error: "not_found" }, 404);
  if (!(role === "pm" || role === "admin" || role === "super_admin"))
    return c.json({ error: "forbidden" }, 403);
  const specialists = await c.env.DB.prepare(
    `SELECT id, display_name,(SELECT COUNT(*) FROM task_assignments a
      JOIN specialist_tasks t ON t.id=a.task_id AND t.organization_id=a.organization_id
      WHERE a.specialist_user_id=app_users.id AND a.ended_at IS NULL AND t.status IN ('assigned','in_progress','blocked')
        ${role === "pm" ? "AND EXISTS (SELECT 1 FROM pm_assignments mine WHERE mine.organization_id=t.organization_id AND mine.pm_user_id=? AND mine.ends_at IS NULL)" : ""}) AS active_tasks
    FROM app_users WHERE global_role='specialist' AND disabled_at IS NULL
      ${role === "pm" ? "AND id IN (SELECT specialist_user_id FROM pm_eligible_specialists WHERE pm_user_id=?)" : ""}
    ORDER BY active_tasks,display_name`,
  ).bind(...(role === "pm" ? [actor.id, actor.id] : [])).all();
  return c.json({ specialists: specialists.results });
});

router.get(
  "/api/orgs/:organizationId/requests/:requestId/briefs",
  async (c) => {
    const actor = c.get("actor");
    if (!actor) return c.json({ error: "unauthorized" }, 401);
    const organizationId = c.req.param("organizationId");
    const requestId = c.req.param("requestId");
    const role = await organizationRole(c.env, actor, organizationId);
    if (
      !role ||
      !(await requestAccessible(
        c.env,
        actor.id,
        organizationId,
        requestId,
        role,
      ))
    )
      return c.json({ error: "not_found" }, 404);
    const client = role === "client_owner" || role === "client_member";
    const rows = await c.env.DB.prepare(
      `SELECT b.id, b.version_number, b.content, b.is_first_brief, b.created_at,
      u.display_name AS created_by_name, a.id AS approval_id, a.state AS approval_state, a.decision_note
    FROM brief_versions b JOIN app_users u ON u.id = b.created_by
    LEFT JOIN approvals a ON a.organization_id = b.organization_id AND a.request_id = b.request_id
      AND a.brief_version_id = b.id AND a.approval_kind = 'first_brief'
    JOIN requests r ON r.organization_id = b.organization_id AND r.id = b.request_id
    WHERE b.organization_id = ? AND b.request_id = ? ${client ? "AND (b.is_first_brief = 1 OR r.status IN ('client_review', 'revision_requested', 'approved', 'delivered'))" : ""}
    ORDER BY b.version_number DESC`,
    )
      .bind(organizationId, requestId)
      .all();
    return c.json({ briefs: rows.results });
  },
);

router.get(
  "/api/orgs/:organizationId/requests/:requestId/approvals",
  async (c) => {
    const actor = c.get("actor");
    if (!actor) return c.json({ error: "unauthorized" }, 401);
    const organizationId = c.req.param("organizationId");
    const requestId = c.req.param("requestId");
    const role = await organizationRole(c.env, actor, organizationId);
    if (
      !role ||
      !(await requestAccessible(
        c.env,
        actor.id,
        organizationId,
        requestId,
        role,
      ))
    )
      return c.json({ error: "not_found" }, 404);
    const result = await c.env.DB.prepare(
      `SELECT a.id, a.approval_kind, a.state, a.decision_note, a.feedback_loom_url, a.submitted_version, a.deliverables_json,
      r.status, r.version
    FROM approvals a JOIN requests r ON r.organization_id = a.organization_id AND r.id = a.request_id
    WHERE a.organization_id = ? AND a.request_id = ? AND r.deleted_at IS NULL
    ORDER BY a.created_at DESC`,
    )
      .bind(organizationId, requestId)
      .all();
    const reviewLinks = role === "pm" || role === "admin" || role === "super_admin"
      ? (await c.env.DB.prepare(
          "SELECT title,review_url AS url FROM specialist_tasks WHERE organization_id=? AND request_id=? AND review_url IS NOT NULL ORDER BY id",
        ).bind(organizationId, requestId).all()).results
      : [];
    return c.json({ reviewLinks, approvals: result.results.map(({ deliverables_json, ...approval }) => ({
      ...approval, deliverables: deliverables_json ? JSON.parse(String(deliverables_json)) : [],
    })) });
  },
);

router.post(
  "/api/orgs/:organizationId/requests/:requestId/briefs",
  async (c) => {
    const actor = c.get("actor");
    if (!actor) return c.json({ error: "unauthorized" }, 401);
    const organizationId = c.req.param("organizationId");
    const requestId = c.req.param("requestId");
    const role = await organizationRole(c.env, actor, organizationId);
    if (!role || !(role === "pm" || role === "admin" || role === "super_admin"))
      return c.json({ error: "forbidden" }, 403);
    if (
      !(await requestAccessible(
        c.env,
        actor.id,
        organizationId,
        requestId,
        role,
      ))
    )
      return c.json({ error: "not_found" }, 404);
    const parsed = briefSchema.safeParse(
      await c.req.json().catch(() => undefined),
    );
    if (!parsed.success)
      return c.json(
        { error: "invalid_brief", details: parsed.error.flatten() },
        400,
      );
    const status = await c.env.DB.prepare(
      `SELECT status, version FROM requests WHERE organization_id = ? AND id = ? AND deleted_at IS NULL`,
    )
      .bind(organizationId, requestId)
      .first<{ status: string; version: number }>();
    if (!status) return c.json({ error: "not_found" }, 404);
    if (!["pm_review", "revision_requested"].includes(status.status))
      return c.json({ error: "brief_not_allowed_in_current_state" }, 409);
    const prior = await c.env.DB.prepare(
      `SELECT COALESCE(MAX(version_number), 0) AS version FROM brief_versions
    WHERE organization_id = ? AND request_id = ?`,
    )
      .bind(organizationId, requestId)
      .first<{ version: number }>();
    const latestFirstBriefDecision = await c.env.DB.prepare(
      `SELECT a.state FROM approvals a
    JOIN brief_versions b ON b.organization_id = a.organization_id AND b.id = a.brief_version_id
    WHERE a.organization_id = ? AND a.request_id = ? AND a.approval_kind = 'first_brief'
    ORDER BY b.version_number DESC LIMIT 1`,
    )
      .bind(organizationId, requestId)
      .first<{ state: string }>();
    const firstBrief =
      (prior?.version ?? 0) === 0 ||
      (status.status === "revision_requested" &&
        latestFirstBriefDecision?.state === "revision_requested");
    if (
      !firstBrief ||
      !(status.status === "pm_review" || status.status === "revision_requested")
    ) {
      return c.json({ error: "brief_not_allowed_in_current_state" }, 409);
    }
    const briefId = newId();
    const approvalId = newId();
    const statements = [
      c.env.DB.prepare(
        `INSERT INTO brief_versions (id, organization_id, request_id, version_number, content, is_first_brief, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ).bind(
        briefId,
        organizationId,
        requestId,
        (prior?.version ?? 0) + 1,
        parsed.data.content,
        firstBrief ? 1 : 0,
        actor.id,
      ),
    ];
    if (firstBrief) {
      statements.push(
        c.env.DB.prepare(
          `INSERT INTO approvals (id, organization_id, request_id, brief_version_id, approval_kind, state, submitted_version)
      VALUES (?, ?, ?, ?, 'first_brief', 'pending', ?)`,
        ).bind(
          approvalId,
          organizationId,
          requestId,
          briefId,
          status.version + 1,
        ),
      );
      statements.push(
        c.env.DB.prepare(
          `UPDATE requests SET status = 'brief_ready', version = version + 1, updated_by = ?,
      last_transition_role = ?, last_transition_reason = 'First brief prepared', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
      WHERE organization_id = ? AND id = ? AND status = ? AND version = ?`,
        ).bind(
          actor.id,
          role,
          organizationId,
          requestId,
          status.status,
          status.version,
        ),
      );
      statements.push(...queueWorkflowNotification(c.env.DB, {
        type: "brief_ready",
        organizationId,
        requestId,
        eventId: approvalId,
        expectedStatus: "brief_ready",
        expectedVersion: status.version + 1,
      }));
    }
    statements.push(
      c.env.DB.prepare(
        `INSERT INTO audit_events (id, actor_user_id, organization_id, action, subject_type, subject_id, reason, after_json, request_id)
    VALUES (?, ?, ?, 'brief_version_created', 'brief', ?, ?, json_object('version_number', ?, 'first_brief', ?), ?)`,
      ).bind(
        newId(),
        actor.id,
        organizationId,
        briefId,
        firstBrief
          ? "First brief prepared for client approval"
          : "Brief version prepared",
        (prior?.version ?? 0) + 1,
        firstBrief ? 1 : 0,
        requestId,
      ),
    );
    try {
      await c.env.DB.batch(statements);
    } catch (error) {
      if (String(error).includes("workflow_transition_not_configured"))
        return c.json({ error: "transition_not_configured" }, 409);
      return c.json({ error: "brief_creation_conflict" }, 409);
    }
    return c.json(
      {
        brief: {
          id: briefId,
          versionNumber: (prior?.version ?? 0) + 1,
          content: parsed.data.content,
          firstBrief,
          approvalId: firstBrief ? approvalId : null,
        },
      },
      201,
    );
  },
);

router.post(
  "/api/orgs/:organizationId/requests/:requestId/submit-deliverable",
  async (c) => {
    const actor = c.get("actor");
    if (!actor) return c.json({ error: "unauthorized" }, 401);
    const organizationId = c.req.param("organizationId");
    const requestId = c.req.param("requestId");
    const role = await organizationRole(c.env, actor, organizationId);
    if (!role || !(role === "pm" || role === "admin" || role === "super_admin"))
      return c.json({ error: "forbidden" }, 403);
    if (
      !(await requestAccessible(
        c.env,
        actor.id,
        organizationId,
        requestId,
        role,
      ))
    )
      return c.json({ error: "not_found" }, 404);
    const current = await c.env.DB.prepare(
      `SELECT status, version FROM requests WHERE organization_id = ? AND id = ? AND deleted_at IS NULL`,
    )
      .bind(organizationId, requestId)
      .first<{ status: string; version: number }>();
    if (!current) return c.json({ error: "not_found" }, 404);
    if (current.status !== "internal_review") {
      return c.json(
        { error: "deliverable_requires_internal_review" },
        409,
      );
    }
    const expected = z.object({
      links: z.array(figmaReviewUrl).max(100),
      expectedVersion: z.number().int().positive().optional(),
    }).safeParse(await c.req.json().catch(() => undefined));
    if (!expected.success) return c.json({ error: "confirm_reviewed_figma_links" }, 400);
    if (expected.data.expectedVersion !== undefined && expected.data.expectedVersion !== current.version)
      return c.json({ error: "request_changed_or_stale" }, 409);
    const approvalId = newId();
    try {
      const statements = [
        c.env.DB.prepare(
          `INSERT INTO approvals (id, organization_id, request_id, approval_kind, state, submitted_version, deliverables_json)
        SELECT ?, r.organization_id, r.id, 'deliverable', 'pending', r.version + 1,
          (SELECT json_group_array(json(item)) FROM (
            SELECT json_object('kind','link','url',t.review_url) AS item
            FROM specialist_tasks t WHERE t.organization_id=r.organization_id AND t.request_id=r.id
              AND t.review_url IS NOT NULL ORDER BY t.id
          ))
        FROM requests r WHERE r.organization_id=? AND r.id=? AND r.version=? AND r.status='internal_review'
          AND (SELECT json_group_array(review_url) FROM (
            SELECT review_url FROM specialist_tasks t WHERE t.organization_id=r.organization_id
              AND t.request_id=r.id AND t.review_url IS NOT NULL ORDER BY t.id
          )) = json(?)
          AND NOT EXISTS (SELECT 1 FROM specialist_tasks t WHERE t.organization_id=r.organization_id AND t.request_id=r.id AND t.status NOT IN ('internal_review','done'))`,
        ).bind(approvalId, organizationId, requestId, current.version, JSON.stringify(expected.data.links)),
        c.env.DB.prepare(
          `UPDATE requests SET status = 'client_review', version = version + 1, updated_by = ?,
        last_transition_role = ?, last_transition_reason = 'Deliverable submitted for client review',
        updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
        WHERE organization_id = ? AND id = ? AND status = 'internal_review' AND version = ?
          AND EXISTS (SELECT 1 FROM approvals WHERE id=?)`,
        ).bind(actor.id, role, organizationId, requestId, current.version, approvalId),
        c.env.DB.prepare(
          `INSERT INTO audit_events (id, actor_user_id, organization_id, action, subject_type, subject_id, reason, request_id)
        SELECT ?, ?, ?, 'deliverable_submitted', 'request', ?, 'Submitted for client review', ?
        WHERE EXISTS (SELECT 1 FROM approvals WHERE id=?)`,
        ).bind(newId(), actor.id, organizationId, requestId, requestId, approvalId),
      ];
      statements.push(...queueWorkflowNotification(c.env.DB, {
        type: "deliverable_shared",
        organizationId,
        requestId,
        eventId: approvalId,
        expectedStatus: "client_review",
        expectedVersion: current.version + 1,
      }));
      const result = await c.env.DB.batch(statements);
      if (!result[0]?.meta.changes) return c.json({ error: "delivery_links_or_tasks_changed" }, 409);
    } catch (error) {
      if (String(error).includes("workflow_transition_not_configured"))
        return c.json({ error: "transition_not_configured" }, 409);
      return c.json({ error: "deliverable_submission_conflict" }, 409);
    }
    return c.json(
      { approval: { id: approvalId, state: "pending", kind: "deliverable" } },
      201,
    );
  },
);

router.post(
  "/api/orgs/:organizationId/requests/:requestId/approvals/:approvalId/decision",
  async (c) => {
    const actor = c.get("actor");
    if (!actor) return c.json({ error: "unauthorized" }, 401);
    const organizationId = c.req.param("organizationId");
    const requestId = c.req.param("requestId");
    const approvalId = c.req.param("approvalId");
    const role = await organizationRole(c.env, actor, organizationId);
    if (!role || !(role === "client_owner" || role === "client_member"))
      return c.json({ error: "forbidden" }, 403);
    if (!(await canClientApprove(c.env, actor, organizationId)))
      return c.json({ error: "approval_permission_required" }, 403);
    const parsed = decisionSchema.safeParse(
      await c.req.json().catch(() => undefined),
    );
    if (!parsed.success)
      return c.json(
        { error: "invalid_approval", details: parsed.error.flatten() },
        400,
      );
    const approval = await c.env.DB.prepare(
      `SELECT a.state, a.approval_kind, a.submitted_version, r.status, r.version
    FROM approvals a JOIN requests r ON r.organization_id = a.organization_id AND r.id = a.request_id
    WHERE a.organization_id = ? AND a.request_id = ? AND a.id = ? AND r.deleted_at IS NULL`,
    )
      .bind(organizationId, requestId, approvalId)
      .first<{
        state: string;
        approval_kind: string;
        submitted_version: number;
        status: string;
        version: number;
      }>();
    if (!approval) return c.json({ error: "not_found" }, 404);
    if (parsed.data.loomUrl && approval.approval_kind !== "deliverable")
      return c.json({ error: "loom_requires_deliverable_review" }, 400);
    if (parsed.data.decision === "revision_requested" && !parsed.data.note && !parsed.data.loomUrl)
      return c.json({ error: "revision_reason_required" }, 400);
    if (approval.state !== "pending")
      return c.json({ error: "approval_already_decided" }, 409);
    if (
      parsed.data.expectedRequestVersion !== undefined &&
      parsed.data.expectedRequestVersion !== approval.version
    ) {
      return c.json({ error: "request_changed_or_stale" }, 409);
    }
    if (approval.submitted_version !== approval.version)
      return c.json({ error: "approval_version_stale" }, 409);

    const changesRequestState =
      approval.approval_kind === "deliverable" ||
      (approval.approval_kind === "first_brief" &&
        parsed.data.decision === "revision_requested");
    let nextStatus: string | null = null;
    if (
      approval.approval_kind === "first_brief" &&
      approval.status !== "brief_ready"
    )
      return c.json({ error: "brief_not_reviewable" }, 409);
    if (changesRequestState) {
      if (
        approval.approval_kind === "deliverable" &&
        approval.status !== "client_review"
      )
        return c.json({ error: "deliverable_not_reviewable" }, 409);
      nextStatus =
        parsed.data.decision === "approved" ? "approved" : "revision_requested";
      const allowed = await c.env.DB.prepare(
        `SELECT 1 FROM workflow_transitions WHERE organization_id = ?
      AND from_status = ? AND to_status = ? AND actor_role = ? AND enabled = 1`,
      )
        .bind(organizationId, approval.status, nextStatus, role)
        .first();
      if (!allowed) return c.json({ error: "transition_not_configured" }, 409);
    }

    const statements = [
      c.env.DB.prepare(
        `UPDATE approvals SET state = ?, decided_by = ?, decision_note = ?, feedback_loom_url = ?,
      decided_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
      WHERE organization_id = ? AND request_id = ? AND id = ? AND state = 'pending'
        AND EXISTS (SELECT 1 FROM requests r WHERE r.organization_id=approvals.organization_id
          AND r.id=approvals.request_id AND r.status=? AND r.version=approvals.submitted_version AND r.deleted_at IS NULL)
        AND EXISTS (SELECT 1 FROM memberships m WHERE m.organization_id=approvals.organization_id
          AND m.user_id=? AND (m.client_role='owner' OR m.can_approve=1))`,
      ).bind(
        parsed.data.decision,
        actor.id,
        parsed.data.note || null,
        parsed.data.loomUrl ?? null,
        organizationId,
        requestId,
        approvalId,
        approval.status,
        actor.id,
      ),
    ];
    if (nextStatus) {
      statements.push(
        c.env.DB.prepare(
          `UPDATE requests SET status = ?, version = version + 1, updated_by = ?,
      last_transition_role = ?, last_transition_reason = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
      WHERE organization_id = ? AND id = ? AND status = ? AND version = ? AND changes()=1`,
        ).bind(
          nextStatus,
          actor.id,
          role,
          parsed.data.note || null,
          organizationId,
          requestId,
          approval.status,
          approval.version,
        ),
      );
    }
    statements.push(
      c.env.DB.prepare(
        `INSERT INTO audit_events (id, actor_user_id, organization_id, action, subject_type, subject_id, reason, after_json, client_visible, request_id)
    SELECT ?, ?, ?, 'approval_decided', 'approval', ?, ?, json_object('state', ?), 1, ?
    WHERE changes()=1`,
      ).bind(
        newId(),
        actor.id,
        organizationId,
        approvalId,
        parsed.data.note || "Approval decision recorded",
        parsed.data.decision,
        requestId,
      ),
    );
    statements.push(...queueWorkflowNotification(c.env.DB, {
      type: "client_decision",
      organizationId,
      requestId,
      eventId: approvalId,
      expectedStatus: nextStatus ?? approval.status,
      expectedVersion: approval.version + (nextStatus ? 1 : 0),
      decision: parsed.data.decision,
    }));
    try {
      const [decision] = await c.env.DB.batch(statements);
      if (decision?.meta.changes !== 1)
        return c.json({ error: "approval_conflict" }, 409);
    } catch (error) {
      if (String(error).includes("workflow_transition_not_configured"))
        return c.json({ error: "transition_not_configured" }, 409);
      return c.json({ error: "approval_conflict" }, 409);
    }
    return c.json({
      approval: {
        id: approvalId,
        state: parsed.data.decision,
        decidedBy: actor.id,
      },
      requestStatus: nextStatus ?? approval.status,
    });
  },
);

router.get("/api/tasks", async (c) => {
  const actor = c.get("actor");
  if (!actor) return c.json({ error: "unauthorized" }, 401);
  if (actor.globalRole === "client") return c.json({ error: "forbidden" }, 403);

  const specialist = actor.globalRole === "specialist";
  const scope = specialist
    ? `AND EXISTS (SELECT 1 FROM task_assignments a
        WHERE a.organization_id=t.organization_id AND a.task_id=t.id
          AND a.specialist_user_id=? AND a.ended_at IS NULL)`
    : actor.globalRole === "pm"
      ? `AND EXISTS (SELECT 1 FROM pm_assignments p
          WHERE p.organization_id=t.organization_id AND p.pm_user_id=? AND p.ends_at IS NULL)`
      : "";
  const assignees = specialist ? "" : `, r.priority AS request_priority,
    (SELECT json_group_array(json_object('id', id, 'name', display_name, 'avatarUrl', avatar_url))
      FROM (
        SELECT DISTINCT u.id,u.display_name,CASE WHEN u.avatar_key IS NOT NULL THEN '/api/avatars/'||u.id END AS avatar_url
        FROM task_assignments a JOIN app_users u ON u.id=a.specialist_user_id
        WHERE a.organization_id=t.organization_id AND a.task_id=t.id AND a.ended_at IS NULL
        ORDER BY u.display_name COLLATE NOCASE,u.id
      )) AS assignees_json`;
  const rows = await c.env.DB.prepare(
    `SELECT t.id, t.organization_id, o.name AS organization_name, t.request_id,
      r.title AS request_title, r.summary AS request_summary, r.objective,
      (SELECT b.content FROM brief_versions b JOIN approvals a
        ON a.organization_id = b.organization_id AND a.request_id = b.request_id AND a.brief_version_id = b.id
        WHERE b.organization_id = t.organization_id AND b.request_id = t.request_id
          AND b.is_first_brief = 1 AND a.approval_kind = 'first_brief' AND a.state = 'approved'
        ORDER BY b.version_number DESC LIMIT 1) AS approved_brief,
      (SELECT a.decision_note FROM approvals a WHERE a.organization_id = t.organization_id AND a.request_id = t.request_id
        AND a.approval_kind = 'deliverable' AND a.state = 'revision_requested' AND a.decision_note IS NOT NULL
        ORDER BY a.decided_at DESC LIMIT 1) AS latest_feedback,
      t.title, t.internal_scope, t.status, t.block_reason, t.updated_at, t.version, t.review_url ${assignees}
    FROM specialist_tasks t JOIN requests r ON r.organization_id=t.organization_id AND r.id=t.request_id
    JOIN organizations o ON o.id=t.organization_id
    WHERE r.deleted_at IS NULL ${scope} ORDER BY t.updated_at DESC,t.id`,
  ).bind(...(scope ? [actor.id] : [])).all<{ assignees_json?: string }>();
  return c.json({
    tasks: rows.results.map(({ assignees_json, ...task }) =>
      specialist ? task : { ...task, assignees: JSON.parse(assignees_json ?? "[]") },
    ),
  });
});

router.post(
  "/api/orgs/:organizationId/requests/:requestId/template-tasks",
  async (c) => {
    const actor = c.get("actor");
    if (!actor) return c.json({ error: "unauthorized" }, 401);
    const org = c.req.param("organizationId"),
      request = c.req.param("requestId"),
      role = await organizationRole(c.env, actor, org);
    if (!role || !(role === "pm" || role === "admin" || role === "super_admin"))
      return c.json({ error: "forbidden" }, 403);
    const parsed = z
      .object({
        templateId: z.string(),
        specialistId: z.string(),
        titles: z.array(z.string().min(3).max(180)).min(1).max(30),
      })
      .safeParse(await c.req.json());
    if (!parsed.success) return c.json({ error: "invalid_task_drafts" }, 400);
    const d = parsed.data;
    const template = await c.env.DB.prepare(
      "SELECT tasks_json FROM service_templates WHERE id=?",
    )
      .bind(d.templateId)
      .first<{ tasks_json: string }>();
    if (
      !template ||
      d.titles.some((t) => !JSON.parse(template.tasks_json).includes(t))
    )
      return c.json({ error: "invalid_template_tasks" }, 400);
    if (!(await requestAccessible(c.env, actor.id, org, request, role)))
      return c.json({ error: "not_found" }, 404);
    const parent = await c.env.DB.prepare(`SELECT status FROM requests WHERE organization_id=? AND id=? AND deleted_at IS NULL`)
      .bind(org, request).first<{ status: string }>();
    if (!parent || !["queued", "in_progress", "internal_review"].includes(parent.status))
      return c.json({ error: "task_creation_stage_closed" }, 409);
    if (!(await isEligibleSpecialist(c.env.DB, actor.id, role, d.specialistId)))
      return c.json({ error: "specialist_not_eligible" }, 403);
    const ops = [
      c.env.DB.prepare(
        "INSERT INTO template_applications(request_id,template_id,applied_by) VALUES(?,?,?)",
      ).bind(request, d.templateId, actor.id),
    ];
    for (const title of d.titles) {
      const id = newId();
      const taskAssignmentId = newId();
      ops.push(
        c.env.DB.prepare(
          "INSERT INTO specialist_tasks(id,organization_id,request_id,title,internal_scope,status,created_by) VALUES(?,?,?,?,'Created from service template','assigned',?)",
        ).bind(id, org, request, title, actor.id),
        c.env.DB.prepare(
          "INSERT INTO task_assignments(id,organization_id,task_id,specialist_user_id,assigned_by,reason) VALUES(?,?,?,?,?,'PM confirmed template suggestion')",
        ).bind(taskAssignmentId, org, id, d.specialistId, actor.id),
        ...queueWorkflowNotification(c.env.DB, {
          type: "task_assigned",
          organizationId: org,
          requestId: request,
          taskId: id,
          taskAssignmentId,
          eventId: taskAssignmentId,
        }),
      );
    }
    try {
      await c.env.DB.batch(ops);
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      if (message.includes("task_assignment_not_eligible")) return c.json({ error: "specialist_not_eligible" }, 409);
      if (message.includes("UNIQUE") || message.includes("template_applications")) return c.json({ error: "template_already_applied" }, 409);
      return c.json({ error: "template_task_creation_conflict" }, 409);
    }
    return c.json({ ok: true }, 201);
  },
);

router.post(
  "/api/orgs/:organizationId/requests/:requestId/tasks",
  async (c) => {
    const actor = c.get("actor");
    if (!actor) return c.json({ error: "unauthorized" }, 401);
    const organizationId = c.req.param("organizationId");
    const requestId = c.req.param("requestId");
    const role = await organizationRole(c.env, actor, organizationId);
    if (!role || !(role === "pm" || role === "admin" || role === "super_admin"))
      return c.json({ error: "forbidden" }, 403);
    if (
      !(await requestAccessible(
        c.env,
        actor.id,
        organizationId,
        requestId,
        role,
      ))
    )
      return c.json({ error: "not_found" }, 404);
    const parsed = taskCreateSchema.safeParse(
      await c.req.json().catch(() => undefined),
    );
    if (!parsed.success)
      return c.json(
        { error: "invalid_task", details: parsed.error.flatten() },
        400,
      );
    const parent = await c.env.DB.prepare(`SELECT status FROM requests WHERE organization_id=? AND id=? AND deleted_at IS NULL`)
      .bind(organizationId, requestId).first<{ status: string }>();
    if (!parent || !["queued", "in_progress", "internal_review"].includes(parent.status))
      return c.json({ error: "task_creation_stage_closed" }, 409);
    if (!(await allEligibleSpecialists(c.env.DB, actor.id, role, parsed.data.specialistIds)))
      return c.json({ error: "specialist_not_eligible" }, 403);
    const taskId = newId();
    const assignmentIds = parsed.data.specialistIds.map(() => newId());
    const statements = [
      c.env.DB.prepare(
        `INSERT INTO specialist_tasks (id, organization_id, request_id, title, internal_scope, status, created_by)
      VALUES (?, ?, ?, ?, ?, 'assigned', ?)`,
      ).bind(
        taskId,
        organizationId,
        requestId,
        parsed.data.title,
        parsed.data.internalScope,
        actor.id,
      ),
      ...parsed.data.specialistIds.map((specialistId, index) =>
        c.env.DB.prepare(
          `INSERT INTO task_assignments
      (id, organization_id, task_id, specialist_user_id, assigned_by, reason) VALUES (?, ?, ?, ?, ?, 'Assigned by project manager')`,
        ).bind(assignmentIds[index]!, organizationId, taskId, specialistId, actor.id),
      ),
      c.env.DB.prepare(
        `INSERT INTO audit_events (id, actor_user_id, organization_id, action, subject_type, subject_id, reason, after_json, request_id)
      VALUES (?, ?, ?, 'specialist_task_created', 'task', ?, 'Specialist assignment created', json_object('assignee_ids', ?), ?)`,
      ).bind(
        newId(),
        actor.id,
        organizationId,
        taskId,
        JSON.stringify(parsed.data.specialistIds),
        requestId,
      ),
      ...assignmentIds.flatMap((taskAssignmentId) => queueWorkflowNotification(c.env.DB, {
        type: "task_assigned",
        organizationId,
        requestId,
        taskId,
        taskAssignmentId,
        eventId: taskAssignmentId,
      })),
    ];
    try { await c.env.DB.batch(statements); }
    catch (error) {
      const message = error instanceof Error ? error.message : "";
      if (message.includes("task_assignment_not_eligible")) return c.json({ error: "specialist_not_eligible" }, 409);
      if (message.includes("request")) return c.json({ error: "task_creation_stage_closed" }, 409);
      throw error;
    }
    return c.json(
      {
        task: {
          id: taskId,
          organizationId,
          requestId,
          title: parsed.data.title,
          status: "assigned",
          specialistIds: parsed.data.specialistIds,
        },
      },
      201,
    );
  },
);

router.post(
  "/api/orgs/:organizationId/tasks/:taskId/assignments",
  async (c) => {
    const actor = c.get("actor");
    if (!actor) return c.json({ error: "unauthorized" }, 401);
    const organizationId = c.req.param("organizationId");
    const taskId = c.req.param("taskId");
    const role = await organizationRole(c.env, actor, organizationId);
    if (!role || !(role === "pm" || role === "admin" || role === "super_admin"))
      return c.json({ error: "forbidden" }, 403);
    const parsed = assignmentSchema.safeParse(
      await c.req.json().catch(() => undefined),
    );
    if (!parsed.success)
      return c.json(
        { error: "invalid_assignment", details: parsed.error.flatten() },
        400,
      );
    if (!(await isEligibleSpecialist(c.env.DB, actor.id, role, parsed.data.specialistUserId)))
      return c.json({ error: "specialist_not_eligible" }, 403);
    const task = await c.env.DB.prepare(
      `SELECT t.id, t.request_id, r.status FROM specialist_tasks t
       JOIN requests r ON r.organization_id=t.organization_id AND r.id=t.request_id AND r.deleted_at IS NULL
       WHERE t.organization_id = ? AND t.id = ?`,
    )
      .bind(organizationId, taskId)
      .first<{ id: string; request_id: string; status: string }>();
    if (!task) return c.json({ error: "not_found" }, 404);
    if (!["queued", "in_progress", "internal_review"].includes(task.status))
      return c.json({ error: "task_creation_stage_closed" }, 409);
    const assignmentId = newId();
    try {
      await c.env.DB.batch([
        c.env.DB.prepare(
          `UPDATE task_assignments SET ended_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
        WHERE organization_id = ? AND task_id = ? AND specialist_user_id = ? AND ended_at IS NULL`,
        ).bind(organizationId, taskId, parsed.data.specialistUserId),
        c.env.DB.prepare(
          `INSERT INTO task_assignments (id, organization_id, task_id, specialist_user_id, assigned_by, reason)
        VALUES (?, ?, ?, ?, ?, ?)`,
        ).bind(
          assignmentId,
          organizationId,
          taskId,
          parsed.data.specialistUserId,
          actor.id,
          parsed.data.reason,
        ),
        c.env.DB.prepare(
          `INSERT INTO audit_events (id, actor_user_id, organization_id, action, subject_type, subject_id, reason, after_json, request_id)
        VALUES (?, ?, ?, 'specialist_assigned', 'task', ?, ?, json_object('specialist_user_id', ?), ?)`,
        ).bind(
          newId(),
          actor.id,
          organizationId,
          taskId,
          parsed.data.reason,
          parsed.data.specialistUserId,
          task.request_id,
        ),
        ...queueWorkflowNotification(c.env.DB, {
          type: "task_assigned",
          organizationId,
          requestId: task.request_id,
          taskId,
          taskAssignmentId: assignmentId,
          eventId: assignmentId,
        }),
      ]);
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      if (message.includes("task_assignment_not_eligible")) return c.json({ error: "specialist_not_eligible" }, 409);
      return c.json({ error: "assignment_conflict" }, 409);
    }
    return c.json(
      {
        assignment: {
          id: assignmentId,
          taskId,
          specialistUserId: parsed.data.specialistUserId,
        },
      },
      201,
    );
  },
);

router.patch("/api/orgs/:organizationId/tasks/:taskId", async (c) => {
  const actor = c.get("actor");
  if (!actor) return c.json({ error: "unauthorized" }, 401);
  const organizationId = c.req.param("organizationId");
  const taskId = c.req.param("taskId");
  const role = await organizationRole(c.env, actor, organizationId);
  if (!role) return c.json({ error: "not_found" }, 404);
  const parsed = taskUpdateSchema.safeParse(
    await c.req.json().catch(() => undefined),
  );
  if (!parsed.success)
    return c.json(
      { error: "invalid_task_status", details: parsed.error.flatten() },
      400,
    );
  const task = await c.env.DB.prepare(
    `SELECT t.request_id, t.status, t.version FROM specialist_tasks t
      JOIN requests r ON r.organization_id=t.organization_id AND r.id=t.request_id AND r.deleted_at IS NULL
      WHERE t.organization_id = ? AND t.id = ?`,
  )
    .bind(organizationId, taskId)
    .first<{ request_id: string; status: string; version: number }>();
  if (!task) return c.json({ error: "not_found" }, 404);
  const assigned =
    role === "specialist" &&
    Boolean(
      await c.env.DB.prepare(
        `SELECT 1 FROM task_assignments WHERE organization_id = ?
    AND task_id = ? AND specialist_user_id = ? AND ended_at IS NULL`,
      )
        .bind(organizationId, taskId, actor.id)
        .first(),
    );
  if (role === "specialist" && !assigned)
    return c.json({ error: "not_found" }, 404);
  if (!(
    role === "specialist" ||
    role === "pm" ||
    role === "admin" ||
    role === "super_admin"
  ))
    return c.json({ error: "forbidden" }, 403);
  if (parsed.data.status === "blocked" && !parsed.data.blockReason)
    return c.json({ error: "block_reason_required" }, 400);
  if (parsed.data.reviewUrl && parsed.data.status !== "internal_review")
    return c.json({ error: "unexpected_review_link" }, 400);
  if (
    ["in_progress", "internal_review"].includes(parsed.data.status) &&
    !(await c.env.DB.prepare(
      `SELECT 1 FROM requests r JOIN lane_allocations l ON l.request_id=r.id AND l.organization_id=r.organization_id AND l.released_at IS NULL WHERE r.id=? AND r.organization_id=? AND r.status IN ('in_progress','internal_review')`,
    )
      .bind(task.request_id, organizationId)
      .first())
  )
    return c.json({ error: "task_requires_active_request_lane" }, 409);

  if (
    parsed.data.expectedVersion !== undefined &&
    task.version !== parsed.data.expectedVersion
  )
    return c.json({ error: "task_changed_or_stale" }, 409);
  if (
    (role === "admin" || role === "super_admin") &&
    !parsed.data.reason?.trim()
  )
    return c.json({ error: "override_reason_required" }, 400);
  const allowed: Record<string, string[]> = {
    assigned: ["in_progress", "internal_review", "blocked"],
    in_progress: ["internal_review", "blocked"],
    blocked: ["in_progress"],
    internal_review: ["in_progress", "done"],
    done: [],
  };
  if (
    !(role === "admin" || role === "super_admin") &&
    (!allowed[task.status]?.includes(parsed.data.status) ||
      (role === "specialist" && ["done"].includes(parsed.data.status)))
  )
    return c.json({ error: "task_transition_not_allowed" }, 409);
  const mutationId = newId();
  const statements = [
    c.env.DB.prepare(
      `UPDATE specialist_tasks SET status = ?, block_reason = ?, review_url=CASE WHEN ?='in_progress' THEN NULL ELSE COALESCE(?,review_url) END, version=version+1, mutation_id=?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
      WHERE organization_id = ? AND id = ? AND version = ?
      AND EXISTS (SELECT 1 FROM requests r WHERE r.organization_id=specialist_tasks.organization_id
        AND r.id=specialist_tasks.request_id AND r.deleted_at IS NULL)
      ${role === "specialist" ? `AND EXISTS (SELECT 1 FROM task_assignments a
        WHERE a.organization_id=specialist_tasks.organization_id AND a.task_id=specialist_tasks.id
          AND a.specialist_user_id=? AND a.ended_at IS NULL)` : ""}`,
    ).bind(
      parsed.data.status,
      parsed.data.status === "blocked" ? parsed.data.blockReason : null,
      parsed.data.status,
      parsed.data.reviewUrl ?? null,
      mutationId,
      organizationId,
      taskId,
      task.version,
      ...(role === "specialist" ? [actor.id] : []),
    ),
    c.env.DB.prepare(
      `INSERT INTO audit_events (id, actor_user_id, organization_id, action, subject_type, subject_id, reason, before_json, after_json, request_id)
      SELECT ?, ?, ?, 'specialist_task_status_changed', 'task', ?, ?, json_object('status', ?), json_object('status', ?), ? WHERE EXISTS(SELECT 1 FROM specialist_tasks WHERE id=? AND mutation_id=?)`,
    ).bind(
      newId(),
      actor.id,
      organizationId,
      taskId,
      parsed.data.reason ||
        parsed.data.blockReason ||
        `Task moved to ${parsed.data.status}`,
      task.status,
      parsed.data.status,
      task.request_id,
      taskId,
      mutationId,
    ),
  ];
  if (
    parsed.data.status === "internal_review" &&
    task.status !== "internal_review"
  ) {
    statements.push(
      c.env.DB.prepare(
        `UPDATE requests SET status = 'internal_review', version = version + 1, updated_by = ?,
      last_transition_role = ?, last_transition_reason = 'Specialist submitted work for PM review',
      updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
      WHERE organization_id = ? AND id = ? AND status = 'in_progress'
        AND EXISTS(SELECT 1 FROM specialist_tasks WHERE id=? AND mutation_id=?)
        AND NOT EXISTS(SELECT 1 FROM specialist_tasks t WHERE t.request_id=requests.id AND t.organization_id=requests.organization_id AND t.status NOT IN ('internal_review','done'))`,
      ).bind(actor.id, role, organizationId, task.request_id, taskId, mutationId),
    );
  }
  if (parsed.data.status === "blocked" && task.status !== "blocked") {
    statements.push(...queueWorkflowNotification(c.env.DB, {
      type: "task_blocked",
      organizationId,
      requestId: task.request_id,
      taskId,
      eventId: mutationId,
    }));
  }
  try {
    const results = await c.env.DB.batch(statements);
    if (results[0]?.meta.changes === 0)
      return c.json({ error: "task_changed_or_stale" }, 409);
  } catch (error) {
    if (String(error).includes("workflow_transition_not_configured"))
      return c.json({ error: "transition_not_configured" }, 409);
    return c.json({ error: "task_update_conflict" }, 409);
  }
  return c.json({
    task: {
      id: taskId,
      status: parsed.data.status,
      blockReason:
        parsed.data.status === "blocked" ? parsed.data.blockReason : null,
    },
  });
});
export function routeProduction(app: Hono<AppEnv>): void {
  app.route("/", router);
}

type AssignmentRole = "pm" | "admin" | "super_admin";

async function isEligibleSpecialist(db: D1Database, actorId: string, role: AssignmentRole, specialistId: string): Promise<boolean> {
  const eligibility = role === "pm"
    ? `id IN (SELECT specialist_user_id FROM pm_eligible_specialists WHERE pm_user_id=?)`
    : "1=1";
  return Boolean(await db.prepare(`SELECT 1 FROM app_users WHERE id=? AND global_role='specialist'
      AND disabled_at IS NULL AND ${eligibility}`)
    .bind(...(role === "pm" ? [specialistId, actorId] : [specialistId])).first());
}

async function allEligibleSpecialists(db: D1Database, actorId: string, role: AssignmentRole, specialistIds: string[]): Promise<boolean> {
  const eligibility = role === "pm"
    ? `id IN (SELECT specialist_user_id FROM pm_eligible_specialists WHERE pm_user_id=?)`
    : "1=1";
  const result = await db.prepare(`SELECT COUNT(*) AS count FROM app_users WHERE global_role='specialist'
      AND disabled_at IS NULL AND id IN (${specialistIds.map(() => "?").join(",")}) AND ${eligibility}`)
    .bind(...(role === "pm" ? [...specialistIds, actorId] : specialistIds)).first<{ count: number }>();
  return result?.count === specialistIds.length;
}
