import { createExecutionContext } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import worker from "../worker/index";
import { newId, sessionCookie, sha256 } from "../worker/security";

it("tracks assigned work, isolates client and PM access, and locks submitted and approved weeks", async () => {
  const org = newId(), project = newId(), requestId = newId(), task = newId();
  const admin = newId(), pm = newId(), otherPm = newId(), specialist = newId(), client = newId();
  await env.DB.batch([
    ...([[admin, "admin"], [pm, "pm"], [otherPm, "pm"], [specialist, "specialist"], [client, "client"]] as const)
      .map(([user, role]) => env.DB.prepare("INSERT INTO app_users (id,email,display_name,global_role) VALUES (?,?,?,?)")
        .bind(user, user + "@example.test", role, role)),
    env.DB.prepare("INSERT INTO organizations (id,name,status) VALUES (?, 'Time test', 'active')").bind(org),
    env.DB.prepare("INSERT INTO projects (id,organization_id,name,created_by) VALUES (?,?,'Test',?)").bind(project, org, admin),
    env.DB.prepare("INSERT INTO requests (id,organization_id,project_id,title,status,created_by,updated_by) VALUES (?,?,?,'Test','queued',?,?)")
      .bind(requestId, org, project, admin, admin),
    env.DB.prepare("INSERT INTO specialist_tasks (id,organization_id,request_id,title,created_by) VALUES (?,?,?,'Design',?)")
      .bind(task, org, requestId, admin),
    env.DB.prepare("INSERT INTO pm_assignments (id,organization_id,pm_user_id,assignment_role,assigned_by,reason) VALUES (?,?,?,'primary',?,'Test')")
      .bind(newId(), org, pm, admin),
    env.DB.prepare("INSERT INTO task_assignments (id,organization_id,task_id,specialist_user_id,assigned_by) VALUES (?,?,?,?,?)")
      .bind(newId(), org, task, specialist, admin),
  ]);
  const sessions = new Map<string, string>();
  for (const user of [admin, pm, otherPm, specialist, client]) {
    const token = newId();
    await env.DB.prepare(`INSERT INTO auth_sessions (id,user_id,token_hash,expires_at)
      VALUES (?,?,?,strftime('%Y-%m-%dT%H:%M:%fZ','now','+12 hours'))`).bind(newId(), user, await sha256(token)).run();
    sessions.set(user, sessionCookie(token, "test", env.SESSION_COOKIE_STEM).split(";", 1)[0]);
  }
  const call = async (user: string, path = "", method = "GET", body?: unknown): Promise<{
    status: number;
    entry?: { id: string };
    sheet?: { id: string };
  }> => {
    const response = await worker.fetch(new Request("https://zellink.test/api/time" + path, {
      method,
      headers: { Cookie: sessions.get(user)!, "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    }), env, createExecutionContext());
    return { status: response.status, ...await response.json<{ entry?: { id: string }; sheet?: { id: string } }>() };
  };
  const today = new Date();
  const workDate = today.toISOString().slice(0, 10);
  today.setUTCDate(today.getUTCDate() - (today.getUTCDay() + 6) % 7);
  const week = today.toISOString().slice(0, 10);
  const assignment = { organizationId: org, taskId: task };
  expect(await call(client)).toMatchObject({ status: 403 });
  expect(await call(otherPm, "/entries", "POST", { ...assignment, workDate, minutes: 60 })).toMatchObject({ status: 404 });

  const starts = await Promise.all([
    call(specialist, "/start", "POST", assignment),
    call(specialist, "/start", "POST", assignment),
  ]);
  expect(starts.map(({ status }) => status).sort()).toEqual([201, 409]);
  const timer = starts.find(({ status }) => status === 201)!.entry!.id;
  const manual = await call(specialist, "/entries", "POST", { ...assignment, workDate, minutes: 60 });
  expect(manual).toMatchObject({ status: 201, entry: { minutes: 60, task_title: "Design" } });
  const submit = () => call(specialist, "/sheets", "POST", { organizationId: org, week });
  expect(await submit()).toMatchObject({ status: 409 });
  await env.DB.prepare("UPDATE task_assignments SET ended_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE task_id=? AND specialist_user_id=?")
    .bind(task, specialist).run();
  expect(await call(specialist)).toMatchObject({ status: 200, entries: [], sheets: [], tasks: [], running: { id: timer, task_title: "Unavailable task" } });
  expect(await call(specialist, "/entries/" + manual.entry!.id, "PATCH", { workDate, minutes: 45 })).toMatchObject({ status: 404 });
  expect(await submit()).toMatchObject({ status: 409 });
  const stoppedWithoutAccess = await call(specialist, "/stop", "POST", { entryId: timer });
  expect(stoppedWithoutAccess).toMatchObject({ status: 200, entry: { minutes: 1 } });
  expect(stoppedWithoutAccess.entry).not.toHaveProperty("task_title");
  await env.DB.prepare("UPDATE task_assignments SET ended_at=NULL WHERE task_id=? AND specialist_user_id=?").bind(task, specialist).run();
  const accessibleTimer = await call(specialist, "/start", "POST", assignment);
  const stoppedWithAccess = await call(specialist, "/stop", "POST", { entryId: accessibleTimer.entry!.id });
  expect(stoppedWithAccess).toMatchObject({ status: 200, entry: { task_title: "Design", organization_id: org, note: "" } });
  const submitted = await submit();
  expect(submitted).toMatchObject({ status: 201, sheet: { status: "submitted", version: 1 } });
  const sheetPath = "/sheets/" + submitted.sheet!.id;
  const entryPath = "/entries/" + manual.entry!.id;
  expect(await call(specialist, entryPath, "PATCH", { workDate, minutes: 45 })).toMatchObject({ status: 409, error: "timesheet_locked" });
  expect(await call(specialist, "/entries", "POST", { ...assignment, workDate, minutes: 10 })).toMatchObject({ status: 409, error: "timesheet_locked" });
  expect(await call(otherPm)).toMatchObject({ status: 200, entries: [], sheets: [] });
  expect(await call(otherPm, sheetPath, "PATCH", { decision: "approved", expectedVersion: 1 })).toMatchObject({ status: 404 });
  expect(await call(pm)).toMatchObject({ status: 200, entries: [], sheets: [{ minutes: 62 }] });
  expect(await call(pm, sheetPath, "PATCH", { decision: "returned", expectedVersion: 1, note: "Check duration" }))
    .toMatchObject({ status: 200, sheet: { status: "returned", version: 2 } });
  expect(await call(specialist, entryPath, "PATCH", { workDate, minutes: 45 })).toMatchObject({ status: 200, entry: { minutes: 45 } });
  expect(await submit()).toMatchObject({ status: 201, sheet: { version: 3 } });
  expect(await call(pm, sheetPath, "PATCH", { decision: "approved", expectedVersion: 1 })).toMatchObject({ status: 409 });
  expect(await call(pm, sheetPath, "PATCH", { decision: "approved", expectedVersion: 3 }))
    .toMatchObject({ status: 200, sheet: { status: "approved", version: 4 } });
  expect(await call(specialist, entryPath, "DELETE")).toMatchObject({ status: 409, error: "timesheet_locked" });
  await env.DB.prepare("UPDATE task_assignments SET ended_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE task_id=? AND specialist_user_id=?")
    .bind(task, specialist).run();
  expect(await call(specialist)).toMatchObject({ status: 200, entries: [], sheets: [], tasks: [] });
  expect(await call(specialist, entryPath, "DELETE")).toMatchObject({ status: 404 });
  expect(await call(pm)).toMatchObject({ status: 200, sheets: [{ status: "approved" }] });
});
