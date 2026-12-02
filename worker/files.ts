import { Hono, type Context } from "hono";
import { canAccessOrganization, canAccessRequest as requestAccessible, organizationRole } from "./authorization";
import { newId } from "./security";
import type { AppEnv } from "./types";

const router = new Hono<AppEnv>();
const safeLogoTypes = new Set(["image/jpeg", "image/png", "image/webp"]);
const extensionsByType: Record<string, string[]> = {
  "image/jpeg": [".jpg", ".jpeg"],
  "image/png": [".png"],
  "image/webp": [".webp"],
  "image/gif": [".gif"],
  "application/pdf": [".pdf"],
  "text/plain": [".txt"],
  "text/csv": [".csv"],
  "application/zip": [".zip"],
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": [".docx"],
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": [".pptx"],
};

export const allowedTypes = new Set(Object.keys(extensionsByType));
export const DEFAULT_MAX_UPLOAD = 20 * 1024 * 1024;
export const DEFAULT_MAX_FILES_PER_RECORD = 10;
const MAX_CONFIGURED_FILE_COUNT = 50;

router.get("/api/orgs/:organizationId/logo", async (c) => {
  const actor = c.get("actor");
  const organizationId = c.req.param("organizationId");
  if (!actor) return c.json({ error: "unauthorized" }, 401);
  if (!(await canAccessOrganization(c.env, actor, organizationId))) return c.json({ error: "not_found" }, 404);
  const logo = await c.env.DB.prepare(`SELECT a.object_key,a.media_type
    FROM organization_branding b JOIN onboarding_assets a
      ON a.id=b.active_logo_asset_id AND a.organization_id=b.organization_id
    WHERE b.organization_id=? AND a.asset_type='brand_logo' AND a.scan_state='clean' AND a.deleted_at IS NULL`)
    .bind(organizationId).first<{ object_key: string; media_type: string }>();
  if (!logo) return c.json({ error: "not_found" }, 404);
  const object = await c.env.FILES.get(logo.object_key);
  if (!object) return c.json({ error: "not_found" }, 404);
  return new Response(object.body, { headers: {
    "Content-Type": safeLogoTypes.has(logo.media_type) ? logo.media_type : "application/octet-stream",
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'; sandbox; frame-ancestors 'none'",
    "Content-Disposition": "inline; filename=client-logo",
  } });
});

router.get("/api/admin/orgs/:organizationId/logo", async (c) => {
  const actor = c.get("actor");
  const organizationId = c.req.param("organizationId");
  if (!actor) return c.json({ error: "unauthorized" }, 401);
  if (!isAdmin(actor)) return c.json({ error: "forbidden" }, 403);
  const row = await c.env.DB.prepare(`SELECT active.id AS active_id,
      (SELECT latest.malware_scan_skipped FROM onboarding_assets latest WHERE latest.organization_id=o.id
        AND latest.asset_type='brand_logo' AND latest.deleted_at IS NULL ORDER BY latest.created_at DESC LIMIT 1) AS malware_scan_skipped
    FROM organizations o LEFT JOIN organization_branding b ON b.organization_id=o.id
    LEFT JOIN onboarding_assets active ON active.id=b.active_logo_asset_id AND active.scan_state='clean'
    WHERE o.id=?`).bind(organizationId).first<{ active_id: string | null; malware_scan_skipped: number | null }>();
  if (!row) return c.json({ error: "not_found" }, 404);
  return c.json({ logoUrl: row.active_id ? `/api/orgs/${organizationId}/logo?v=${row.active_id}` : null,
    malwareScanSkipped: Boolean(row.malware_scan_skipped) });
});

router.post("/api/admin/orgs/:organizationId/logo", async (c) => {
  const actor = c.get("actor");
  const organizationId = c.req.param("organizationId");
  if (!actor) return c.json({ error: "unauthorized" }, 401);
  if (!isAdmin(actor)) return c.json({ error: "forbidden" }, 403);
  if (c.env.FILE_UPLOADS_ENABLED === "false") return c.json({ error: "file_uploads_disabled" }, 503);
  const onboarding = await c.env.DB.prepare("SELECT id FROM onboarding_records WHERE organization_id=?")
    .bind(organizationId).first<{ id: string }>();
  if (!onboarding) return c.json({ error: "not_found" }, 404);
  const form = await c.req.formData().catch(() => null);
  const files = form?.getAll("file") ?? [];
  if (files.length !== 1 || !(files[0] instanceof File)) return c.json({ error: "file_required" }, 400);
  const file = files[0];
  const validationError = validateUploadedFile(file, 2 * 1024 * 1024, safeLogoTypes);
  if (validationError) return uploadError(c, validationError, 2 * 1024 * 1024);
  if (!(await validateFileSignature(file))) return uploadError(c, "file_signature_mismatch", 2 * 1024 * 1024);

  const fileId = newId();
  const objectKey = `org/${organizationId}/brand/${fileId}`;
  const bytes = await file.arrayBuffer();
  const digest = toHex(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)));
  const originalName = safeFilename(file.name);
  try {
    await c.env.FILES.put(objectKey, bytes, { httpMetadata: { contentType: "application/octet-stream" }, customMetadata: { organizationId, assetType: "brand_logo", fileId } });
  } catch {
    return c.json({ error: "upload_storage_unavailable" }, 503);
  }
  try {
    await c.env.DB.batch([
      c.env.DB.prepare(`INSERT INTO onboarding_assets
        (id,organization_id,onboarding_id,uploader_user_id,object_key,original_name,media_type,byte_size,sha256,scan_state,asset_type,malware_scan_skipped)
        VALUES(?,?,?,?,?,?,?,?,?,'clean','brand_logo',1)`)
        .bind(fileId, organizationId, onboarding.id, actor.id, objectKey, originalName, file.type.toLowerCase(), file.size, digest),
      c.env.DB.prepare(`INSERT INTO organization_branding(organization_id,active_logo_asset_id,pending_logo_asset_id,updated_by)
        VALUES(?,?,NULL,?) ON CONFLICT(organization_id) DO UPDATE SET active_logo_asset_id=excluded.active_logo_asset_id,
        pending_logo_asset_id=NULL,updated_by=excluded.updated_by,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')`)
        .bind(organizationId, fileId, actor.id),
      c.env.DB.prepare(`INSERT INTO audit_events(id,actor_user_id,organization_id,action,subject_type,subject_id,reason,after_json)
        VALUES(?,?,?,'client_logo_uploaded','brand_asset',?,'Logo accepted after type and size validation without malware scanning',
          json_object('malware_scan_skipped',1,'byte_size',?))`)
        .bind(newId(), actor.id, organizationId, fileId, file.size),
    ]);
  } catch {
    await c.env.FILES.delete(objectKey).catch(() => undefined);
    return c.json({ error: "logo_record_creation_failed" }, 409);
  }
  return c.json({ logo: { malwareScanSkipped: true } }, 201);
});

router.delete("/api/admin/orgs/:organizationId/logo", async (c) => {
  const actor = c.get("actor");
  const organizationId = c.req.param("organizationId");
  if (!actor) return c.json({ error: "unauthorized" }, 401);
  if (!isAdmin(actor)) return c.json({ error: "forbidden" }, 403);
  const result = await c.env.DB.prepare(`UPDATE organization_branding SET active_logo_asset_id=NULL,pending_logo_asset_id=NULL,
    updated_by=?,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE organization_id=?`)
    .bind(actor.id, organizationId).run();
  if (result.meta.changes !== 1) return c.json({ error: "not_found" }, 404);
  await c.env.DB.prepare(`INSERT INTO audit_events(id,actor_user_id,organization_id,action,subject_type,subject_id,reason)
    VALUES(?,?,?,'client_logo_removed','brand_asset',?,'Client logo removed by admin')`)
    .bind(newId(), actor.id, organizationId, organizationId).run();
  return c.json({ ok: true });
});

router.get("/api/orgs/:organizationId/requests/:requestId/files", async (c) => {
  const actor = c.get("actor");
  if (!actor) return c.json({ error: "unauthorized" }, 401);
  const organizationId = c.req.param("organizationId");
  const requestId = c.req.param("requestId");
  const role = await organizationRole(c.env, actor, organizationId);
  if (!role || !(await requestAccessible(c.env, actor.id, organizationId, requestId, role))) return c.json({ error: "not_found" }, 404);
  const client = role === "client_owner" || role === "client_member";
  const rows = await c.env.DB.prepare(`SELECT f.id, f.organization_id, f.request_id, f.uploader_user_id, f.original_name,
      f.media_type, f.byte_size, f.scan_state, f.malware_scan_skipped, f.client_visible, f.created_at, u.display_name AS uploader_name
    FROM file_versions f JOIN app_users u ON u.id = f.uploader_user_id
    WHERE f.organization_id = ? AND f.request_id = ? AND f.deleted_at IS NULL
      ${client ? "AND f.client_visible = 1 AND f.scan_state = 'clean'" : ""}
    ORDER BY f.created_at DESC`).bind(organizationId, requestId).all();
  return c.json({ files: rows.results });
});

router.post("/api/orgs/:organizationId/requests/:requestId/files", async (c) => {
  const actor = c.get("actor");
  if (!actor) return c.json({ error: "unauthorized" }, 401);
  const organizationId = c.req.param("organizationId");
  const requestId = c.req.param("requestId");
  const role = await organizationRole(c.env, actor, organizationId);
  if (!role || !(await requestAccessible(c.env, actor.id, organizationId, requestId, role))) return c.json({ error: "not_found" }, 404);
  if (role === "client_member") {
    const permission = await c.env.DB.prepare("SELECT can_submit FROM memberships WHERE organization_id=? AND user_id=?")
      .bind(organizationId, actor.id).first<{ can_submit: number }>();
    if (permission?.can_submit !== 1) return c.json({ error: "request_permission_required" }, 403);
  }
  const request = await c.env.DB.prepare("SELECT status FROM requests WHERE organization_id=? AND id=? AND deleted_at IS NULL")
    .bind(organizationId, requestId).first<{ status: string }>();
  if (!request) return c.json({ error: "not_found" }, 404);
  if (c.env.FILE_UPLOADS_ENABLED === "false") return c.json({ error: "file_uploads_disabled" }, 503);
  const maxFiles = maxFilesPerRecord(c.env.MAX_FILES_PER_RECORD);
  const count = await c.env.DB.prepare("SELECT COUNT(*) AS total FROM file_versions WHERE organization_id=? AND request_id=? AND deleted_at IS NULL")
    .bind(organizationId, requestId).first<{ total: number }>();
  if ((count?.total ?? 0) >= maxFiles) return c.json({ error: "file_count_limit_reached", maxFiles }, 409);
  const form = await c.req.formData().catch(() => null);
  const files = form?.getAll("file") ?? [];
  if (files.length !== 1 || !(files[0] instanceof File)) return c.json({ error: "file_required" }, 400);
  const file = files[0];
  const maxUpload = configuredMaxUpload(c.env.MAX_UPLOAD_BYTES);
  const validationError = validateUploadedFile(file, maxUpload, allowedTypes);
  if (validationError) return uploadError(c, validationError, maxUpload);
  if (!(await validateFileSignature(file))) return uploadError(c, "file_signature_mismatch", maxUpload);

  const fileId = newId();
  const objectKey = `org/${organizationId}/request/${requestId}/${fileId}`;
  const originalName = safeFilename(file.name);
  const bytes = await file.arrayBuffer();
  const digest = toHex(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)));
  try {
    await c.env.FILES.put(objectKey, bytes, { httpMetadata: { contentType: "application/octet-stream" }, customMetadata: { organizationId, fileId } });
  } catch {
    return c.json({ error: "upload_storage_unavailable" }, 503);
  }
  try {
    const results = await c.env.DB.batch([
      c.env.DB.prepare(`INSERT INTO file_versions
        (id,organization_id,request_id,uploader_user_id,object_key,original_name,media_type,byte_size,sha256,scan_state,malware_scan_skipped,client_visible)
        SELECT ?,?,?,?,?,?,?,?,?,'clean',1,?
        WHERE (SELECT COUNT(*) FROM file_versions WHERE organization_id=? AND request_id=? AND deleted_at IS NULL) < ?`)
        .bind(fileId, organizationId, requestId, actor.id, objectKey, originalName, file.type.toLowerCase(), file.size, digest,
          role === "client_owner" || role === "client_member" ? 1 : 0, organizationId, requestId, maxFiles),
      c.env.DB.prepare(`INSERT INTO audit_events(id,actor_user_id,organization_id,action,subject_type,subject_id,reason,after_json,request_id)
        SELECT ?,?,?,'file_uploaded','file',?,'Upload accepted after file validation without malware scanning',json_object('malware_scan_skipped',1,'byte_size',?),?
        WHERE EXISTS(SELECT 1 FROM file_versions WHERE organization_id=? AND id=?)`)
        .bind(newId(), actor.id, organizationId, fileId, file.size, requestId, organizationId, fileId),
    ]);
    if (results[0]?.meta.changes !== 1) {
      await c.env.FILES.delete(objectKey).catch(() => undefined);
      return c.json({ error: "file_count_limit_reached", maxFiles }, 409);
    }
  } catch {
    await c.env.FILES.delete(objectKey).catch(() => undefined);
    return c.json({ error: "file_record_creation_failed" }, 409);
  }
  const clientVisible = role === "client_owner" || role === "client_member";
  return c.json({ file: { id: fileId, name: originalName, byteSize: file.size, mediaType: file.type.toLowerCase(), scanState: "clean", malwareScanSkipped: true, clientVisible } }, 201);
});

router.patch("/api/orgs/:organizationId/files/:fileId/visibility", async (c) => {
  const actor = c.get("actor");
  if (!actor) return c.json({ error: "unauthorized" }, 401);
  const organizationId = c.req.param("organizationId");
  const fileId = c.req.param("fileId");
  const role = await organizationRole(c.env, actor, organizationId);
  if (!role || !(role === "pm" || role === "admin" || role === "super_admin")) return c.json({ error: "forbidden" }, 403);
  const body = await c.req.json().catch(() => undefined) as { clientVisible?: unknown } | undefined;
  if (typeof body?.clientVisible !== "boolean") return c.json({ error: "invalid_visibility" }, 400);
  const file = await c.env.DB.prepare("SELECT request_id,client_visible FROM file_versions WHERE organization_id=? AND id=? AND deleted_at IS NULL")
    .bind(organizationId, fileId).first<{ request_id: string; client_visible: number }>();
  if (!file || !(await requestAccessible(c.env, actor.id, organizationId, file.request_id, role))) return c.json({ error: "not_found" }, 404);
  await c.env.DB.batch([
    c.env.DB.prepare("UPDATE file_versions SET client_visible=? WHERE organization_id=? AND id=? AND scan_state='clean'")
      .bind(body.clientVisible ? 1 : 0, organizationId, fileId),
    c.env.DB.prepare(`INSERT INTO audit_events(id,actor_user_id,organization_id,action,subject_type,subject_id,reason,before_json,after_json,request_id)
      VALUES(?,?,?,'file_visibility_changed','file',?,?,json_object('client_visible',?),json_object('client_visible',?),?)`)
      .bind(newId(), actor.id, organizationId, fileId, body.clientVisible ? "File shared with client" : "File hidden from client", file.client_visible, body.clientVisible ? 1 : 0, file.request_id),
  ]);
  return c.json({ fileId, clientVisible: body.clientVisible });
});

router.get("/api/orgs/:organizationId/files/:fileId/download", async (c) => {
  const actor = c.get("actor");
  if (!actor) return c.json({ error: "unauthorized" }, 401);
  const organizationId = c.req.param("organizationId");
  const fileId = c.req.param("fileId");
  const role = await organizationRole(c.env, actor, organizationId);
  if (!role) return c.json({ error: "not_found" }, 404);
  const file = await c.env.DB.prepare(`SELECT f.request_id,f.object_key,f.original_name,f.scan_state,f.client_visible
    FROM file_versions f WHERE f.organization_id=? AND f.id=? AND f.deleted_at IS NULL`)
    .bind(organizationId, fileId).first<{ request_id: string; object_key: string; original_name: string; scan_state: string; client_visible: number }>();
  if (!file || file.scan_state !== "clean" || ((role === "client_owner" || role === "client_member") && file.client_visible !== 1)) return c.json({ error: "not_found" }, 404);
  if (!(await requestAccessible(c.env, actor.id, organizationId, file.request_id, role))) return c.json({ error: "not_found" }, 404);
  const object = await c.env.FILES.get(file.object_key);
  if (!object) return c.json({ error: "file_not_found" }, 404);
  return new Response(object.body, { status: 200, headers: new Headers({
    "Content-Type": "application/octet-stream",
    "Content-Disposition": `attachment; filename="download"; filename*=UTF-8''${encodeURIComponent(file.original_name)}`,
    "Content-Length": String(object.size),
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "sandbox",
  }) });
});

export function routeFiles(app: Hono<AppEnv>): void {
  app.route("/", router);
}

export function maxFilesPerRecord(value?: string): number {
  return Math.min(parsePositiveInteger(value) ?? DEFAULT_MAX_FILES_PER_RECORD, MAX_CONFIGURED_FILE_COUNT);
}

export function configuredMaxUpload(value?: string): number {
  return Math.min(parsePositiveInteger(value) ?? DEFAULT_MAX_UPLOAD, 50 * 1024 * 1024);
}

export function validateUploadedFile(file: File, maxBytes: number, types: Set<string> = allowedTypes): string | null {
  if (file.size < 1 || file.size > maxBytes) return "upload_size_not_allowed";
  const mediaType = file.type.trim().toLowerCase();
  if (!types.has(mediaType) || !extensionsByType[mediaType]) return "file_type_not_allowed";
  const filename = file.name.normalize("NFC").toLowerCase();
  const extension = filename.includes(".") ? filename.slice(filename.lastIndexOf(".")) : "";
  if (!extensionsByType[mediaType].includes(extension)) return "file_extension_not_allowed";
  return null;
}

export async function validateFileSignature(file: File): Promise<boolean> {
  const mediaType = file.type.trim().toLowerCase();
  return hasExpectedSignature(mediaType, new Uint8Array(await file.slice(0, 16).arrayBuffer()));
}

export function safeFilename(value: string): string {
  const normalized = value.normalize("NFC").replace(/[\u0000-\u001f\u007f]/gu, "").replace(/[\\/:]/gu, "_").trim();
  return (normalized || "file").slice(0, 255);
}

export function parsePositiveInteger(value?: string): number | null {
  if (!value || !/^\d+$/u.test(value)) return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

export function hasExpectedSignature(mediaType: string, bytes: Uint8Array): boolean {
  const starts = (...values: number[]) => values.every((value, index) => bytes[index] === value);
  if (mediaType === "image/jpeg") return starts(0xff, 0xd8, 0xff);
  if (mediaType === "image/png") return starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);
  if (mediaType === "image/gif") return starts(0x47, 0x49, 0x46, 0x38) && (bytes[4] === 0x37 || bytes[4] === 0x39) && bytes[5] === 0x61;
  if (mediaType === "image/webp") return starts(0x52, 0x49, 0x46, 0x46) && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50;
  if (mediaType === "application/pdf") return starts(0x25, 0x50, 0x44, 0x46, 0x2d);
  if (mediaType === "application/zip" || mediaType.includes("openxmlformats")) return starts(0x50, 0x4b, 0x03, 0x04);
  if (mediaType === "text/plain" || mediaType === "text/csv") return !bytes.includes(0);
  return false;
}

export function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function uploadError(c: Context<AppEnv>, error: string, maxBytes: number): Response {
  if (error === "upload_size_not_allowed") return c.json({ error, maxBytes }, 413);
  if (error === "file_type_not_allowed" || error === "file_extension_not_allowed" || error === "file_signature_mismatch") return c.json({ error }, 415);
  return c.json({ error }, 400);
}

function isAdmin(actor: AppEnv["Variables"]["actor"]): boolean {
  return actor?.globalRole === "admin" || actor?.globalRole === "super_admin";
}
