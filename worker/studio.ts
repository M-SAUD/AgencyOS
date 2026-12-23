import { allowAuthAttempt } from "./auth-attempts";
import { verifyTurnstile } from "./turnstile";
import { effectiveStudioSettings, studioIdentity } from "./studio-identity";
import { accountMailEncryptionConfigured, openAccountMail, sealAccountMail } from "./account-mail";
import { runAutomationJob, type AutomationSource } from "./automation-jobs";
import { servicesByPool } from "./pool-services";
import {
  studioCalendar,
  calendarDay,
  addBusinessDays,
  businessDaysBetween,
} from "./calendar";
import { Hono } from "hono";
import { z } from "zod";
import { canAccessOrganization, organizationRole } from "./authorization";
import { hashPassword, newId, normalizeEmail, randomToken, sha256 } from "./security";
import { configuredMaxUpload, maxFilesPerRecord, validateFileSignature, validateUploadedFile } from "./files";
import { queueWorkflowNotification } from "./workflow-notifications";
import {
  appUrl,
  audit,
  enqueue,
  generateInvoices,
  refreshPool,
  invoicePdf,
} from "./commerce";
import type { AppEnv, Bindings } from "./types";
const router = new Hono<AppEnv>();
router.get('/api/reports',async c=>{
 const a=c.get('actor');if(!a)return c.json({error:'unauthorized'},401);if(a.globalRole==='specialist')return c.json({error:'forbidden'},403);
 const rows=await c.env.DB.prepare('SELECT id,name FROM organizations ORDER BY name').all<{id:string;name:string}>(),organizations=[];
 for(const o of rows.results){if(!await canAccessOrganization(c.env,a,o.id))continue;const statuses=await c.env.DB.prepare('SELECT status,COUNT(*) AS count FROM requests WHERE organization_id=? AND deleted_at IS NULL GROUP BY status').bind(o.id).all();const lanes=await c.env.DB.prepare("SELECT p.name,p.lanes,p.state,(SELECT COUNT(*) FROM lane_allocations l WHERE l.capacity_pool_id=p.id AND l.released_at IS NULL) AS occupied FROM capacity_pools p WHERE organization_id=?").bind(o.id).all();const blocked=await c.env.DB.prepare("SELECT COUNT(*) AS count FROM specialist_tasks WHERE organization_id=? AND status='blocked'").bind(o.id).first<{count:number}>();const onboarding=await c.env.DB.prepare('SELECT status FROM onboarding_records WHERE organization_id=?').bind(o.id).first<{status:string}>();let balances:unknown[]=[];if(['admin','super_admin'].includes(a.globalRole)||a.globalRole==='client'&&await c.env.DB.prepare("SELECT 1 FROM memberships WHERE organization_id=? AND user_id=? AND (client_role='owner' OR can_manage_billing=1)").bind(o.id,a.id).first()){balances=(await c.env.DB.prepare("SELECT currency,SUM(total_minor-COALESCE((SELECT SUM(amount_minor) FROM invoice_payments WHERE invoice_id=i.id),0)+COALESCE((SELECT SUM(amount_minor) FROM invoice_adjustments WHERE invoice_id=i.id),0)) AS outstanding FROM invoices i WHERE organization_id=? AND state='issued' GROUP BY currency").bind(o.id).all()).results;}organizations.push({...o,statuses:statuses.results,lanes:lanes.results,blocked:a.globalRole==='client'?null:blocked?.count??0,onboarding:onboarding?.status??'not_started',balances});}
 return c.json({organizations});
});
router.post("/api/orgs/:org/milestones/:id/ready", async (c) => {
  const a = c.get("actor");
  if (!a) return c.json({ error: "unauthorized" }, 401);
  if (!["admin", "super_admin"].includes(a.globalRole))
    return c.json({ error: "forbidden" }, 403);
  await c.env.DB.prepare(
    "UPDATE agreement_milestones SET ready=1 WHERE id=? AND EXISTS(SELECT 1 FROM agreements a WHERE a.id=agreement_id AND a.organization_id=? AND a.state NOT IN ('ended','cancelled'))",
  )
    .bind(c.req.param("id"), c.req.param("org"))
    .run();
  await generateInvoices(c.env, c.req.param("org"));
  return c.json({ ok: true });
});
router.get("/api/orgs/:org/pools", async (c) => {
  const a = c.get("actor"),
    org = c.req.param("org");
  if (!a) return c.json({ error: "unauthorized" }, 401);
  if (!(await canAccessOrganization(c.env, a, org)))
    return c.json({ error: "not_found" }, 404);
  if (a.globalRole === "specialist") return c.json({ error: "forbidden" }, 403);
  const project = c.req.query("projectId");
  if (project && !(await c.env.DB.prepare("SELECT 1 FROM projects WHERE organization_id=? AND id=? AND state<>'closed'")
    .bind(org, project).first())) return c.json({ error: "project_not_found" }, 404);
  const [rows, services] = await Promise.all([c.env.DB.prepare(
    `SELECT p.id,p.name,p.lanes,p.project_id,p.state,COALESCE((SELECT COUNT(*) FROM lane_allocations l WHERE l.capacity_pool_id=p.id AND l.released_at IS NULL),0) AS occupied
     FROM capacity_pools p WHERE p.organization_id=? AND (? IS NULL OR p.project_id IS NULL OR p.project_id=?)`,
  )
    .bind(org, project ?? null, project ?? null)
    .all(), servicesByPool(c.env, org, project)]);
  return c.json({
    pools: rows.results.map((p) => ({
      id: p.id,
      name: p.name,
      lanes: p.lanes,
      projectId: p.project_id,
      state: p.state,
      occupied: p.occupied,
      services: services.get(String(p.id)) ?? [],
    })),
  });
});
router.post("/api/automation/run", async (c) => {
  const a = c.get("actor");
  if (!a) return c.json({ error: "unauthorized" }, 401);
  if (!["admin", "super_admin"].includes(a.globalRole))
    return c.json({ error: "forbidden" }, 403);
  await studioScheduled(c.env, "manual");
  return c.json({ ok: true });
});
router.patch("/api/orgs/:org/members/:user/permissions", async (c) => {
  const a = c.get("actor"),
    org = c.req.param("org");
  if (!a) return c.json({ error: "unauthorized" }, 401);
  const role = await organizationRole(c.env, a, org);
  if (!role || !["admin", "super_admin", "client_owner"].includes(role))
    return c.json({ error: "forbidden" }, 403);
  const p = z
    .object({
      canSubmit: z.boolean(),
      canApprove: z.boolean(),
      canManageMembers: z.boolean(),
      canManageBilling: z.boolean(),
    })
    .safeParse(await c.req.json());
  if (!p.success) return c.json({ error: "invalid_permissions" }, 400);
  const row = await c.env.DB.prepare(
    `SELECT client_role,can_submit,can_approve,can_manage_members,can_manage_billing
      FROM memberships WHERE organization_id=? AND user_id=?`,
  )
    .bind(org, c.req.param("user"))
    .first<{
      client_role: string;
      can_submit: number;
      can_approve: number;
      can_manage_members: number;
      can_manage_billing: number;
    }>();
  if (!row || row.client_role === "owner")
    return c.json({ error: "owner_permissions_cannot_be_reduced" }, 409);
  const d = p.data;
  const userId = c.req.param("user");
  const changed = row.can_submit !== Number(d.canSubmit) ||
    row.can_approve !== Number(d.canApprove) ||
    row.can_manage_members !== Number(d.canManageMembers) ||
    row.can_manage_billing !== Number(d.canManageBilling);
  const statements = [c.env.DB.prepare(
    `UPDATE memberships SET can_submit=?,can_approve=?,can_manage_members=?,can_manage_billing=?
      WHERE organization_id=? AND user_id=? AND can_submit=? AND can_approve=?
        AND can_manage_members=? AND can_manage_billing=?`,
  ).bind(
      Number(d.canSubmit),
      Number(d.canApprove),
      Number(d.canManageMembers),
      Number(d.canManageBilling),
      org,
      userId,
      row.can_submit,
      row.can_approve,
      row.can_manage_members,
      row.can_manage_billing,
    )];
  if (changed) statements.push(...queueWorkflowNotification(c.env.DB, {
    type: "permission_changed",
    organizationId: org,
    memberUserId: userId,
    eventId: newId(),
  }));
  const [permissionUpdate] = await c.env.DB.batch(statements);
  if (permissionUpdate?.meta.changes !== 1)
    return c.json({ error: "permissions_changed_retry" }, 409);
  await audit(
    c.env,
    a.id,
    org,
    "member_permissions_changed",
    userId,
    "Permissions updated by organization owner or admin",
    d,
  );
  return c.json({ ok: true });
});
router.get("/api/profile", async (c) => {
  const a = c.get("actor");
  if (!a) return c.json({ error: "unauthorized" }, 401);
  return c.json({
    profile: await c.env.DB.prepare(
      "SELECT id,email,display_name,job_title,avatar_key,tutorial_step FROM app_users WHERE id=?",
    )
      .bind(a.id)
      .first(),
  });
});
router.patch("/api/profile", async (c) => {
  const a = c.get("actor");
  if (!a) return c.json({ error: "unauthorized" }, 401);
  const p = z
    .object({
      displayName: z.string().trim().min(1).max(120),
      jobTitle: z.string().trim().max(100),
      tutorialStep: z.number().int().min(0).max(6).optional(),
    })
    .safeParse(await c.req.json());
  if (!p.success) return c.json({ error: "invalid_profile" }, 400);
  await c.env.DB.prepare(
    "UPDATE app_users SET display_name=?,job_title=?,tutorial_step=COALESCE(?,tutorial_step) WHERE id=?",
  )
    .bind(
      p.data.displayName,
      p.data.jobTitle,
      p.data.tutorialStep ?? null,
      a.id,
    )
    .run();
  return c.json({ ok: true });
});
router.delete("/api/profile/avatar", async (c) => {
  const a = c.get("actor");
  if (!a) return c.json({ error: "unauthorized" }, 401);
  await c.env.DB.prepare("UPDATE app_users SET avatar_key=NULL WHERE id=?")
    .bind(a.id)
    .run();
  return c.json({ ok: true });
});
router.post("/api/profile/avatar", async (c) => {
  const a = c.get("actor");
  if (!a) return c.json({ error: "unauthorized" }, 401);
  if (c.env.FILE_UPLOADS_ENABLED === "false") return c.json({ error: "file_uploads_disabled" }, 503);
  const form = await c.req.formData().catch(() => null);
  const files = form?.getAll("file") ?? [];
  if (files.length !== 1 || !(files[0] instanceof File)) return c.json({ error: "file_required" }, 400);
  const file = files[0];
  const allowedAvatarTypes = new Set(["image/png", "image/jpeg", "image/webp"]);
  const validationError = validateUploadedFile(file, 5 * 1024 * 1024, allowedAvatarTypes);
  if (validationError) return c.json({ error: validationError, maxBytes: 5 * 1024 * 1024 }, validationError === "upload_size_not_allowed" ? 413 : 415);
  if (!(await validateFileSignature(file))) return c.json({ error: "file_signature_mismatch" }, 415);
  const id = newId(),
    key = `avatars/${a.id}/${id}`;
  const bytes = await file.arrayBuffer();
  try {
    await c.env.FILES.put(key, bytes, { httpMetadata: { contentType: "application/octet-stream" } });
    await c.env.DB.batch([
      c.env.DB.prepare("INSERT INTO avatar_uploads(id,user_id,object_key,media_type,state,malware_scan_skipped) VALUES(?,?,?,?,'clean',1)")
        .bind(id, a.id, key, file.type.toLowerCase()),
      c.env.DB.prepare("UPDATE app_users SET avatar_key=? WHERE id=?").bind(key, a.id),
      c.env.DB.prepare(`INSERT INTO audit_events(id,actor_user_id,action,subject_type,subject_id,reason,after_json)
        VALUES(?,?,'profile_avatar_changed','profile',?,'Avatar accepted after file validation without malware scanning',json_object('malware_scan_skipped',1,'byte_size',?))`)
        .bind(newId(), a.id, a.id, file.size),
    ]);
  } catch {
    await c.env.FILES.delete(key).catch(() => undefined);
    return c.json({ error: "avatar_save_failed" }, 503);
  }
  return c.json({ ok: true, malwareScanSkipped: true });
});
router.get("/api/avatars/:user", async (c) => {
  const a = c.get("actor"),
    user = c.req.param("user");
  if (!a) return c.json({ error: "unauthorized" }, 401);
  let allowed =
    a.id === user || ["admin", "super_admin"].includes(a.globalRole);
  if (!allowed) {
    const orgs = await c.env.DB.prepare(
      "SELECT organization_id FROM memberships WHERE user_id=? UNION SELECT organization_id FROM pm_assignments WHERE pm_user_id=? AND ends_at IS NULL UNION SELECT organization_id FROM task_assignments WHERE specialist_user_id=? AND ended_at IS NULL",
    )
      .bind(user, user, user)
      .all<{ organization_id: string }>();
    for (const o of orgs.results)
      if (await canAccessOrganization(c.env, a, o.organization_id)) {
        allowed = true;
        break;
      }
  }
  if (!allowed) return c.json({ error: "not_found" }, 404);
  const row = await c.env.DB.prepare(
    "SELECT u.avatar_key,a.media_type FROM app_users u JOIN avatar_uploads a ON a.object_key=u.avatar_key AND a.state='clean' WHERE u.id=?",
  )
    .bind(user)
    .first<{ avatar_key: string; media_type: string }>();
  if (!row) return c.json({ error: "not_found" }, 404);
  const object = await c.env.FILES.get(row.avatar_key);
  if (!object) return c.notFound();
  return new Response(object.body, {
    headers: {
      "Content-Type": row.media_type,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
});
const companySchema = (defaultTimezone: string) => z.object({
  name: z.string().trim().max(120).default(""),
  legalName: z.string().trim().max(200).default(""),
  address: z.string().max(1000).default(""),
  website: z.union([z.string().url(), z.literal("")]).default(""),
  email: z.union([z.string().email(), z.literal("")]).default(""),
  phone: z.string().max(80).default(""),
  billingEmail: z.union([z.string().email(), z.literal("")]).default(""),
  clientReportEmail: z.union([z.string().email(), z.literal("")]).default(""),
  taxId: z.string().max(120).default(""),
  paymentInstructions: z.string().max(2000).default(""),
  timezone: z
    .string()
    .refine((v) => {
      try {
        new Intl.DateTimeFormat("en", { timeZone: v });
        return true;
      } catch {
        return false;
      }
    })
    .default(defaultTimezone),
  weekdays: z
    .array(z.number().int().min(0).max(6))
    .min(1)
    .default([1, 2, 3, 4, 5]),
  holidays: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).default([]),
  reminderDays: z
    .array(z.number().int().min(-90).max(90))
    .max(10)
    .default([-3, 3, 7]),
});
router.get("/api/settings/:scope", async (c) => {
  const a = c.get("actor"),
    scope = c.req.param("scope");
  if (!a) return c.json({ error: "unauthorized" }, 401);
  if (scope === "studio" && !["admin", "super_admin"].includes(a.globalRole))
    return c.json({ error: "forbidden" }, 403);
  if (scope !== "studio" && !(await canAccessOrganization(c.env, a, scope)))
    return c.json({ error: "not_found" }, 404);
  const row = await c.env.DB.prepare(
    "SELECT details_json,version,updated_by FROM company_settings WHERE scope_id=?",
  )
    .bind(scope)
    .first<{ details_json: string; version: number; updated_by: string | null }>();
  const org =
    scope === "studio"
      ? null
      : await c.env.DB.prepare(
          "SELECT name,website_url,timezone FROM organizations WHERE id=?",
        )
          .bind(scope)
          .first<{ name: string; website_url: string; timezone: string }>();
  let details = row
    ? scope === "studio" ? effectiveStudioSettings(c.env, row) : JSON.parse(row.details_json)
    : {
        name: org?.name ?? "",
        website: org?.website_url ?? "",
        timezone: org?.timezone || (await studioCalendar(c.env)).timezone,
      };
  const owner =
      scope === "studio" ||
      (await organizationRole(c.env, a, scope)) === "client_owner",
    isAdmin = ["admin", "super_admin"].includes(a.globalRole),
    billing =
      owner ||
      isAdmin ||
      Boolean(
        await c.env.DB.prepare(
          "SELECT 1 FROM memberships WHERE organization_id=? AND user_id=? AND can_manage_billing=1",
        )
          .bind(scope, a.id)
          .first(),
      );
  if (!billing)
    details = {
      name: details.name,
      website: details.website,
      email: details.email,
      phone: details.phone,
      timezone: details.timezone,
    };
  if (!isAdmin || scope === "studio") {
    const { clientReportEmail: _privateRecipient, ...visibleDetails } = details;
    details = visibleDetails;
  }
  return c.json({
    details,
    version: row?.version ?? 0,
    canEdit: owner || isAdmin || billing,
    canEditProfile: owner || isAdmin,
    canManageBilling: billing,
    canManageClientReports: isAdmin && scope !== "studio",
  });
});
router.put("/api/settings/:scope", async (c) => {
  const a = c.get("actor"),
    scope = c.req.param("scope");
  if (!a) return c.json({ error: "unauthorized" }, 401);
  const isAdmin = ["admin", "super_admin"].includes(a.globalRole);
  const owner =
    scope !== "studio" &&
    (await organizationRole(c.env, a, scope)) === "client_owner";
  const billingMember =
    scope !== "studio" &&
    Boolean(
      await c.env.DB.prepare(
        "SELECT 1 FROM memberships WHERE organization_id=? AND user_id=? AND can_manage_billing=1",
      )
        .bind(scope, a.id)
        .first(),
    );
  if (!isAdmin && !owner && !billingMember)
    return c.json({ error: "forbidden" }, 403);
  const p = z
    .object({
      details: companySchema((await studioCalendar(c.env)).timezone),
      expectedVersion: z.number().int().min(0),
    })
    .safeParse(await c.req.json());
  if (!p.success)
    return c.json(
      { error: "invalid_company_settings", details: p.error.flatten() },
      400,
    );
  const row = await c.env.DB.prepare(
    "SELECT version,details_json FROM company_settings WHERE scope_id=?",
  )
    .bind(scope)
    .first<{ version: number; details_json: string }>();
  if (!isAdmin && !owner) {
    const old = JSON.parse(row?.details_json ?? "{}");
    p.data.details = {
      ...old,
      ...Object.fromEntries(
        Object.entries(p.data.details).filter(([key]) =>
          ["legalName", "address", "billingEmail", "taxId"].includes(key),
        ),
      ),
    };
  }
  if (!isAdmin || scope === "studio") {
    const old = JSON.parse(row?.details_json ?? "{}");
    p.data.details.clientReportEmail = old.clientReportEmail ?? "";
  }
  if ((row?.version ?? 0) !== p.data.expectedVersion)
    return c.json({ error: "settings_changed_or_stale" }, 409);
  const saved = await c.env.DB.prepare(
    "INSERT INTO company_settings(scope_id,details_json,updated_by) VALUES(?,?,?) ON CONFLICT(scope_id) DO UPDATE SET details_json=excluded.details_json,updated_by=excluded.updated_by,version=company_settings.version+1 WHERE company_settings.version=?",
  )
    .bind(scope, JSON.stringify(p.data.details), a.id, p.data.expectedVersion)
    .run();
  if (saved.meta.changes !== 1)
    return c.json({ error: "settings_changed_or_stale" }, 409);
  if (scope !== "studio" && p.data.details.name)
    await c.env.DB.prepare(
      "UPDATE organizations SET name=?,website_url=?,timezone=? WHERE id=?",
    )
      .bind(
        p.data.details.name,
        p.data.details.website,
        p.data.details.timezone,
        scope,
      )
      .run();
  await audit(
    c.env,
    a.id,
    scope === "studio" ? null : scope,
    "company_settings_changed",
    scope,
    "Company settings edited",
    p.data.details,
  );
  return c.json({ ok: true });
});
router.get("/api/orgs/:org/channels", async (c) => {
  const a = c.get("actor"),
    org = c.req.param("org");
  if (!a) return c.json({ error: "unauthorized" }, 401);
  if (!(await canAccessOrganization(c.env, a, org)))
    return c.json({ error: "not_found" }, 404);
  const row = await c.env.DB.prepare(
    "SELECT * FROM channel_mappings WHERE organization_id=?",
  )
    .bind(org)
    .first<Record<string, unknown>>();
  return c.json({
    channels:
      a.globalRole === "client"
        ? { slack_url: row?.slack_url ?? "" }
        : (row ?? {}),
  });
});
router.put("/api/orgs/:org/channels", async (c) => {
  const a = c.get("actor");
  if (!a) return c.json({ error: "unauthorized" }, 401);
  if (!["admin", "super_admin"].includes(a.globalRole))
    return c.json({ error: "forbidden" }, 403);
  const p = z
    .object({
      clientChannel: z.string().regex(/^([CG][A-Z0-9]+)?$/),
      internalChannel: z.string().regex(/^([CG][A-Z0-9]+)?$/),
      slackUrl: z.union([
        z
          .string()
          .url()
          .refine(
            (v) =>
              new URL(v).protocol === "https:" &&
              /\.slack\.com$/.test(new URL(v).hostname),
          ),
        z.literal(""),
      ]),
    })
    .safeParse(await c.req.json());
  if (!p.success) return c.json({ error: "invalid_channels" }, 400);
  await c.env.DB.prepare(
    "INSERT INTO channel_mappings(organization_id,client_channel,internal_channel,slack_url) VALUES(?,?,?,?) ON CONFLICT(organization_id) DO UPDATE SET client_channel=excluded.client_channel,internal_channel=excluded.internal_channel,slack_url=excluded.slack_url",
  )
    .bind(
      c.req.param("org"),
      p.data.clientChannel,
      p.data.internalChannel,
      p.data.slackUrl,
    )
    .run();
  return c.json({ ok: true });
});
router.get("/api/templates", async (c) => {
  const a = c.get("actor");
  if (!a) return c.json({ error: "unauthorized" }, 401);
  if (a.globalRole === "client") return c.json({ error: "forbidden" }, 403);
  return c.json({
    templates: (await c.env.DB.prepare("SELECT * FROM service_templates").all())
      .results,
  });
});
router.post("/api/templates", async (c) => {
  const a = c.get("actor");
  if (!a) return c.json({ error: "unauthorized" }, 401);
  if (!["admin", "super_admin"].includes(a.globalRole))
    return c.json({ error: "forbidden" }, 403);
  const p = z
    .object({
      name: z.string().min(2).max(120),
      service: z.string().min(1).max(120),
      questions: z.array(z.string().max(500)).max(30),
      tasks: z.array(z.string().min(3).max(180)).max(30),
    })
    .safeParse(await c.req.json());
  if (!p.success) return c.json({ error: "invalid_template" }, 400);
  const id = newId();
  await c.env.DB.prepare(
    "INSERT INTO service_templates(id,name,service,questions_json,tasks_json) VALUES(?,?,?,?,?)",
  )
    .bind(
      id,
      p.data.name,
      p.data.service,
      JSON.stringify(p.data.questions),
      JSON.stringify(p.data.tasks),
    )
    .run();
  return c.json({ id }, 201);
});
router.get("/api/search", async (c) => {
  const a = c.get("actor");
  if (!a) return c.json({ error: "unauthorized" }, 401);
  const q = c.req.query("q")?.trim() ?? "";
  if (q.length < 2) return c.json({ results: [] });
  const rows = await c.env.DB.prepare(
    "SELECT id,organization_id,title,'requests' AS kind FROM requests WHERE deleted_at IS NULL AND title LIKE ? LIMIT 100",
  )
    .bind("%" + q.slice(0, 100) + "%")
    .all<{
      id: string;
      organization_id: string;
      title: string;
      kind: string;
    }>();
  const results = [];
  for (const r of rows.results) {
    if (!(await canAccessOrganization(c.env, a, r.organization_id))) continue;
    if (
      a.globalRole === "specialist" &&
      !(await c.env.DB.prepare(
        "SELECT 1 FROM specialist_tasks t JOIN task_assignments x ON x.task_id=t.id AND x.organization_id=t.organization_id WHERE t.request_id=? AND x.specialist_user_id=? AND x.ended_at IS NULL",
      )
        .bind(r.id, a.id)
        .first())
    )
      continue;
    results.push(r);
  }
  return c.json({ results });
});
const knownDeliveryErrors = new Set(["email_not_configured", "slack_not_configured", "invoice_no_longer_issued", "account_mail_key_unavailable"]);

router.get("/api/automation", async (c) => {
  const a = c.get("actor");
  if (!a) return c.json({ error: "unauthorized" }, 401);
  if (!["admin", "super_admin"].includes(a.globalRole))
    return c.json({ error: "forbidden" }, 403);
  const [rows, jobs] = await Promise.all([c.env.DB.prepare(
    "SELECT id,event_key,delivery_kind,state,attempts,last_error,created_at FROM notification_outbox ORDER BY created_at DESC LIMIT 100",
  ).all<{ last_error: string | null }>(), c.env.DB.prepare(
    "SELECT job,source,status,started_at,finished_at,last_succeeded_at FROM automation_job_status ORDER BY source DESC,job",
  ).all()]);
  return c.json({
    deliveries: rows.results.map((row) => ({
      ...row,
      last_error: row.last_error ? (knownDeliveryErrors.has(row.last_error) ? row.last_error : "delivery_failed") : null,
    })),
    jobs: jobs.results,
    emailReady: Boolean(c.env.EMAIL && c.env.EMAIL_FROM),
    accountMailEncryptionReady: accountMailEncryptionConfigured(c.env),
    slackReady: Boolean(c.env.SLACK_BOT_TOKEN),
    uploadsEnabled: c.env.FILE_UPLOADS_ENABLED !== "false",
    maxUploadBytes: configuredMaxUpload(c.env.MAX_UPLOAD_BYTES),
    maxFilesPerRecord: maxFilesPerRecord(c.env.MAX_FILES_PER_RECORD),
    malwareScanning: false,
  });
});
router.post("/api/automation/:id/retry", async (c) => {
  const a = c.get("actor");
  if (!a) return c.json({ error: "unauthorized" }, 401);
  if (!["admin", "super_admin"].includes(a.globalRole))
    return c.json({ error: "forbidden" }, 403);
  await c.env.DB.prepare(
    "UPDATE notification_outbox SET state='pending',attempts=0,next_attempt_at=NULL,lease_until=NULL WHERE id=? AND state IN ('failed','skipped') AND payload_json<>'{}'",
  )
    .bind(c.req.param("id"))
    .run();
  return c.json({ ok: true });
});
router.get("/api/development/mail", async (c) => {
  if (c.env.APP_MODE !== "development") return c.notFound();
  return c.json({
    messages: (
      await c.env.DB.prepare(
        "SELECT event_key,payload_json,created_at FROM notification_outbox WHERE delivery_kind='email' ORDER BY created_at DESC LIMIT 30",
      ).all()
    ).results,
  });
});
router.post("/api/auth/request-reset", async (c) => {
  const ip = c.req.header("CF-Connecting-IP") ?? "unknown";
  if (!(await allowAuthAttempt(c.env, "reset-ip", ip, 20)))
    return c.json({ ok: true });
  const p = z
    .object({ email: z.string().trim().email().max(254), turnstileToken: z.string().max(2048).optional() })
    .safeParse(await c.req.json().catch(() => undefined));
  if (!p.success) return c.json({ error: "invalid_email" }, 400);
  const turnstile = await verifyTurnstile(
    c.env,
    c.req.raw,
    p.data.turnstileToken,
    "request_reset",
  );
  if (turnstile === "unavailable") return c.json({ error: "turnstile_unavailable" }, 503);
  if (turnstile === "invalid") return c.json({ error: "turnstile_rejected" }, 403);

  const email = normalizeEmail(p.data.email);
  if (!(await allowAuthAttempt(c.env, "reset-address", email, 3)))
    return c.json({ ok: true });
  const user = await c.env.DB.prepare(
    "SELECT id FROM app_users WHERE email=? COLLATE NOCASE AND disabled_at IS NULL",
  )
    .bind(email)
    .first<{ id: string }>();
  if (user) await issueAccountToken(c.env, user.id, "reset");
  return c.json({ ok: true });
});
router.post("/api/auth/accept-token", async (c) => {
  const ip = c.req.header("CF-Connecting-IP") ?? "unknown";
  if (!(await allowAuthAttempt(c.env, "accept-ip", ip, 20))) {
    c.header("Retry-After", "900");
    return c.json({ error: "recovery_rate_limited" }, 429);
  }
  const p = z
    .object({
      token: z.string().min(20).max(128),
      password: z.string().min(12).max(128),
    })
    .safeParse(await c.req.json().catch(() => undefined));
  if (!p.success) return c.json({ error: "invalid_password_or_token" }, 400);
  const token = await c.env.DB.prepare(
    "SELECT * FROM account_tokens WHERE token_hash=? AND used_at IS NULL AND expires_at>? AND EXISTS(SELECT 1 FROM app_users WHERE id=account_tokens.user_id AND disabled_at IS NULL)",
  )
    .bind(await sha256(p.data.token), new Date().toISOString())
    .first<{ id: string; user_id: string }>();
  if (!token) return c.json({ error: "token_expired_or_used" }, 409);
  const credential = await hashPassword(p.data.password, c.env.PASSWORD_PEPPER ?? "");
  const used = new Date().toISOString();
  const redemption = newId();
  const claim = await c.env.DB.batch([
    c.env.DB.prepare(
      "UPDATE account_tokens SET used_at=?,redemption_id=? WHERE id=? AND used_at IS NULL AND expires_at>? AND EXISTS(SELECT 1 FROM app_users WHERE id=account_tokens.user_id AND disabled_at IS NULL)",
    ).bind(used, redemption, token.id, used),
    c.env.DB.prepare(
      "INSERT INTO password_credentials(user_id,password_hash,password_salt,iterations) SELECT ?,?,?,? WHERE EXISTS(SELECT 1 FROM account_tokens WHERE id=? AND redemption_id=?) ON CONFLICT(user_id) DO UPDATE SET password_hash=excluded.password_hash,password_salt=excluded.password_salt,iterations=excluded.iterations",
    ).bind(
      token.user_id,
      credential.hash,
      credential.salt,
      credential.iterations,
      token.id,
      redemption,
    ),
    c.env.DB.prepare(
      "UPDATE app_users SET must_change_password=0 WHERE id=? AND EXISTS(SELECT 1 FROM account_tokens WHERE id=? AND redemption_id=?)",
    ).bind(token.user_id, token.id, redemption),
    c.env.DB.prepare(
      "UPDATE account_tokens SET used_at=? WHERE user_id=? AND used_at IS NULL AND EXISTS(SELECT 1 FROM account_tokens WHERE id=? AND redemption_id=?)",
    ).bind(used, token.user_id, token.id, redemption),
    c.env.DB.prepare(
      "UPDATE auth_sessions SET revoked_at=? WHERE user_id=? AND revoked_at IS NULL AND EXISTS(SELECT 1 FROM account_tokens WHERE id=? AND redemption_id=?)",
    ).bind(used, token.user_id, token.id, redemption),
    c.env.DB.prepare(`
      UPDATE notification_outbox SET payload_json='{}',
        state=CASE WHEN state IN ('pending','queued') THEN 'skipped' ELSE state END, lease_until=NULL
      WHERE event_key IN (SELECT 'account:'||id FROM account_tokens WHERE user_id=? AND used_at IS NOT NULL)
        AND EXISTS(SELECT 1 FROM account_tokens WHERE id=? AND redemption_id=?)
    `).bind(token.user_id, token.id, redemption),
  ]);
  if (claim[0]?.meta.changes !== 1)
    return c.json({ error: "token_expired_or_used" }, 409);
  return c.json({ ok: true });
});
export async function issueAccountToken(
  env: Bindings,
  userId: string,
  purpose: "invite" | "reset",
) {
  const preview = env.APP_MODE === "development";
  if (!preview && !accountMailEncryptionConfigured(env)) return;
  const user = await env.DB.prepare(
    "SELECT email FROM app_users WHERE id=? AND disabled_at IS NULL",
  )
    .bind(userId)
    .first<{ email: string }>();
  if (!user) return;
  if (
    await env.DB.prepare(
      "SELECT 1 FROM account_tokens WHERE user_id=? AND purpose=? AND expires_at>? AND used_at IS NULL",
    )
      .bind(
        userId,
        purpose,
        new Date(
          Date.now() +
            (purpose === "reset" ? 25 * 60 * 1000 : 23 * 60 * 60 * 1000),
        ).toISOString(),
      )
      .first()
  )
    return;
  const token = randomToken();
  const id = newId();
  const expires = new Date(Date.now() + (purpose === "reset" ? 30 * 60 * 1000 : 24 * 60 * 60 * 1000)).toISOString();
  const cooldownCutoff = new Date(Date.now() + (purpose === "reset" ? 25 * 60 * 1000 : 23 * 60 * 60 * 1000)).toISOString();
  const payload = {
    to: user.email,
    subject:
      purpose === "invite"
        ? `Welcome to ${studioIdentity(env).name}`
        : `Reset your ${studioIdentity(env).shortName} password`,
    text: `Choose your password: ${appUrl(env)}/accept-invitation?token=${token}`,
  };
  const eventKey = "account:" + id;
  const queuedPayload = preview ? JSON.stringify(payload) : await sealAccountMail(env, eventKey, payload);
  await env.DB.batch([
    env.DB.prepare(`
      INSERT INTO account_tokens(id,user_id,token_hash,purpose,expires_at)
      SELECT ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM app_users WHERE id=? AND disabled_at IS NULL AND email=?)
      AND NOT EXISTS(SELECT 1 FROM account_tokens WHERE user_id=? AND purpose=? AND used_at IS NULL AND expires_at>?)
    `).bind(id, userId, await sha256(token), purpose, expires, userId, user.email, userId, purpose, cooldownCutoff),
    env.DB.prepare(`
      INSERT INTO notification_outbox(id,event_key,delivery_kind,payload_json)
      SELECT ?,?,'email',? WHERE EXISTS(SELECT 1 FROM account_tokens WHERE id=?)
    `).bind(newId(), eventKey, queuedPayload, id),
  ]);
}
export async function studioScheduled(env: Bindings, source: AutomationSource) {
  try {
    await runAutomationJob(env, source, "business", processStudioBusiness.bind(null, env));
  } finally {
    await runAutomationJob(env, source, "outbox", deliverStudioOutbox.bind(null, env));
  }
}

async function processStudioBusiness(env: Bindings) {
  const calendar = await studioCalendar(env),
    nowDay = calendarDay(new Date(), calendar.timezone);
  const clocks = await env.DB.prepare(
    "SELECT id,target_at,clock_paused_at FROM requests WHERE clock_paused_at IS NOT NULL AND status NOT IN ('client_review','needs_client_info','waiting_on_client','brief_ready')",
  ).all<{ id: string; target_at: string | null; clock_paused_at: string }>();
  for (const r of clocks.results) {
    const days = businessDaysBetween(
      calendarDay(new Date(r.clock_paused_at), calendar.timezone),
      nowDay,
      calendar.weekdays,
      calendar.holidays,
    );
    await env.DB.prepare(
      "UPDATE requests SET target_at=?,clock_paused_at=NULL WHERE id=? AND clock_paused_at=?",
    )
      .bind(
        r.target_at
          ? addBusinessDays(
              r.target_at,
              days,
              calendar.weekdays,
              calendar.holidays,
            )
          : null,
        r.id,
        r.clock_paused_at,
      )
      .run();
  }

  await env.DB.prepare(
    "UPDATE agreement_milestones SET ready=1 WHERE trigger_kind='delivery' AND EXISTS(SELECT 1 FROM agreements a WHERE a.id=agreement_id AND EXISTS(SELECT 1 FROM requests r WHERE r.project_id=a.project_id) AND NOT EXISTS(SELECT 1 FROM requests r WHERE r.project_id=a.project_id AND r.status NOT IN ('delivered','cancelled')))",
  ).run();
  const pending = await env.DB.prepare(
    "SELECT ch.*,a.organization_id,a.kind FROM change_orders ch JOIN agreements a ON a.id=ch.agreement_id WHERE ch.state='accepted' AND json_extract(ch.terms_json,'$.effectiveOn')<=? AND json_extract(ch.terms_json,'$.applied') IS NULL",
  )
    .bind(nowDay)
    .all<{
      id: string;
      agreement_id: string;
      terms_json: string;
      organization_id: string;
      kind: string;
    }>();
  for (const ch of pending.results) {
    const t = JSON.parse(ch.terms_json);
    const old = await env.DB.prepare(
      "SELECT terms_json FROM agreements WHERE id=?",
    )
      .bind(ch.agreement_id)
      .first<{ terms_json: string }>();
    const delta = t.priceMinor - JSON.parse(old?.terms_json ?? "{}").priceMinor;
    if (ch.kind === "one_off" && delta > 0)
      await env.DB.prepare(
        "INSERT OR IGNORE INTO agreement_milestones(id,agreement_id,name,amount_minor,due_on,ready,trigger_kind) VALUES(?,?,'Approved additional scope',?,?,1,'acceptance')",
      )
        .bind("change-" + ch.id, ch.agreement_id, delta, t.effectiveOn)
        .run();
    await env.DB.batch([
      env.DB.prepare(
        "UPDATE agreements SET terms_json=?,version=version+1 WHERE id=?",
      ).bind(ch.terms_json, ch.agreement_id),
      env.DB.prepare(
        "UPDATE change_orders SET terms_json=json_set(terms_json,'$.applied',1) WHERE id=?",
      ).bind(ch.id),
    ]);
    await refreshPool(env, ch.agreement_id);
  }
  await env.DB.prepare(
    "UPDATE agreements SET state='active',pause_billing=NULL,resume_on=NULL,version=version+1 WHERE state='paused' AND resume_on<=?",
  )
    .bind(nowDay)
    .run();
  await env.DB.prepare(
    "UPDATE agreements SET state='ended',version=version+1 WHERE state='active' AND ends_on<=? AND renewal='end'",
  )
    .bind(nowDay)
    .run();
  await env.DB.prepare(
    "UPDATE agreements SET state='ended',version=version+1 WHERE kind='addon' AND state NOT IN ('ended','cancelled') AND EXISTS(SELECT 1 FROM agreements parent WHERE parent.id=agreements.parent_id AND parent.state IN ('ended','cancelled'))",
  ).run();
  await env.DB.prepare(
    "UPDATE capacity_pools SET state=CASE (SELECT state FROM agreements WHERE id=agreement_id) WHEN 'active' THEN 'active' WHEN 'paused' THEN 'paused' ELSE 'ended' END WHERE agreement_id IS NOT NULL",
  ).run();
  const pools = await env.DB.prepare(
    "SELECT id FROM capacity_pools WHERE agreement_id IS NOT NULL",
  ).all<{ id: string }>();
  for (const p of pools.results) await refreshPool(env, p.id);
  const scheduled = await env.DB.prepare(
    "SELECT id,organization_id,terms_json,project_id,name,kind,parent_id FROM agreements WHERE state='scheduled' AND approved_at IS NOT NULL AND starts_on<=? AND (ends_on IS NULL OR ends_on>?) ORDER BY CASE kind WHEN 'base' THEN 0 WHEN 'one_off' THEN 1 ELSE 2 END",
  )
    .bind(nowDay, nowDay)
    .all<{
      id: string;
      organization_id: string;
      terms_json: string;
      project_id: string | null;
      name: string;
      kind: string;
      parent_id: string | null;
    }>();
  for (const s of scheduled.results) {
    try {
      if (
        s.kind === "addon" &&
        !(await env.DB.prepare(
          "SELECT 1 FROM agreements WHERE id=? AND state='active'",
        )
          .bind(s.parent_id)
          .first())
      )
        continue;
      if (
        s.kind === "one_off" &&
        (await env.DB.prepare(
          "SELECT 1 FROM agreement_milestones m WHERE m.agreement_id=? AND m.required_to_start=1 AND NOT EXISTS(SELECT 1 FROM invoices i WHERE i.source_key='milestone:'||m.id AND i.state='issued' AND i.total_minor<=(SELECT COALESCE(SUM(amount_minor),0) FROM invoice_payments WHERE invoice_id=i.id))",
        )
          .bind(s.id)
          .first())
      )
        continue;
      const ops = [
        env.DB.prepare(
          "UPDATE agreements SET state='active',version=version+1 WHERE id=? AND state='scheduled'",
        ).bind(s.id),
      ];
      if (s.kind !== "addon")
        ops.push(
          env.DB.prepare(
            "INSERT INTO capacity_pools(id,organization_id,agreement_id,project_id,lanes,state,name) VALUES(?,?,?,?,?,'active',?) ON CONFLICT(id) DO UPDATE SET state='active'",
          ).bind(
            s.id,
            s.organization_id,
            s.id,
            s.project_id,
            JSON.parse(s.terms_json).lanes,
            s.name,
          ),
        );
      await env.DB.batch(ops);
      await refreshPool(env, s.kind === "addon" ? s.parent_id! : s.id);
    } catch {
      /* Another live base blocks activation until reviewed by the admin. */
    }
  }
  await generateInvoices(env);
  // Business changes become channel notifications without exposing internal task details to clients.
  const events = await env.DB.prepare(
    "SELECT e.id,e.organization_id,e.action,e.subject_id,e.client_visible,m.client_channel,m.internal_channel FROM audit_events e JOIN channel_mappings m ON m.organization_id=e.organization_id WHERE e.created_at>=m.created_at AND NOT EXISTS(SELECT 1 FROM notification_outbox o WHERE o.event_key='event:'||e.id) ORDER BY e.created_at LIMIT 100",
  ).all<{
    id: string;
    organization_id: string;
    action: string;
    subject_id: string;
    client_channel: string;
    internal_channel: string;
    client_visible: number;
  }>();
  for (const e of events.results) {
    const internal = e.client_visible !== 1;
    const channel = internal ? e.internal_channel : e.client_channel;
    if (channel)
      await enqueue(env, e.organization_id, "slack", "event:" + e.id, {
        channel,
        text: `${e.action.replaceAll("_", " ")} — ${appUrl(env)}/app/clients/${e.organization_id}/overview`,
      });
  }
  const clientEvents = await env.DB.prepare(
    "SELECT e.id,e.organization_id,e.request_id,e.to_status,m.client_channel FROM request_events e JOIN channel_mappings m ON m.organization_id=e.organization_id WHERE e.client_visible=1 AND e.created_at>=m.created_at AND m.client_channel<>'' AND NOT EXISTS(SELECT 1 FROM notification_outbox o WHERE o.event_key='client-event:'||e.id) ORDER BY e.created_at LIMIT 100",
  ).all<{
    id: string;
    organization_id: string;
    request_id: string;
    to_status: string;
    client_channel: string;
  }>();
  for (const e of clientEvents.results)
    await enqueue(env, e.organization_id, "slack", "client-event:" + e.id, {
      channel: e.client_channel,
      text: `Request moved to ${e.to_status.replaceAll("_", " ")}: ${appUrl(env)}/app/clients/${e.organization_id}/requests/${e.request_id}`,
    });
  const renewals = await env.DB.prepare(
    "SELECT a.id,a.organization_id,a.ends_on,a.renewal,a.name,s.details_json FROM agreements a JOIN company_settings s ON s.scope_id=a.organization_id WHERE a.state='active' AND a.ends_on IS NOT NULL AND a.ends_on>=? AND a.ends_on<=date(?,'+7 days')",
  )
    .bind(nowDay, nowDay)
    .all<{
      id: string;
      organization_id: string;
      ends_on: string;
      renewal: string;
      name: string;
      details_json: string;
    }>();
  for (const r of renewals.results) {
    const company = JSON.parse(r.details_json);
    if (company.billingEmail)
      await enqueue(
        env,
        r.organization_id,
        "email",
        `renewal:${r.id}:${r.ends_on}`,
        {
          to: company.billingEmail,
          subject: `${studioIdentity(env).shortName} agreement renewal`,
          text: `${r.name} will ${r.renewal === "auto" ? "renew on the accepted terms" : "end"} on ${r.ends_on}. Review: ${appUrl(env)}/app/clients/${r.organization_id}/agreements`,
        },
      );
  }
  const reminders = await env.DB.prepare(
    "SELECT i.*,s.details_json FROM invoices i JOIN company_settings s ON s.scope_id=i.organization_id WHERE i.state='issued' AND i.total_minor+COALESCE((SELECT SUM(amount_minor) FROM invoice_adjustments WHERE invoice_id=i.id),0)>(SELECT COALESCE(SUM(amount_minor),0) FROM invoice_payments WHERE invoice_id=i.id)",
  ).all<{
    id: string;
    organization_id: string;
    due_on: string;
    details_json: string;
  }>();
  const studio = await env.DB.prepare(
    "SELECT details_json FROM company_settings WHERE scope_id='studio'",
  ).first<{ details_json: string }>();
  const days = JSON.parse(studio?.details_json ?? "{}").reminderDays ?? [
    -3, 3, 7,
  ];
  for (const i of reminders.results) {
    const offset = Math.round(
        (Date.parse(nowDay) - Date.parse(i.due_on)) / 86400000,
      ),
      company = JSON.parse(i.details_json);
    if (days.includes(offset) && company.billingEmail)
      await enqueue(
        env,
        i.organization_id,
        "email",
        `reminder:${i.id}:${offset}`,
        {
          to: company.billingEmail,
          subject: `${studioIdentity(env).shortName} invoice reminder`,
          text: `Review your invoice: ${appUrl(env)}/app/clients/${i.organization_id}/invoices/${i.id}`,
        },
      );
  }
  const reminderRecipients = await env.DB.prepare(`WITH open_actions AS (
      SELECT r.organization_id,r.status,
        COALESCE((SELECT e.created_at FROM request_events e WHERE e.organization_id=r.organization_id
          AND e.request_id=r.id AND e.to_status=r.status AND e.client_visible=1
          ORDER BY e.created_at DESC LIMIT 1),r.updated_at) AS action_since
      FROM requests r WHERE r.deleted_at IS NULL
        AND r.status IN ('needs_client_info','waiting_on_client','brief_ready','client_review')
      UNION ALL
      SELECT organization_id,'onboarding' AS status,updated_at AS action_since
      FROM onboarding_records WHERE status IN ('not_started','in_progress')
    )
    SELECT DISTINCT a.organization_id,m.user_id,u.email
    FROM open_actions a JOIN memberships m ON m.organization_id=a.organization_id
    JOIN app_users u ON u.id=m.user_id AND u.disabled_at IS NULL
    WHERE julianday('now')-julianday(a.action_since)>=3
      AND (m.client_role='owner'
        OR (a.status IN ('needs_client_info','waiting_on_client') AND m.can_submit=1)
        OR (a.status='onboarding' AND m.can_submit=1)
        OR (a.status IN ('brief_ready','client_review') AND m.can_approve=1))
      AND NOT EXISTS(SELECT 1 FROM notification_outbox o
        WHERE o.event_key LIKE 'client-action-reminder:'||a.organization_id||':'||m.user_id||':%'
          AND (datetime(o.created_at)>datetime('now','-3 days') OR o.state IN ('pending','queued')))`).all<{
      organization_id: string;
      user_id: string;
      email: string;
    }>();
  const reminderDay = Math.floor(Date.now() / 86400000);
  for (const recipient of reminderRecipients.results)
    await enqueue(env, recipient.organization_id, "email",
      `client-action-reminder:${recipient.organization_id}:${recipient.user_id}:${reminderDay}`,
      {
        to: recipient.email,
        subject: `Reminder: your ${studioIdentity(env).shortName} workspace needs your attention`,
        text: `One or more setup steps or requests have been waiting for your input for at least three days. Review your next steps in the client workspace: ${appUrl(env)}/app/clients/${recipient.organization_id}/overview`,
        organizationId: recipient.organization_id,
        userId: recipient.user_id,
      },
    );

  await queueClientReportsAndAnniversaries(env, new Date());
}

async function queueClientReportsAndAnniversaries(env: Bindings, now: Date): Promise<void> {
  const studioTimezone = (await studioCalendar(env)).timezone;
  const organizations = await env.DB.prepare(`SELECT o.id,o.name,o.created_at,o.timezone,s.details_json
    FROM organizations o LEFT JOIN company_settings s ON s.scope_id=o.id WHERE o.status<>'closed'`).all<{
      id: string; name: string; created_at: string; timezone: string | null; details_json: string | null;
    }>();

  for (const organization of organizations.results) {
    const timezone = organization.timezone || studioTimezone;
    const details = parseCompanyDetails(organization.details_json);
    const recipient = typeof details.clientReportEmail === "string" ? details.clientReportEmail.trim() : "";
    if (!recipient) continue;
    const organizationName = organization.name.replace(/[\r\n\t]+/gu, " ").trim().slice(0, 120);

    const todayLocal = calendarDay(now, timezone);
    const createdLocal = calendarDay(new Date(organization.created_at), timezone);
    const [year, month, day] = todayLocal.split("-").map(Number);
    const [createdYear, createdMonth, createdDay] = createdLocal.split("-").map(Number);

    const currentMonthStart = `${year}-${String(month).padStart(2, "0")}-01`;
    const previous = new Date(Date.UTC(year, month - 2, 1));
    const previousMonth = `${previous.getUTCFullYear()}-${String(previous.getUTCMonth() + 1).padStart(2, "0")}`;
    const reportEvent = `client-monthly-report:${organization.id}:${previousMonth}`;
    const reportQueued = await env.DB.prepare("SELECT 1 FROM notification_outbox WHERE event_key=?")
      .bind(reportEvent).first();
    if (!reportQueued) {
      const start = localMidnightUtc(`${previousMonth}-01`, timezone);
      const end = localMidnightUtc(currentMonthStart, timezone);
      const [created, completed, pending] = await Promise.all([
        env.DB.prepare(`SELECT COUNT(*) AS count FROM requests WHERE organization_id=? AND deleted_at IS NULL
          AND status<>'draft' AND created_at>=? AND created_at<?`).bind(organization.id, start, end).first<{ count: number }>(),
        env.DB.prepare(`SELECT COUNT(DISTINCT e.request_id) AS count FROM request_events e
          JOIN requests r ON r.organization_id=e.organization_id AND r.id=e.request_id
          WHERE e.organization_id=? AND e.client_visible=1 AND e.to_status='delivered'
            AND e.created_at>=? AND e.created_at<? AND r.deleted_at IS NULL`)
          .bind(organization.id, start, end).first<{ count: number }>(),
        env.DB.prepare(`SELECT COUNT(*) AS count FROM requests WHERE organization_id=? AND deleted_at IS NULL
          AND status NOT IN ('draft','delivered','cancelled')`).bind(organization.id).first<{ count: number }>(),
      ]);
      const monthLabel = new Intl.DateTimeFormat("en", { month: "long", year: "numeric", timeZone: "UTC" })
        .format(new Date(`${previousMonth}-01T00:00:00Z`));
      await enqueue(env, organization.id, "email", reportEvent, {
        to: recipient,
        subject: `Your ${studioIdentity(env).shortName} monthly report · ${monthLabel}`,
        text: `Hello ${organizationName},\n\nHere is your ${monthLabel} studio report:\n\nRequests created: ${created?.count ?? 0}\nRequests completed: ${completed?.count ?? 0}\nCurrently pending: ${pending?.count ?? 0}\n\nOpen your workspace: ${appUrl(env)}/app/clients/${organization.id}/overview`,
      });
    }

    const monthDay = `${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    const anniversaryDay = `${String(createdMonth).padStart(2, "0")}-${String(createdDay).padStart(2, "0")}`;
    if (anniversaryDay === monthDay && year > createdYear && !(createdMonth === 2 && createdDay === 29 && month !== 2)) {
      const years = year - createdYear;
      await enqueue(env, organization.id, "email", `client-anniversary:${organization.id}:${year}`, {
        to: recipient,
        subject: `Happy ${years}-year ${studioIdentity(env).shortName} anniversary, ${organizationName}!`,
        text: `Hello ${organizationName},\n\nToday marks ${years} year${years === 1 ? "" : "s"} since your ${studioIdentity(env).shortName} workspace was created. Thank you for working with our studio.\n\nOpen your workspace: ${appUrl(env)}/app/clients/${organization.id}/overview`,
      });
    }
  }
}

function parseCompanyDetails(value: string | null): Record<string, unknown> {
  if (!value) return {};
  try {
    const parsed: unknown = JSON.parse(value);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {};
  } catch {
    return {};
  }
}

function localMidnightUtc(localDate: string, timezone: string): string {
  const [year, month, day] = localDate.split("-").map(Number);
  const target = Date.UTC(year, month - 1, day);
  let guess = target;
  for (let attempt = 0; attempt < 3; attempt++) {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
    }).formatToParts(new Date(guess));
    const part = (key: string) => Number(parts.find((entry) => entry.type === key)?.value ?? 0);
    const represented = Date.UTC(part("year"), part("month") - 1, part("day"), part("hour"), part("minute"), part("second"));
    guess += target - represented;
  }
  return new Date(guess).toISOString();
}

async function deliverStudioOutbox(env: Bindings) {
  let hadFailure = false;
  await env.DB.prepare(`
    UPDATE notification_outbox SET payload_json='{}',
      state=CASE WHEN state IN ('pending','queued') THEN 'skipped' ELSE state END,
      lease_until=NULL
    WHERE payload_json <> '{}' AND (
      (event_key LIKE 'account:%' AND NOT EXISTS (SELECT 1 FROM account_tokens
        JOIN app_users u ON u.id=account_tokens.user_id AND u.disabled_at IS NULL
        WHERE account_tokens.id=substr(event_key,9) AND used_at IS NULL AND expires_at>strftime('%Y-%m-%dT%H:%M:%fZ','now')))
      OR (event_key LIKE 'reset:%' AND datetime(created_at,'+30 minutes')<=datetime('now'))
      OR (event_key LIKE 'invite:%' AND datetime(created_at,'+24 hours')<=datetime('now'))
      OR (event_key LIKE 'client-action-reminder:%' AND NOT EXISTS (
        SELECT 1 FROM memberships m JOIN app_users u ON u.id=m.user_id AND u.disabled_at IS NULL
        WHERE m.organization_id=json_extract(notification_outbox.payload_json,'$.organizationId')
          AND m.user_id=json_extract(notification_outbox.payload_json,'$.userId')
          AND (
            EXISTS(SELECT 1 FROM onboarding_records o WHERE o.organization_id=m.organization_id
              AND o.status IN ('not_started','in_progress') AND julianday('now')-julianday(o.updated_at)>=3
              AND (m.client_role='owner' OR m.can_submit=1))
            OR EXISTS(SELECT 1 FROM requests r WHERE r.organization_id=m.organization_id
              AND r.status IN ('needs_client_info','waiting_on_client','brief_ready','client_review') AND r.deleted_at IS NULL
              AND julianday('now')-julianday(COALESCE((SELECT e.created_at FROM request_events e
                WHERE e.organization_id=r.organization_id AND e.request_id=r.id AND e.to_status=r.status AND e.client_visible=1
                ORDER BY e.created_at DESC LIMIT 1),r.updated_at))>=3
              AND ((r.status IN ('needs_client_info','waiting_on_client') AND (m.client_role='owner' OR m.can_submit=1))
                OR (r.status IN ('brief_ready','client_review') AND (m.client_role='owner' OR m.can_approve=1))))
          )))
    )
  `).run();
  const rows = await env.DB.prepare(
    "SELECT id,organization_id,delivery_kind,event_key,attempts FROM notification_outbox WHERE (state='pending' OR (state='queued' AND lease_until<?)) AND attempts<8 AND (next_attempt_at IS NULL OR next_attempt_at<=?) ORDER BY created_at LIMIT 20",
  )
    .bind(new Date().toISOString(), new Date().toISOString())
    .all<{
      id: string;
      organization_id: string | null;
      delivery_kind: string;
      event_key: string;
      attempts: number;
    }>();
  for (const r of rows.results) {
    const lease = new Date(Date.now() + 120000).toISOString();
    const now = new Date().toISOString();
    const claim = await env.DB.prepare(
      `UPDATE notification_outbox SET state='queued',lease_until=?,attempts=attempts+1
      WHERE id=? AND attempts=? AND payload_json<>'{}' AND (state='pending' OR (state='queued' AND lease_until<?))
        AND (next_attempt_at IS NULL OR next_attempt_at<=?)
        AND (event_key NOT LIKE 'account:%' OR EXISTS(SELECT 1 FROM account_tokens t
          JOIN app_users u ON u.id=t.user_id AND u.disabled_at IS NULL
          WHERE t.id=substr(event_key,9) AND t.used_at IS NULL AND t.expires_at>?))
      RETURNING payload_json`,
    )
      .bind(lease, r.id, r.attempts, now, now, now)
      .first<{ payload_json: string }>();
    if (!claim) continue;
    try {
      const p = r.event_key.startsWith("account:")
        ? await openAccountMail(env, r.event_key, claim.payload_json)
        : JSON.parse(claim.payload_json);
      if (r.event_key.startsWith("workflow:")) {
        const isBillingEvent = ["invoice_issued", "payment_recorded"].includes(p.workflowEvent);
        const eligible = isBillingEvent
          ? await env.DB.prepare(`SELECT 1 FROM invoices i
              JOIN company_settings s ON s.scope_id=i.organization_id
              WHERE i.organization_id=? AND i.id=? AND i.state='issued'
                AND json_extract(s.details_json,'$.billingEmail')=?
                AND EXISTS (SELECT 1 FROM memberships m JOIN app_users u ON u.id=m.user_id AND u.disabled_at IS NULL
                  WHERE m.organization_id=i.organization_id AND (m.client_role='owner' OR m.can_manage_billing=1))
                ${p.workflowEvent === "payment_recorded" ? "AND EXISTS (SELECT 1 FROM invoice_payments p WHERE p.id=? AND p.invoice_id=i.id)" : ""}`)
              .bind(p.organizationId, p.invoiceId, p.to,
                ...(p.workflowEvent === "payment_recorded" ? [p.paymentId] : []))
              .first()
          : await env.DB.prepare(`WITH context(event_type,organization_id,request_id,task_id,assignment_id,user_id,
              expected_status,expected_version,event_id,decision) AS (
                SELECT ?,?,?,?,?,?,?,?,?,?
              )
              SELECT 1 FROM context c JOIN app_users u ON u.id=c.user_id AND u.disabled_at IS NULL
              LEFT JOIN requests r ON r.organization_id=c.organization_id AND r.id=c.request_id AND r.deleted_at IS NULL
                AND (c.expected_status IS NULL OR r.status=c.expected_status)
                AND (c.expected_version IS NULL OR r.version=c.expected_version)
              WHERE
                (c.event_type='permission_changed' AND (
                  EXISTS (SELECT 1 FROM memberships m WHERE m.organization_id=c.organization_id
                    AND m.user_id=c.user_id AND m.client_role='owner')
                  OR EXISTS (SELECT 1 FROM app_users admin WHERE admin.id=c.user_id
                    AND admin.global_role IN ('admin','super_admin') AND admin.disabled_at IS NULL)))
                OR (c.event_type='request_submitted' AND EXISTS (SELECT 1 FROM pm_assignments p
                  WHERE p.organization_id=c.organization_id AND p.pm_user_id=c.user_id
                    AND p.assignment_role='primary' AND p.ends_at IS NULL))
                OR (c.event_type='client_info_requested' AND EXISTS (SELECT 1 FROM memberships m
                  WHERE m.organization_id=c.organization_id AND m.user_id=c.user_id
                    AND (m.client_role='owner' OR m.can_submit=1)))
                OR (c.event_type IN ('brief_ready','deliverable_shared') AND EXISTS (SELECT 1 FROM memberships m
                  WHERE m.organization_id=c.organization_id AND m.user_id=c.user_id
                    AND (m.client_role='owner' OR m.can_approve=1)))
                OR (c.event_type='client_decision' AND EXISTS (SELECT 1 FROM approvals a
                  WHERE a.id=c.event_id AND a.organization_id=c.organization_id AND a.request_id=c.request_id
                    AND a.state=c.decision) AND (
                  EXISTS (SELECT 1 FROM pm_assignments p WHERE p.organization_id=c.organization_id
                    AND p.pm_user_id=c.user_id AND p.ends_at IS NULL)
                  OR EXISTS (SELECT 1 FROM task_assignments a JOIN specialist_tasks t
                    ON t.organization_id=a.organization_id AND t.id=a.task_id
                    WHERE a.organization_id=c.organization_id AND t.request_id=c.request_id
                      AND a.specialist_user_id=c.user_id AND a.ended_at IS NULL)))
                OR (c.event_type='task_assigned' AND EXISTS (SELECT 1 FROM task_assignments a
                  JOIN specialist_tasks t ON t.organization_id=a.organization_id AND t.id=a.task_id
                  WHERE a.organization_id=c.organization_id AND a.id=c.assignment_id
                    AND a.task_id=c.task_id AND t.request_id=c.request_id
                    AND a.specialist_user_id=c.user_id AND a.ended_at IS NULL))
                OR (c.event_type='task_returned' AND EXISTS (SELECT 1 FROM task_assignments a
                  JOIN specialist_tasks t ON t.organization_id=a.organization_id AND t.id=a.task_id
                  WHERE a.organization_id=c.organization_id AND t.request_id=c.request_id
                    AND t.status='in_progress' AND a.specialist_user_id=c.user_id AND a.ended_at IS NULL))
                OR (c.event_type='task_blocked' AND EXISTS (SELECT 1 FROM pm_assignments p
                  JOIN specialist_tasks t ON t.organization_id=p.organization_id AND t.request_id=c.request_id
                  WHERE p.organization_id=c.organization_id AND p.pm_user_id=c.user_id
                    AND p.assignment_role='primary' AND p.ends_at IS NULL
                    AND t.id=c.task_id AND t.status='blocked' AND t.mutation_id=c.event_id))
                OR (c.event_type='request_delivered' AND EXISTS (SELECT 1 FROM memberships m
                  WHERE m.organization_id=c.organization_id AND m.user_id=c.user_id))`)
              .bind(
                p.workflowEvent,
                p.organizationId,
                p.requestId,
                p.taskId ?? null,
                p.taskAssignmentId ?? null,
                p.userId,
                p.expectedStatus ?? null,
                p.expectedVersion ?? null,
                p.eventId,
                p.decision ?? null,
              )
              .first();
        const expectedPath = isBillingEvent
          ? `/app/clients/${p.organizationId}/invoices/${p.invoiceId}`
          : p.workflowEvent === "permission_changed"
            ? `/app/clients/${p.organizationId}/overview`
            : `/app/clients/${p.organizationId}/requests/${p.requestId}`;
        if (!eligible || p.path !== expectedPath) {
          await env.DB.prepare(`UPDATE notification_outbox SET state='skipped',payload_json='{}',
            last_error='recipient_no_longer_authorized',lease_until=NULL WHERE id=? AND lease_until=?`)
            .bind(r.id, lease)
            .run();
          continue;
        }
        p.text = `${p.text}\n\n${appUrl(env)}${expectedPath}`;
      }
      let messageId = "local-preview";
      if (env.APP_MODE !== "development") {
        if (r.delivery_kind === "email") {
          if (!env.EMAIL || !env.EMAIL_FROM)
            throw new Error("email_not_configured");
          const attachments = [];
          if (p.invoiceId) {
            const invoice = await env.DB.prepare(
              "SELECT * FROM invoices WHERE id=? AND state='issued'",
            )
              .bind(p.invoiceId)
              .first<Record<string, unknown>>();
            if (!invoice) throw new Error("invoice_no_longer_issued");
            attachments.push({
              filename: `${invoice.number}.pdf`,
              content: (await invoicePdf(invoice, env)).buffer as ArrayBuffer,
              type: "application/pdf",
              disposition: "attachment",
            });
          }
          const sent = await env.EMAIL.send({
            from: env.EMAIL_FROM,
            to: p.to,
            subject: p.subject,
            text: p.text,
            attachments,
          });
          messageId = sent.messageId;
        } else {
          if (!env.SLACK_BOT_TOKEN) throw new Error("slack_not_configured");
          const res = await fetch("https://slack.com/api/chat.postMessage", {
            method: "POST",
            headers: {
              Authorization: `Bearer ${env.SLACK_BOT_TOKEN}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              channel: p.channel,
              text: p.text,
              client_msg_id: r.id,
            }),
          });
          const reply = (await res.json()) as {
            ok: boolean;
            ts: string;
            error: string;
          };
          if (!reply.ok) throw new Error(reply.error);
          messageId = reply.ts;
        }
      }
      await env.DB.prepare(
        "INSERT OR IGNORE INTO delivery_attempts(id,outbox_id,provider,idempotency_key,outcome,response_code) VALUES(?,?,?,?,'sent',200)",
      )
        .bind(newId(), r.id, r.delivery_kind, `${r.id}:${r.attempts + 1}`)
        .run();
      await env.DB.prepare(
        "UPDATE notification_outbox SET state='sent',provider_message_id=?,last_error=NULL,lease_until=NULL,payload_json=CASE WHEN ? THEN '{}' ELSE payload_json END WHERE id=? AND lease_until=?",
      )
        .bind(messageId, env.APP_MODE !== "development" && /^(account|reset|invite):/.test(r.event_key) ? 1 : 0, r.id, lease)
        .run();
    } catch (error) {
      hadFailure = true;
      const reason = error instanceof Error && knownDeliveryErrors.has(error.message) ? error.message : "delivery_failed";
      await env.DB.prepare(
        "INSERT OR IGNORE INTO delivery_attempts(id,outbox_id,provider,idempotency_key,outcome,error_message) VALUES(?,?,?,?,'failed',?)",
      )
        .bind(
          newId(),
          r.id,
          r.delivery_kind,
          `${r.id}:${r.attempts + 1}`,
          reason,
        )
        .run();
      await env.DB.prepare(
        "UPDATE notification_outbox SET state=?,last_error=?,next_attempt_at=?,lease_until=NULL WHERE id=? AND lease_until=?",
      )
        .bind(
          r.attempts >= 7 ? "failed" : "pending",
          reason,
          new Date(
            Date.now() + Math.min(3600000, 60000 * 2 ** r.attempts),
          ).toISOString(),
          r.id,
          lease,
        )
        .run();
    }
  }
  return hadFailure ? "needs_attention" : "succeeded";
}
export function routeStudio(app: Hono<AppEnv>) {
  app.route("/", router);
}
