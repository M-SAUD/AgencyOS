import { Hono } from "hono";
import { z } from "zod";
import { organizationRole } from "./authorization";
import { newId } from "./security";
import type { Actor, AppEnv } from "./types";

const router = new Hono<AppEnv>();
const createSchema = z.object({
  title: z.string().trim().min(2).max(120),
  description: z.string().trim().max(500).default(""),
  completionOwner: z.enum(["client", "studio"]),
});
const editSchema = createSchema.partial().refine((item) => Object.keys(item).length > 0);

export type ClientChecklistItem = {
  id: string;
  title: string;
  description: string;
  completion_owner: "client" | "studio";
  completed_by_me: number;
  studio_completed_at: string | null;
  client_completed_count: number;
  total_client_members: number;
  created_at: string;
};

router.get("/api/orgs/:organizationId/checklist", async (c) => {
  const actor = c.get("actor");
  const organizationId = c.req.param("organizationId");
  if (!actor) return c.json({ error: "unauthorized" }, 401);
  const role = await organizationRole(c.env, actor, organizationId);
  if (!role || role === "specialist") return c.json({ error: "not_found" }, 404);
  const checklist = await readChecklist(c.env, organizationId, actor);
  return c.json({ checklist });
});

router.post("/api/orgs/:organizationId/checklist", async (c) => {
  const actor = c.get("actor");
  const organizationId = c.req.param("organizationId");
  if (!actor) return c.json({ error: "unauthorized" }, 401);
  if (!isAdmin(actor)) return c.json({ error: "forbidden" }, 403);
  const parsed = createSchema.safeParse(await c.req.json().catch(() => undefined));
  if (!parsed.success) return c.json({ error: "invalid_checklist_item", details: parsed.error.flatten() }, 400);
  const organization = await c.env.DB.prepare("SELECT id FROM organizations WHERE id=? AND status<>'closed'")
    .bind(organizationId).first();
  if (!organization) return c.json({ error: "not_found" }, 404);
  const position = await c.env.DB.prepare("SELECT COALESCE(MAX(position),-1)+1 AS next FROM client_checklist_items WHERE organization_id=? AND archived_at IS NULL")
    .bind(organizationId).first<{ next: number }>();
  try {
    await c.env.DB.prepare(`INSERT INTO client_checklist_items
      (id,organization_id,title,description,completion_owner,position,created_by)
      VALUES(?,?,?,?,?,?,?)`)
      .bind(newId(), organizationId, parsed.data.title, parsed.data.description,
        parsed.data.completionOwner, position?.next ?? 0, actor.id).run();
  } catch {
    return c.json({ error: "checklist_item_already_exists" }, 409);
  }
  return c.json({ checklist: await readChecklist(c.env, organizationId, actor) }, 201);
});

router.patch("/api/orgs/:organizationId/checklist/:itemId", async (c) => {
  const actor = c.get("actor");
  const organizationId = c.req.param("organizationId");
  if (!actor) return c.json({ error: "unauthorized" }, 401);
  if (!isAdmin(actor)) return c.json({ error: "forbidden" }, 403);
  const parsed = editSchema.safeParse(await c.req.json().catch(() => undefined));
  if (!parsed.success) return c.json({ error: "invalid_checklist_item", details: parsed.error.flatten() }, 400);
  const itemId = c.req.param("itemId");
  const current = await c.env.DB.prepare("SELECT title,description,completion_owner FROM client_checklist_items WHERE id=? AND organization_id=? AND archived_at IS NULL")
    .bind(itemId, organizationId).first<{ title: string; description: string; completion_owner: "client" | "studio" }>();
  if (!current) return c.json({ error: "not_found" }, 404);
  const nextOwner = parsed.data.completionOwner ?? current.completion_owner;
  try {
    const update = c.env.DB.prepare(`UPDATE client_checklist_items SET title=?,description=?,completion_owner=?,
      studio_completed_at=CASE WHEN completion_owner<>? THEN NULL ELSE studio_completed_at END,
      studio_completed_by=CASE WHEN completion_owner<>? THEN NULL ELSE studio_completed_by END,
      updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=? AND organization_id=? AND archived_at IS NULL`)
      .bind(parsed.data.title ?? current.title, parsed.data.description ?? current.description, nextOwner,
        nextOwner, nextOwner, itemId, organizationId);
    if (nextOwner !== current.completion_owner) {
      await c.env.DB.batch([
        update,
        c.env.DB.prepare("DELETE FROM client_checklist_completions WHERE item_id=?").bind(itemId),
      ]);
    } else {
      await update.run();
    }
  } catch {
    return c.json({ error: "checklist_item_already_exists" }, 409);
  }
  return c.json({ checklist: await readChecklist(c.env, organizationId, actor) });
});

router.delete("/api/orgs/:organizationId/checklist/:itemId", async (c) => {
  const actor = c.get("actor");
  const organizationId = c.req.param("organizationId");
  if (!actor) return c.json({ error: "unauthorized" }, 401);
  if (!isAdmin(actor)) return c.json({ error: "forbidden" }, 403);
  const changed = await c.env.DB.prepare(`UPDATE client_checklist_items SET archived_at=strftime('%Y-%m-%dT%H:%M:%fZ','now'),
      updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')
    WHERE id=? AND organization_id=? AND archived_at IS NULL`).bind(c.req.param("itemId"), organizationId).run();
  if (changed.meta.changes !== 1) return c.json({ error: "not_found" }, 404);
  return c.json({ checklist: await readChecklist(c.env, organizationId, actor) });
});

router.put("/api/orgs/:organizationId/checklist/:itemId/completion", async (c) => {
  const actor = c.get("actor");
  const organizationId = c.req.param("organizationId");
  if (!actor) return c.json({ error: "unauthorized" }, 401);
  const parsed = z.object({ complete: z.boolean() }).safeParse(await c.req.json().catch(() => undefined));
  if (!parsed.success) return c.json({ error: "invalid_completion" }, 400);
  const role = await organizationRole(c.env, actor, organizationId);
  if (!role || role === "specialist") return c.json({ error: "not_found" }, 404);
  const item = await c.env.DB.prepare(`SELECT completion_owner FROM client_checklist_items
    WHERE id=? AND organization_id=? AND archived_at IS NULL`).bind(c.req.param("itemId"), organizationId)
    .first<{ completion_owner: "client" | "studio" }>();
  if (!item) return c.json({ error: "not_found" }, 404);
  const clientRole = role === "client_owner" || role === "client_member";
  if ((item.completion_owner === "client" && !clientRole) ||
      (item.completion_owner === "studio" && !(role === "pm" || isAdmin(actor))))
    return c.json({ error: "checklist_item_owned_by_other_side" }, 403);
  if (item.completion_owner === "client") {
    if (parsed.data.complete) {
      await c.env.DB.prepare("INSERT OR IGNORE INTO client_checklist_completions(item_id,user_id) VALUES(?,?)")
        .bind(c.req.param("itemId"), actor.id).run();
    } else {
      await c.env.DB.prepare("DELETE FROM client_checklist_completions WHERE item_id=? AND user_id=?")
        .bind(c.req.param("itemId"), actor.id).run();
    }
  } else {
    await c.env.DB.prepare(`UPDATE client_checklist_items SET studio_completed_at=?,studio_completed_by=?,
      updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=? AND organization_id=?`)
      .bind(parsed.data.complete ? new Date().toISOString() : null, parsed.data.complete ? actor.id : null,
        c.req.param("itemId"), organizationId).run();
  }
  await c.env.DB.prepare(`INSERT INTO audit_events(id,actor_user_id,organization_id,action,subject_type,subject_id,reason,client_visible)
    VALUES(?,?,?,'client_checklist_updated','client_checklist_item',?, ?,1)`)
    .bind(newId(), actor.id, organizationId, c.req.param("itemId"),
      `${parsed.data.complete ? "Completed" : "Reopened"} checklist item`).run();
  return c.json({ checklist: await readChecklist(c.env, organizationId, actor) });
});

export async function readChecklist(env: AppEnv["Bindings"], organizationId: string, actor: Actor) {
  const [onboarding, result] = await Promise.all([
    env.DB.prepare("SELECT status FROM onboarding_records WHERE organization_id=?").bind(organizationId).first<{ status: string }>(),
    env.DB.prepare(`SELECT i.id,i.title,i.description,i.completion_owner,i.studio_completed_at,i.created_at,
      EXISTS(SELECT 1 FROM client_checklist_completions c WHERE c.item_id=i.id AND c.user_id=?) AS completed_by_me,
      (SELECT COUNT(*) FROM client_checklist_completions c
        JOIN memberships m ON m.user_id=c.user_id AND m.organization_id=i.organization_id AND m.client_role IN ('owner','member')
        JOIN app_users u ON u.id=m.user_id AND u.disabled_at IS NULL
        WHERE c.item_id=i.id) AS client_completed_count,
      (SELECT COUNT(*) FROM memberships m JOIN app_users u ON u.id=m.user_id AND u.disabled_at IS NULL
        WHERE m.organization_id=i.organization_id AND m.client_role IN ('owner','member')) AS total_client_members
      FROM client_checklist_items i WHERE i.organization_id=? AND i.archived_at IS NULL ORDER BY i.position,i.created_at`)
      .bind(actor.id, organizationId).all<ClientChecklistItem>(),
  ]);
  const onboardingStatus = onboarding?.status ?? "not_started";
  return [
    {
      id: "builtin:onboarding",
      title: "Complete onboarding",
      description: onboardingStatus === "complete" ? "Reviewed by your PM" : ["submitted", "pm_review"].includes(onboardingStatus) ? "Sent to your PM for review" : "Share your company details and goals",
      completion_owner: "client" as const,
      completed_by_me: Number(onboardingStatus === "complete"),
      studio_completed_at: null,
      client_completed_count: 0,
      total_client_members: 0,
      created_at: "",
      state: onboardingStatus,
      builtin: true,
    },
    ...result.results.map((item) => ({
      ...item,
      state: item.completion_owner === "studio"
        ? item.studio_completed_at ? "complete" : "open"
        : item.completed_by_me ? "complete" : "open",
      builtin: false,
    })),
  ];
}

function isAdmin(actor: Actor): boolean {
  return actor.globalRole === "admin" || actor.globalRole === "super_admin";
}

export function routeClientChecklist(app: Hono<AppEnv>): void {
  app.route("/", router);
}
