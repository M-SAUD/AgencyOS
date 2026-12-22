import { Hono, type Context } from "hono";
import { z } from "zod";
import { newId } from "./security";
import { isAdminRole, isStaffRole, type Actor, type AppEnv } from "./types";

const time = new Hono<AppEnv>();
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
  const date = new Date(value + "T00:00:00Z");
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value;
});
const monday = day.refine((value) => new Date(value + "T00:00:00Z").getUTCDay() === 1);
const id = z.string().min(1).max(100);
const note = z.string().trim().max(2000).default("");
const minutes = z.number().int().min(1).max(1440);
const taskInput = z.object({ organizationId: id, taskId: id, note });
const manualInput = taskInput.extend({ workDate: day, minutes });
const editInput = z.object({ workDate: day, minutes, note });
const reviewInput = z.object({
  decision: z.enum(["approved", "returned"]),
  expectedVersion: z.number().int().positive(),
  note,
}).refine((value) => value.decision === "approved" || value.note.length > 0);
const timestamp = "strftime('%Y-%m-%dT%H:%M:%fZ','now')";

function currentWeek() {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() - (date.getUTCDay() + 6) % 7);
  return date.toISOString().slice(0, 10);
}

function pmScope(org: string) {
  return `EXISTS (SELECT 1 FROM pm_assignments pa WHERE pa.organization_id=${org}
    AND pa.pm_user_id=? AND pa.ends_at IS NULL)`;
}

function taskScope(actor: Actor) {
  if (isAdminRole(actor.globalRole)) return { sql: "1=1", params: [] };
  if (actor.globalRole === "pm") return { sql: pmScope("t.organization_id"), params: [actor.id] };
  return {
    sql: `EXISTS (SELECT 1 FROM task_assignments a WHERE a.organization_id=t.organization_id
      AND a.task_id=t.id AND a.specialist_user_id=? AND a.ended_at IS NULL)`,
    params: [actor.id],
  };
}

function reviewScope(actor: Actor) {
  if (isAdminRole(actor.globalRole)) return { sql: "1=1", params: [] };
  if (actor.globalRole === "pm") return { sql: pmScope("s.organization_id"), params: [actor.id] };
  return { sql: "0=1", params: [] };
}

function entryError(c: Context<AppEnv>, error: unknown) {
  const message = String(error);
  if (message.includes("timesheet_locked")) return c.json({ error: "timesheet_locked" }, 409);
  if (message.includes("UNIQUE constraint failed: staff_time_entries.user_id"))
    return c.json({ error: "timer_already_running" }, 409);
  throw error;
}

time.get("/api/time", async (c) => {
  const actor = c.get("actor")!;
  const parsed = z.object({ week: monday.default(currentWeek), organizationId: id.optional() })
    .safeParse(c.req.query());
  if (!parsed.success) return c.json({ error: "invalid_timesheet_week" }, 400);
  const { week, organizationId } = parsed.data;
  const db = c.env.DB;
  const own = organizationId ? " AND e.organization_id=?" : "";
  const sheetOrg = organizationId ? " AND s.organization_id=?" : "";
  const taskOrg = organizationId ? " AND t.organization_id=?" : "";
  const orgParams = organizationId ? [organizationId] : [];
  const reviewer = reviewScope(actor);
  const task = taskScope(actor);
  const [entries, running, sheets, tasks] = await db.batch([
    db.prepare(`SELECT e.*, o.name AS organization_name FROM staff_time_entries e
      JOIN specialist_tasks t ON t.id=e.task_id AND t.organization_id=e.organization_id
      JOIN requests r ON r.id=t.request_id AND r.organization_id=t.organization_id
      JOIN organizations o ON o.id=e.organization_id
      WHERE e.user_id=? AND e.week=?${own} AND r.deleted_at IS NULL AND o.status<>'closed' AND ${task.sql}
      ORDER BY e.work_date DESC,e.id`).bind(actor.id, week, ...orgParams, ...task.params),
    db.prepare(`SELECT e.id,e.user_id,e.started_at,e.minutes,
      CASE WHEN r.deleted_at IS NULL AND o.status<>'closed' AND ${task.sql} THEN e.task_title ELSE 'Unavailable task' END AS task_title
      FROM staff_time_entries e JOIN specialist_tasks t ON t.id=e.task_id AND t.organization_id=e.organization_id
      JOIN requests r ON r.id=t.request_id AND r.organization_id=t.organization_id
      JOIN organizations o ON o.id=e.organization_id
      WHERE e.user_id=? AND e.started_at IS NOT NULL`).bind(...task.params, actor.id),
    db.prepare(`SELECT s.*,u.display_name,o.name AS organization_name,
      COALESCE(SUM(e.minutes),0) AS minutes,
      json_group_array(json_object('id',e.id,'task_title',e.task_title,'work_date',e.work_date,
        'minutes',e.minutes,'note',e.note) ORDER BY e.work_date,e.id) FILTER (WHERE e.id IS NOT NULL) AS detail
      FROM staff_timesheets s JOIN app_users u ON u.id=s.user_id
      JOIN organizations o ON o.id=s.organization_id
      LEFT JOIN staff_time_entries e ON e.organization_id=s.organization_id AND e.user_id=s.user_id AND e.week=s.week
        AND (s.user_id<>? OR EXISTS (SELECT 1 FROM specialist_tasks t JOIN requests r ON r.id=t.request_id AND r.organization_id=t.organization_id
          JOIN organizations task_org ON task_org.id=t.organization_id
          WHERE t.id=e.task_id AND t.organization_id=e.organization_id AND r.deleted_at IS NULL AND task_org.status<>'closed' AND ${task.sql}))
      WHERE s.week=?${sheetOrg} AND ((s.user_id=? AND e.id IS NOT NULL) OR (s.user_id<>? AND s.status IN ('submitted','approved') AND ${reviewer.sql}))
      GROUP BY s.id ORDER BY o.name,u.display_name`).bind(actor.id, ...task.params, week, ...orgParams, actor.id, actor.id, ...reviewer.params),
    db.prepare(`SELECT t.id,t.organization_id,t.title AS task_title,o.name AS organization_name
      FROM specialist_tasks t JOIN requests r ON r.id=t.request_id AND r.organization_id=t.organization_id
      JOIN organizations o ON o.id=t.organization_id
      WHERE r.deleted_at IS NULL AND o.status<>'closed'${taskOrg} AND ${task.sql}
      ORDER BY o.name,t.title`).bind(...orgParams, ...task.params),
  ]);
  return c.json({
    week,
    entries: entries.results,
    running: running.results[0] ?? null,
    sheets: (sheets.results as (Record<string, unknown> & { detail: string })[])
      .map(({ detail, ...sheet }) => ({ ...sheet, entries: JSON.parse(detail) })),
    canReview: actor.globalRole === "pm" || isAdminRole(actor.globalRole),
    tasks: tasks.results,
  });
});

async function insertEntry(c: Context<AppEnv>, running: boolean) {
  const actor = c.get("actor")!;
  const body = await c.req.json().catch(() => undefined);
  const parsed = (running ? taskInput.extend({ workDate: day.optional(), minutes: minutes.optional() }) : manualInput).safeParse(body);
  if (!parsed.success) return c.json({ error: "invalid_time_entry" }, 400);
  const data = parsed.data;
  const today = new Date().toISOString().slice(0, 10);
  const date = running ? today : data.workDate!;
  if (date > today) return c.json({ error: "time_entry_in_future" }, 400);
  const duration = running ? null : data.minutes!;
  const scope = taskScope(actor);
  try {
    const entry = await c.env.DB.prepare(`INSERT INTO staff_time_entries
      (id,organization_id,task_id,task_title,user_id,work_date,minutes,started_at,note)
      SELECT ?,t.organization_id,t.id,t.title,?,?,?,${running ? timestamp : "NULL"},?
      FROM specialist_tasks t JOIN requests r ON r.id=t.request_id AND r.organization_id=t.organization_id
      JOIN organizations o ON o.id=t.organization_id
      WHERE t.organization_id=? AND t.id=? AND r.deleted_at IS NULL AND o.status<>'closed' AND ${scope.sql}
      RETURNING *`).bind(newId(), actor.id, date, duration, data.note, data.organizationId, data.taskId, ...scope.params).first();
    return entry ? c.json({ entry }, 201) : c.json({ error: "not_found" }, 404);
  } catch (error) {
    return entryError(c, error);
  }
}

time.post("/api/time/entries", (c) => insertEntry(c, false));
time.post("/api/time/start", (c) => insertEntry(c, true));

time.post("/api/time/stop", async (c) => {
  const actor = c.get("actor")!;
  const input = z.object({ entryId: id }).safeParse(await c.req.json().catch(() => undefined));
  if (!input.success) return c.json({ error: "invalid_time_entry" }, 400);
  const db = c.env.DB;
  const scope = taskScope(actor);
  const entry = await db.prepare(`UPDATE staff_time_entries
    SET minutes=max(1,CAST((unixepoch('now')-unixepoch(started_at)+30)/60 AS INTEGER)), started_at=NULL
    WHERE id=? AND user_id=? AND started_at IS NOT NULL AND EXISTS (
      SELECT 1 FROM specialist_tasks t JOIN requests r ON r.id=t.request_id AND r.organization_id=t.organization_id
      JOIN organizations o ON o.id=t.organization_id WHERE t.id=staff_time_entries.task_id
        AND t.organization_id=staff_time_entries.organization_id AND r.deleted_at IS NULL AND o.status<>'closed' AND ${scope.sql})
    RETURNING *`).bind(input.data.entryId, actor.id, ...scope.params).first()
    ?? await db.prepare(`UPDATE staff_time_entries
      SET minutes=max(1,CAST((unixepoch('now')-unixepoch(started_at)+30)/60 AS INTEGER)), started_at=NULL
      WHERE id=? AND user_id=? AND started_at IS NOT NULL RETURNING id,minutes,started_at`)
      .bind(input.data.entryId, actor.id).first()
    ?? await db.prepare("SELECT id,minutes,started_at FROM staff_time_entries WHERE id=? AND user_id=?")
      .bind(input.data.entryId, actor.id).first();
  return entry ? c.json({ entry }) : c.json({ error: "not_found" }, 404);
});

time.patch("/api/time/entries/:id", async (c) => {
  const actor = c.get("actor")!;
  const input = editInput.safeParse(await c.req.json().catch(() => undefined));
  if (!input.success) return c.json({ error: "invalid_time_entry" }, 400);
  const { workDate, minutes: duration, note: description } = input.data;
  if (workDate > new Date().toISOString().slice(0, 10)) return c.json({ error: "time_entry_in_future" }, 400);
  const scope = taskScope(actor);
  try {
    const entry = await c.env.DB.prepare(`UPDATE staff_time_entries SET work_date=?, minutes=?, note=?
      WHERE id=? AND user_id=? AND started_at IS NULL AND EXISTS (
        SELECT 1 FROM specialist_tasks t JOIN requests r ON r.id=t.request_id AND r.organization_id=t.organization_id
        JOIN organizations o ON o.id=t.organization_id WHERE t.id=staff_time_entries.task_id AND t.organization_id=staff_time_entries.organization_id
          AND r.deleted_at IS NULL AND o.status<>'closed' AND ${scope.sql}) RETURNING *`)
      .bind(workDate, duration, description, c.req.param("id"), actor.id, ...scope.params).first();
    return entry ? c.json({ entry }) : c.json({ error: "not_found" }, 404);
  } catch (error) {
    return entryError(c, error);
  }
});

time.delete("/api/time/entries/:id", async (c) => {
  const actor = c.get("actor")!;
  const scope = taskScope(actor);
  try {
    const entry = await c.env.DB.prepare(`DELETE FROM staff_time_entries
      WHERE id=? AND user_id=? AND started_at IS NULL AND EXISTS (
        SELECT 1 FROM specialist_tasks t JOIN requests r ON r.id=t.request_id AND r.organization_id=t.organization_id
        JOIN organizations o ON o.id=t.organization_id WHERE t.id=staff_time_entries.task_id AND t.organization_id=staff_time_entries.organization_id
          AND r.deleted_at IS NULL AND o.status<>'closed' AND ${scope.sql}) RETURNING id`).bind(c.req.param("id"), actor.id, ...scope.params).first();
    return entry ? c.json({ ok: true }) : c.json({ error: "not_found" }, 404);
  } catch (error) {
    return entryError(c, error);
  }
});

time.post("/api/time/sheets", async (c) => {
  const actor = c.get("actor")!;
  const input = z.object({ organizationId: id, week: monday }).safeParse(await c.req.json().catch(() => undefined));
  if (!input.success) return c.json({ error: "invalid_timesheet_week" }, 400);
  const { organizationId, week } = input.data;
  const scope = taskScope(actor);
  const sheet = await c.env.DB.prepare(`INSERT INTO staff_timesheets
    (id,organization_id,user_id,week,status,submitted_at)
    SELECT ?,?,?,?,'submitted',${timestamp}
    WHERE EXISTS (SELECT 1 FROM staff_time_entries WHERE organization_id=? AND user_id=? AND week=? AND minutes IS NOT NULL)
      AND NOT EXISTS (SELECT 1 FROM staff_time_entries e WHERE e.organization_id=? AND e.user_id=? AND e.week=? AND NOT EXISTS (
        SELECT 1 FROM specialist_tasks t JOIN requests r ON r.id=t.request_id AND r.organization_id=t.organization_id
        JOIN organizations o ON o.id=t.organization_id WHERE t.id=e.task_id AND t.organization_id=e.organization_id
          AND r.deleted_at IS NULL AND o.status<>'closed' AND ${scope.sql}))
      AND NOT EXISTS (SELECT 1 FROM staff_time_entries WHERE organization_id=? AND user_id=? AND week=? AND started_at IS NOT NULL)
    ON CONFLICT (organization_id,user_id,week) DO UPDATE SET
      status='submitted', version=version+1, submitted_at=excluded.submitted_at,
      reviewed_at=NULL, reviewed_by=NULL, review_note=NULL
    WHERE staff_timesheets.status='returned' RETURNING *`)
    .bind(newId(), organizationId, actor.id, week, organizationId, actor.id, week,
      organizationId, actor.id, week, ...scope.params, organizationId, actor.id, week).first();
  return sheet ? c.json({ sheet }, 201) : c.json({ error: "timesheet_cannot_submit" }, 409);
});

time.patch("/api/time/sheets/:id", async (c) => {
  const actor = c.get("actor")!;
  if (actor.globalRole !== "pm" && !isAdminRole(actor.globalRole)) return c.json({ error: "forbidden" }, 403);
  const input = reviewInput.safeParse(await c.req.json().catch(() => undefined));
  if (!input.success) return c.json({ error: "invalid_timesheet_review" }, 400);
  const scope = reviewScope(actor);
  const sheetId = c.req.param("id");
  const { decision, expectedVersion, note: comment } = input.data;
  const db = c.env.DB;
  const result = await db.batch([
    db.prepare(`UPDATE staff_timesheets AS s SET status=?,version=version+1,reviewed_at=${timestamp},reviewed_by=?,review_note=?
      WHERE s.id=? AND s.status='submitted' AND s.version=? AND s.user_id<>? AND ${scope.sql}
      RETURNING *`).bind(decision, actor.id, comment || null, sheetId, expectedVersion, actor.id, ...scope.params),
    db.prepare(`INSERT INTO audit_events (id,actor_user_id,organization_id,action,subject_type,subject_id,reason)
      SELECT ?,?,organization_id,?,'timesheet',id,? FROM staff_timesheets WHERE id=? AND changes()=1`)
      .bind(newId(), actor.id, "timesheet_" + decision, comment || null, sheetId),
  ]);
  const sheet = result[0].results[0];
  if (sheet) return c.json({ sheet });
  const accessible = await db.prepare(`SELECT 1 FROM staff_timesheets s WHERE s.id=? AND ${scope.sql}`)
    .bind(sheetId, ...scope.params).first();
  return accessible ? c.json({ error: "timesheet_cannot_review" }, 409) : c.json({ error: "not_found" }, 404);
});

export function routeTimeTracking(app: Hono<AppEnv>) {
  app.use("/api/time", staffOnly);
  app.use("/api/time/*", staffOnly);
  app.route("/", time);
}

async function staffOnly(c: Context<AppEnv>, next: () => Promise<void>) {
  const actor = c.get("actor");
  if (!actor) return c.json({ error: "unauthorized" }, 401);
  if (!isStaffRole(actor.globalRole)) return c.json({ error: "forbidden" }, 403);
  await next();
}
