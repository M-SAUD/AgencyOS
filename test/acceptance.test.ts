import {
  createExecutionContext,
  waitOnExecutionContext,
} from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";
import worker from "../worker/index";
import { hashPassword, newId, sessionCookie, sha256 } from "../worker/security";
import { deliverBrowserPush } from "../worker/web-push";
import { issueAccountToken, studioScheduled } from "../worker/studio";

type Fixture = {
  organizationId: string;
  projectId: string;
  adminId: string;
  pmId: string;
  teamId: string;
  ownerId: string;
};

async function createOrganization(
  options: {
    plan?: "foundation" | "growth" | "scale";
    subscriptionState?: "active" | "paused";
    onboardingStatus?: "complete" | "in_progress";
  } = {},
): Promise<Fixture> {
  const organizationId = newId();
  const adminId = newId();
  const pmId = newId();
  const ownerId = newId();
  const teamId = newId();
  const projectId = newId();
  const onboardingId = newId();
  const assignmentId = newId();
  const plan = options.plan ?? "foundation";

  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO app_users (id, email, display_name, global_role) VALUES (?, ?, 'Test Admin', 'admin')`,
    ).bind(adminId, `${adminId}@test.invalid`),
    env.DB.prepare(
      `INSERT INTO app_users (id, email, display_name, global_role) VALUES (?, ?, 'Test PM', 'pm')`,
    ).bind(pmId, `${pmId}@test.invalid`),
    env.DB.prepare(
      `INSERT INTO app_users (id, email, display_name, global_role) VALUES (?, ?, 'Test Owner', 'client')`,
    ).bind(ownerId, `${ownerId}@test.invalid`),
    env.DB.prepare(
      `INSERT INTO organizations (id, name, status) VALUES (?, 'Test tenant', 'active')`,
    ).bind(organizationId),
    env.DB.prepare(
      `INSERT INTO memberships (organization_id, user_id, client_role, can_submit, can_approve, can_manage_members, invited_by)
      VALUES (?, ?, 'owner', 1, 1, 1, ?)`,
    ).bind(organizationId, ownerId, adminId),
    env.DB.prepare(
      `INSERT INTO pm_assignments (id, organization_id, pm_user_id, assignment_role, assigned_by, reason)
      VALUES (?, ?, ?, 'primary', ?, 'Acceptance fixture')`,
    ).bind(assignmentId, organizationId, pmId, adminId),
    env.DB.prepare(
      `INSERT INTO studio_teams (id, name, pm_user_id, mutation_token, created_by)
      VALUES (?, ?, ?, ?, ?)`,
    ).bind(teamId, `Test team ${teamId}`, pmId, newId(), adminId),
    env.DB.prepare(
      `INSERT INTO organization_entitlements (organization_id, plan_id, subscription_state, allow_new_while_paused, allow_release_while_paused, recorded_by, reason)
      VALUES (?, ?, ?, 0, 1, ?, 'Acceptance fixture')`,
    ).bind(
      organizationId,
      plan,
      options.subscriptionState ?? "active",
      adminId,
    ),
    env.DB.prepare(
      `INSERT INTO onboarding_records (id, organization_id, status, checklist_json, created_by)
      VALUES (?, ?, ?, '{"goals":true}', ?)`,
    ).bind(
      onboardingId,
      organizationId,
      options.onboardingStatus ?? "complete",
      ownerId,
    ),
    env.DB.prepare(
      `INSERT INTO projects (id, organization_id, name, created_by) VALUES (?, ?, 'Test project', ?)`,
    ).bind(projectId, organizationId, adminId),
  ]);
  return { organizationId, projectId, adminId, pmId, teamId, ownerId };
}

async function createRequest(
  fixture: Fixture,
  status: string,
  createdBy = fixture.ownerId,
) {
  const requestId = newId();
  await env.DB.prepare(
    `INSERT INTO requests (id, organization_id, project_id, title, status, created_by, updated_by)
    VALUES (?, ?, ?, 'Acceptance request', ?, ?, ?)`,
  )
    .bind(
      requestId,
      fixture.organizationId,
      fixture.projectId,
      status,
      createdBy,
      createdBy,
    )
    .run();
  return requestId;
}

async function expectSqlRejects(operation: Promise<unknown>, pattern: RegExp) {
  await expect(operation).rejects.toThrow(pattern);
}

async function createSession(userId: string) {
  const token = crypto.randomUUID();
  await env.DB.prepare(
    `INSERT INTO auth_sessions (id, user_id, token_hash, expires_at)
    VALUES (?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '+12 hours'))`,
  )
    .bind(newId(), userId, await sha256(token))
    .run();
  return sessionCookie(token, "test", env.SESSION_COOKIE_STEM).split(";", 1)[0]!;
}

async function requestAs(
  cookie: string,
  path: string,
  method = "GET",
  body?: unknown,
) {
  const multipart = body instanceof FormData;
  return worker.fetch(
    new Request(`https://zellink.test${path}`, {
      method,
      headers: {
        Cookie: cookie,
        ...(body && !multipart ? { "Content-Type": "application/json" } : {}),
      },
      ...(body ? { body: multipart ? body : JSON.stringify(body) } : {}),
    }),
    env,
    createExecutionContext(),
  );
}

async function expectStatus(response: Response, status: number) {
  const checkNumber = ((
    expectStatus as typeof expectStatus & { count?: number }
  ).count =
    ((expectStatus as typeof expectStatus & { count?: number }).count ?? 0) +
    1);
  const detail = response.headers.get("Content-Type")?.includes("json")
    ? await response.clone().text()
    : response.statusText;
  expect(response.status, `status check ${checkNumber}: ${detail}`).toBe(
    status,
  );
}

afterEach(async () => {
  await env.DB.prepare(`DELETE FROM auth_sessions`).run();
});

describe("platform acceptance rules", () => {
  it("enforces checklist ownership and keeps other organizations out", async () => {
    const fixture = await createOrganization();
    const other = await createOrganization();
    const [admin, pm, client, outsider] = await Promise.all([
      createSession(fixture.adminId), createSession(fixture.pmId),
      createSession(fixture.ownerId), createSession(other.ownerId),
    ]);
    const path = `/api/orgs/${fixture.organizationId}/checklist`;
    for (const completionOwner of ["client", "studio"] as const) {
      const created = await requestAs(admin, path, "POST", { title: `${completionOwner} setup`, completionOwner });
      await expectStatus(created, 201);
    }
    const list = await requestAs(client, path);
    await expectStatus(list, 200);
    const { checklist } = await list.json() as { checklist: Array<{ id: string; title: string }> };
    const clientItem = checklist.find((item) => item.title === "client setup")!;
    const studioItem = checklist.find((item) => item.title === "studio setup")!;
    const complete = (cookie: string, id: string, value: boolean) => requestAs(cookie, `${path}/${id}/completion`, "PUT", { complete: value });
    await expectStatus(await complete(pm, clientItem.id, true), 403);
    await expectStatus(await complete(client, studioItem.id, true), 403);
    await expectStatus(await complete(outsider, clientItem.id, true), 404);
    await expectStatus(await complete(client, clientItem.id, true), 200);
    await expectStatus(await complete(pm, studioItem.id, true), 200);
    await expectStatus(await complete(client, clientItem.id, false), 200);
    await expectStatus(await complete(pm, studioItem.id, false), 200);

    const memberId = newId();
    await env.DB.batch([
      env.DB.prepare("INSERT INTO app_users (id,email,display_name,global_role) VALUES (?,?,'Second client','client')").bind(memberId, `${memberId}@test.invalid`),
      env.DB.prepare("INSERT INTO memberships (organization_id,user_id,client_role,can_submit,can_approve,can_manage_members,invited_by) VALUES (?,?,'member',0,0,0,?)").bind(fixture.organizationId, memberId, fixture.adminId),
    ]);
    const member = await createSession(memberId);
    await expectStatus(await complete(client, clientItem.id, true), 200);
    const memberView = await requestAs(member, path);
    expect(await memberView.json()).toMatchObject({ checklist: expect.arrayContaining([
      expect.objectContaining({ id: clientItem.id, state: "open", completed_by_me: 0, client_completed_count: 1, total_client_members: 2 }),
    ]) });
    await expectStatus(await complete(member, clientItem.id, true), 200);
    await env.DB.prepare("UPDATE app_users SET disabled_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?").bind(memberId).run();
    const activeOnly = await requestAs(admin, path);
    expect(await activeOnly.json()).toMatchObject({ checklist: expect.arrayContaining([
      expect.objectContaining({ id: clientItem.id, client_completed_count: 1, total_client_members: 1 }),
    ]) });
    await env.DB.prepare("UPDATE app_users SET disabled_at=NULL WHERE id=?").bind(memberId).run();
    const restored = await requestAs(admin, path);
    expect(await restored.json()).toMatchObject({ checklist: expect.arrayContaining([
      expect.objectContaining({ id: clientItem.id, client_completed_count: 2, total_client_members: 2 }),
    ]) });
    await expectStatus(await requestAs(admin, `${path}/${clientItem.id}`, "PATCH", { completionOwner: "studio" }), 200);
    const reassigned = await requestAs(client, path);
    expect(await reassigned.json()).toMatchObject({ checklist: expect.arrayContaining([
      expect.objectContaining({ id: clientItem.id, completion_owner: "studio", state: "open", client_completed_count: 0 }),
    ]) });
    await expectStatus(await complete(client, clientItem.id, true), 403);
    await expectStatus(await complete(pm, clientItem.id, true), 200);
  });
  it("reports scheduled and manual automation separately and keeps provider details private", async () => {
    const fixture = await createOrganization();
    const admin = await createSession(fixture.adminId);
    const client = await createSession(fixture.ownerId);
    const outboxId = newId();
    await env.DB.prepare(
      `INSERT INTO notification_outbox (id,organization_id,event_key,delivery_kind,payload_json)
      VALUES (?,?,?,'email',?)`,
    )
      .bind(
        outboxId,
        fixture.organizationId,
        newId(),
        JSON.stringify({
          to: "test@example.test",
          subject: "Test",
          text: "Test",
        }),
      )
      .run();
    const context = createExecutionContext();
    await worker.scheduled(
      {} as ScheduledController,
      { ...env, FILE_UPLOADS_ENABLED: "false" },
      context,
    );
    await waitOnExecutionContext(context);

    await expectStatus(await requestAs(client, "/api/automation"), 403);
    await expectStatus(
      await requestAs(client, "/api/automation/run", "POST"),
      403,
    );
    const readStatus = async () =>
      (await (await requestAs(admin, "/api/automation")).json()) as {
        jobs: {
          job: string;
          source: string;
          status: string;
          last_succeeded_at: string | null;
        }[];
        deliveries: { id: string; last_error: string | null }[];
      };
    const scheduled = await readStatus();
    expect(scheduled.jobs).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          job: "business",
          source: "scheduled",
          status: "succeeded",
          last_succeeded_at: expect.any(String),
        }),
        expect.objectContaining({
          job: "outbox",
          source: "scheduled",
          status: "needs_attention",
        }),
        expect.objectContaining({
          job: "maintenance",
          source: "scheduled",
          status: "succeeded",
        }),
        expect.objectContaining({
          job: "browser_push",
          source: "scheduled",
          status: "disabled",
        }),
      ]),
    );
    expect(
      scheduled.deliveries.find((row) => row.id === outboxId)?.last_error,
    ).toBe("email_not_configured");
    await env.DB.prepare(
      "UPDATE notification_outbox SET last_error=? WHERE id=?",
    )
      .bind("provider returned a private diagnostic", outboxId)
      .run();
    await expectStatus(
      await requestAs(admin, "/api/automation/run", "POST"),
      200,
    );
    const manual = await readStatus();
    expect(
      manual.deliveries.find((row) => row.id === outboxId)?.last_error,
    ).toBe("delivery_failed");
    expect(manual.jobs.filter(({ source }) => source === "scheduled")).toEqual(
      scheduled.jobs.filter(({ source }) => source === "scheduled"),
    );
    expect(
      manual.jobs
        .filter(({ source }) => source === "manual")
        .map(({ job }) => job)
        .sort(),
    ).toEqual(["business", "outbox"]);
  });

  it("limits recovery requests and redemption attempts before doing token work", async () => {
    const fixture = await createOrganization();
    const preview = { ...env, APP_MODE: "development", TURNSTILE_ENABLED: "false" };
    const call = (path: string, ip: string, body: object) =>
      worker.fetch(
        new Request(`https://zellink.test/api/auth/${path}`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "CF-Connecting-IP": ip,
          },
          body: JSON.stringify(body),
        }),
        preview,
        createExecutionContext(),
      );
    for (let i = 0; i < 20; i++) {
      expect((await call("request-reset", "192.0.2.205", {})).status).toBe(400);
      expect((await call("accept-token", "192.0.2.205", {})).status).toBe(400);
    }
    const limited = await call("accept-token", "192.0.2.205", {});
    expect(limited.status).toBe(429);
    expect(limited.headers.get("Retry-After")).toBe("900");
    const email = `${fixture.ownerId}@test.invalid`;
    expect(
      await (await call("request-reset", "192.0.2.205", { email })).json(),
    ).toEqual({ ok: true });
    const tokenCount = () =>
      env.DB.prepare("SELECT COUNT(*) AS n FROM account_tokens WHERE user_id=?")
        .bind(fixture.ownerId)
        .first<number>("n");
    expect(await tokenCount()).toBe(0);
    expect(
      await (await call("request-reset", "192.0.2.206", { email })).json(),
    ).toEqual({ ok: true });
    expect(await tokenCount()).toBe(1);
  });

  it("queues a single recovery link and clears its delivery payload after redemption", async () => {
    const fixture = await createOrganization();
    const preview = { ...env, APP_MODE: "development" };
    await Promise.all([
      issueAccountToken(preview, fixture.ownerId, "reset"),
      issueAccountToken(preview, fixture.ownerId, "reset"),
    ]);
    const queued = await env.DB.prepare(
      `
      SELECT o.event_key,o.payload_json FROM notification_outbox o
      JOIN account_tokens t ON o.event_key='account:'||t.id WHERE t.user_id=?
    `,
    )
      .bind(fixture.ownerId)
      .all<{ event_key: string; payload_json: string }>();
    expect(queued.results).toHaveLength(1);
    const message = queued.results[0]!;
    const link = String(JSON.parse(message.payload_json).text).split(
      "Choose your password: ",
    )[1]!;
    const token = new URL(link).searchParams.get("token");
    expect(token).toBeTruthy();
    const response = await worker.fetch(
      new Request("https://zellink.test/api/auth/accept-token", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "CF-Connecting-IP": "192.0.2.204",
        },
        body: JSON.stringify({
          token,
          password: "Synthetic password after recovery",
        }),
      }),
      env,
      createExecutionContext(),
    );
    expect(response.status).toBe(200);
    expect(
      await env.DB.prepare(
        "SELECT state,payload_json FROM notification_outbox WHERE event_key=?",
      )
        .bind(message.event_key)
        .first(),
    ).toEqual({ state: "skipped", payload_json: "{}" });
  });

  it("uses the deployment identity in queued account mail", async () => {
    const fixture = await createOrganization();
    await issueAccountToken({ ...env, APP_MODE: "development", STUDIO_NAME: "Northwind Studio", STUDIO_SHORT_NAME: "Northwind" }, fixture.ownerId, "reset");
    const message = await env.DB.prepare(`SELECT o.payload_json FROM notification_outbox o
      JOIN account_tokens t ON o.event_key='account:'||t.id WHERE t.user_id=?`)
      .bind(fixture.ownerId).first<{ payload_json: string }>();
    expect(JSON.parse(message!.payload_json)).toMatchObject({ subject: "Reset your Northwind password" });
  });

  it("encrypts queued recovery mail and clears the payload after delivery or expiry", async () => {
    const sent = vi.fn(
      async (_message: { to: string; subject: string; text: string }) => ({
        messageId: "provider-fixture",
      }),
    );
    const fixture = await createOrganization();
    const bindings = {
      ...env,
      APP_MODE: "production",
      APP_URL: "https://studio.test",
      STUDIO_NAME: "Zellink Studio",
      STUDIO_SHORT_NAME: "Zellink",
      ACCOUNT_MAIL_ENCRYPTION_KEY: "14".repeat(32),
      EMAIL_FROM: "sender@example.test",
      EMAIL: { send: sent },
    };
    const payloads = async () =>
      (
        await env.DB.prepare(
          `
      SELECT o.event_key,o.payload_json,o.state,t.id AS token_id,t.purpose FROM notification_outbox o
      JOIN account_tokens t ON o.event_key='account:'||t.id WHERE t.user_id=?
    `,
        )
          .bind(fixture.ownerId)
          .all<{
            event_key: string;
            payload_json: string;
            state: string;
            token_id: string;
            purpose: string;
          }>()
      ).results;

    await issueAccountToken(
      { ...bindings, ACCOUNT_MAIL_ENCRYPTION_KEY: undefined },
      fixture.ownerId,
      "reset",
    );
    expect(await payloads()).toEqual([]);
    await issueAccountToken(bindings, fixture.ownerId, "reset");
    await issueAccountToken(bindings, fixture.ownerId, "invite");
    const queued = await payloads();
    expect(queued).toHaveLength(2);
    for (const row of queued) {
      expect(JSON.parse(row.payload_json)).toHaveProperty("sealed", 1);
      expect(row.payload_json).not.toMatch(
        /@test\.invalid|Choose your password|token=/,
      );
    }
    const invite = queued.find((row) => row.purpose === "invite")!;
    await env.DB.prepare(
      "UPDATE account_tokens SET expires_at='2000-01-01T00:00:00.000Z' WHERE id=?",
    )
      .bind(invite.token_id)
      .run();
    const reset = queued.find((row) => row.purpose === "reset")!;
    const senderFailure = {
      send: async (mail: { text: string }) => {
        throw new Error(mail.text);
      },
    };
    await studioScheduled({ ...bindings, EMAIL: senderFailure }, "scheduled");
    expect(
      await env.DB.prepare(
        "SELECT state,payload_json,last_error FROM notification_outbox WHERE event_key=?",
      )
        .bind(reset.event_key)
        .first(),
    ).toEqual({
      state: "pending",
      payload_json: reset.payload_json,
      last_error: "delivery_failed",
    });
    await env.DB.prepare(
      "UPDATE notification_outbox SET next_attempt_at=NULL WHERE event_key=?",
    )
      .bind(reset.event_key)
      .run();
    await studioScheduled(bindings, "scheduled");
    const forUser = sent.mock.calls.filter(
      ([mail]) => mail.to === `${fixture.ownerId}@test.invalid`,
    );
    expect(forUser).toHaveLength(1);
    expect(forUser[0]![0]).toMatchObject({
      subject: "Reset your Zellink password",
      text: expect.stringContaining("token="),
    });
    expect(await payloads()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          purpose: "reset",
          state: "sent",
          payload_json: "{}",
        }),
        expect.objectContaining({
          purpose: "invite",
          state: "skipped",
          payload_json: "{}",
        }),
      ]),
    );
  });

  it("enforces enrolled staff MFA, consumes recovery once, and retains MFA after a password reset", async () => {
    const fixture = await createOrganization();
    const other = await createOrganization();
    const password = "Synthetic staff password";
    const credential = await hashPassword(password, env.PASSWORD_PEPPER ?? "test-only-password-pepper-32-bytes-minimum");
    await env.DB.prepare(
      "INSERT INTO password_credentials(user_id,password_hash,password_salt,iterations) VALUES(?,?,?,?)",
    )
      .bind(
        fixture.pmId,
        credential.hash,
        credential.salt,
        credential.iterations,
      )
      .run();
    const cookie = await createSession(fixture.pmId);
    const older = await createSession(fixture.pmId);
    const otherCookie = await createSession(other.pmId);
    const bindings = { ...env, MFA_ENCRYPTION_KEY: "85".repeat(32) };
    const request = (
      path: string,
      data: object,
      session = "",
      method = "POST",
    ) =>
      worker.fetch(
        new Request("https://zellink.test/api/auth" + path, {
          method,
          headers: {
            "Content-Type": "application/json",
            ...(session ? { Cookie: session } : {}),
          },
          body: JSON.stringify(data),
        }),
        bindings,
        createExecutionContext(),
      );
    const started = await request("/mfa/enroll", { password }, cookie);
    expect(started.status).toBe(200);
    const { secret } = (await started.json()) as { secret: string };
    const stored = await env.DB.prepare(
      "SELECT sealed_secret FROM staff_mfa WHERE user_id=?",
    )
      .bind(fixture.pmId)
      .first<string>("sealed_secret");
    expect(stored).not.toContain(secret);
    const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
    const bits = [...secret]
      .map((letter) => alphabet.indexOf(letter).toString(2).padStart(5, "0"))
      .join("");
    const secretBytes = Uint8Array.from(bits.match(/.{8}/g)!, (byte) =>
      parseInt(byte, 2),
    );
    const key = await crypto.subtle.importKey(
      "raw",
      secretBytes,
      { name: "HMAC", hash: "SHA-1" },
      false,
      ["sign"],
    );
    const counter = new DataView(new ArrayBuffer(8));
    counter.setBigUint64(0, BigInt(Math.floor(Date.now() / 30_000)));
    const raw = new Uint8Array(await crypto.subtle.sign("HMAC", key, counter));
    const code = String(
      (new DataView(raw.buffer).getUint32(raw[19]! & 15) & 0x7fffffff) %
        1_000_000,
    ).padStart(6, "0");
    expect((await request("/mfa/verify", { code }, otherCookie)).status).toBe(
      409,
    );
    const enabled = await request("/mfa/verify", { code }, cookie);
    expect(enabled.status).toBe(200);
    const { codes } = (await enabled.json()) as { codes: string[] };
    expect(codes).toHaveLength(8);
    expect(await (await requestAs(older, "/api/auth/session")).json()).toEqual({
      authenticated: false,
    });
    const email = fixture.pmId + "@test.invalid";
    await env.DB.prepare(
      "INSERT INTO password_credentials(user_id,password_hash,password_salt,iterations) VALUES(?,?,?,?)",
    )
      .bind(
        fixture.adminId,
        credential.hash,
        credential.salt,
        credential.iterations,
      )
      .run();
    const admin = await createSession(fixture.adminId);
    const currentPolicy = await requestAs(admin, "/api/auth/mfa-policy");
    const { version } = (await currentPolicy.json()) as { version: number };
    const updatePolicy = (
      session: string,
      enabled: boolean,
      expectedVersion: number,
      currentPassword = password,
    ) =>
      request(
        "/mfa-policy",
        { enabled, password: currentPassword, expectedVersion },
        session,
        "PUT",
      );
    await expectStatus(await updatePolicy(cookie, false, version), 403);
    await expectStatus(
      await updatePolicy(admin, false, version, "wrong synthetic password"),
      401,
    );
    await expectStatus(await updatePolicy(admin, false, version), 200);
    expect(await (await requestAs(cookie, "/api/auth/mfa")).json()).toEqual({
      enabled: false,
      available: false,
      enrolled: false,
    });
    await expectStatus(await request("/mfa/enroll", { password }, cookie), 403);
    const passwordOnly = await request("/login", { email, password });
    await expectStatus(passwordOnly, 200);
    const passwordSession = passwordOnly.headers
      .get("Set-Cookie")!
      .split(";")[0]!;
    await expectStatus(await updatePolicy(admin, true, version), 409);
    await expectStatus(await updatePolicy(admin, true, version + 1), 200);
    expect(
      await (await requestAs(passwordSession, "/api/auth/session")).json(),
    ).toEqual({ authenticated: false });
    const missing = await request("/login", { email, password });
    expect(await missing.json()).toEqual({ error: "mfa_required" });
    expect(missing.headers.get("Set-Cookie")).toBeNull();
    const replay = await request("/login", {
      email,
      password,
      factorCode: code,
    });
    expect(await replay.json()).toEqual({ error: "invalid_mfa_code" });
    const recovered = await request("/login", {
      email,
      password,
      factorCode: codes[0],
    });
    expect(recovered.status).toBe(200);
    expect(recovered.headers.get("Set-Cookie")).toContain("HttpOnly");
    expect(
      (await request("/login", { email, password, factorCode: codes[0] }))
        .status,
    ).toBe(401);
    const reset = await requestAs(
      await createSession(fixture.adminId),
      `/api/admin/users/${fixture.pmId}/reset-password`,
      "POST",
      { reason: "Synthetic recovery test" },
    );
    expect(reset.status).toBe(200);
    const { temporaryPassword } = (await reset.json()) as {
      temporaryPassword: string;
    };
    expect(
      await (
        await request("/login", { email, password: temporaryPassword })
      ).json(),
    ).toEqual({ error: "mfa_required" });
    const afterReset = await request("/login", {
      email,
      password: temporaryPassword,
      factorCode: codes[1],
    });
    expect(afterReset.status).toBe(200);
    const afterCookie = afterReset.headers.get("Set-Cookie")!.split(";")[0]!;
    expect(
      (
        await request(
          "/mfa",
          { password: temporaryPassword, code: codes[2] },
          afterCookie,
          "DELETE",
        )
      ).status,
    ).toBe(403);
    const personal = "Replacement synthetic password";
    const changed = await request(
      "/change-password",
      { newPassword: personal },
      afterCookie,
    );
    expect(changed.status).toBe(200);
    const changedCookie = changed.headers.get("Set-Cookie")!.split(";")[0]!;
    expect(
      (
        await request(
          "/mfa",
          { password: personal, code: codes[2] },
          changedCookie,
          "DELETE",
        )
      ).status,
    ).toBe(200);
    expect(
      await (await requestAs(changedCookie, "/api/auth/session")).json(),
    ).toEqual({ authenticated: false });
  }, 60_000);

  it("limits account exports and deletion history to their owner and requires an admin to resolve cases", async () => {
    const first = await createOrganization();
    const second = await createOrganization();
    const firstCookie = await createSession(first.ownerId);
    const secondCookie = await createSession(second.ownerId);
    const adminCookie = await createSession(first.adminId);
    const path = "/api/profile/deletion-request";
    const opened = await requestAs(firstCookie, path, "POST");
    expect(opened.status).toBe(201);
    const { id } = (await opened.json()) as { id: string };
    expect((await requestAs(firstCookie, path, "POST")).status).toBe(409);
    expect(await (await requestAs(secondCookie, path)).json()).toEqual({
      request: null,
    });
    const adminPath = `/api/admin/data-requests/${id}`;
    expect(
      (
        await requestAs(secondCookie, adminPath, "PATCH", {
          state: "in_review",
        })
      ).status,
    ).toBe(403);
    expect(
      (await requestAs(adminCookie, adminPath, "PATCH", { state: "in_review" }))
        .status,
    ).toBe(200);
    const response = {
      resolution: "Fixture response",
      state: "completed",
      expectedVersion: 1,
    };
    expect(
      await (await requestAs(adminCookie, adminPath, "PATCH", response)).json(),
    ).toEqual({ error: "deletion_review_incomplete" });
    expect(
      (
        await requestAs(adminCookie, adminPath, "PATCH", {
          state: "declined",
          expectedVersion: 1,
        })
      ).status,
    ).toBe(400);
    const review = {
      identityVerified: true,
      app: "actioned",
      backups: "retained",
      external: "not_applicable",
      notes: "Private operator checklist fixture",
    };
    const save = { state: "save_review", expectedVersion: 1, review };
    await expectStatus(
      await requestAs(adminCookie, adminPath, "PATCH", save),
      200,
    );
    expect(
      await (await requestAs(adminCookie, "/api/admin/data-requests")).json(),
    ).toMatchObject({
      requests: expect.arrayContaining([
        expect.objectContaining({ id, review_version: 2, review }),
      ]),
    });
    await expectStatus(
      await requestAs(secondCookie, "/api/admin/data-requests"),
      403,
    );
    expect(await (await requestAs(firstCookie, path)).json()).toMatchObject({
      request: { id, state: "in_review", resolution: null },
    });
    expect(await (await requestAs(firstCookie, path)).text()).not.toContain(
      review.notes,
    );
    await expectStatus(
      await requestAs(adminCookie, adminPath, "PATCH", save),
      409,
    );
    await expectStatus(
      await requestAs(adminCookie, adminPath, "PATCH", response),
      409,
    );
    await expectStatus(
      await requestAs(adminCookie, adminPath, "PATCH", {
        ...response,
        expectedVersion: 2,
      }),
      200,
    );
    const read = await requestAs(firstCookie, "/api/profile/export");
    expect(read.headers.get("Content-Disposition")).toContain("attachment");
    const data = await read.json();
    expect(data).toMatchObject({
      profile: { email: first.ownerId + "@test.invalid" },
      deletionRequests: [
        { id, state: "completed", resolution: response.resolution },
      ],
    });
    expect(JSON.stringify(data)).not.toContain(review.notes);
    expect(JSON.stringify(data)).not.toContain(second.ownerId);
    expect(JSON.stringify(data)).not.toMatch(
      /token_hash|password_credentials|session_hash|object_key/,
    );

    const requestId = await createRequest(first, "queued");
    await createRequest(second, "queued");
    const exportPath = `/api/orgs/${first.organizationId}/export`;
    expect((await requestAs(secondCookie, exportPath)).status).toBe(404);
    expect(
      (await requestAs(await createSession(first.pmId), exportPath)).status,
    ).toBe(403);
    const workspace = await requestAs(firstCookie, exportPath);
    expect(workspace.status).toBe(200);
    const snapshot = await workspace.json();
    expect(snapshot).toMatchObject({
      organization: [{ id: first.organizationId }],
      requests: [{ id: requestId }],
    });
    expect(JSON.stringify(snapshot)).not.toContain(second.organizationId);
    expect(snapshot).not.toHaveProperty("audit_events");
    expect(snapshot).not.toHaveProperty("specialist_tasks");
  });

  it("sends payload-free browser push to eligible sessions and stops after revocation", async () => {
    const first = await createOrganization();
    const second = await createOrganization();
    const firstCookie = await createSession(first.ownerId);
    const secondCookie = await createSession(second.ownerId);
    const pair = await crypto.subtle.generateKey(
      { name: "ECDSA", namedCurve: "P-256" },
      true,
      ["sign", "verify"],
    );
    const bindings = {
      ...env,
      PUSH_VAPID_JWK: JSON.stringify(
        await crypto.subtle.exportKey("jwk", pair.privateKey),
      ),
      PUSH_VAPID_SUBJECT: "mailto:push@test.invalid",
    };
    const subscribe = (cookie: string, endpoint: string) =>
      worker.fetch(
        new Request("https://zellink.test/api/push", {
          method: "PUT",
          headers: { Cookie: cookie, "Content-Type": "application/json" },
          body: JSON.stringify({ endpoint }),
        }),
        bindings,
        createExecutionContext(),
      );
    const fcm = "https://fcm.googleapis.com/fcm/send/test";
    expect(
      (await subscribe(firstCookie, "https://unrelated.test/push")).status,
    ).toBe(400);
    expect((await subscribe(firstCookie, fcm)).status).toBe(200);
    expect((await subscribe(secondCookie, fcm)).status).toBe(409);
    expect(
      (await subscribe(secondCookie, "https://web.push.apple.com/test")).status,
    ).toBe(200);
    const notify = (user: string, org: string) =>
      env.DB.prepare(
        `
      INSERT INTO notifications(id,user_id,organization_id,event_key,title,body)
      VALUES(?,?,?,?,'Fixture name','Private fixture body')
    `,
      )
        .bind(newId(), user, org, newId())
        .run();
    await notify(second.ownerId, first.organizationId);
    await notify(first.ownerId, first.organizationId);

    const sends: string[] = [];
    let verifiedSignature = false;
    const send: typeof fetch = async (input, init) => {
      sends.push(String(input));
      const authorization =
        new Headers(init?.headers).get("authorization") ?? "";
      expect(init?.body).toBeUndefined();
      expect(init?.redirect).toBe("error");
      const [header, claims, signature] = authorization
        .replace(/^vapid t=/, "")
        .split(",")[0]!
        .split(".");
      const decode = (segment: string) =>
        Uint8Array.from(
          atob(segment.replace(/-/g, "+").replace(/_/g, "/")),
          (c) => c.charCodeAt(0),
        );
      expect(JSON.parse(new TextDecoder().decode(decode(claims!))).aud).toBe(
        new URL(String(input)).origin,
      );
      verifiedSignature = await crypto.subtle.verify(
        { name: "ECDSA", hash: "SHA-256" },
        pair.publicKey,
        decode(signature!),
        new TextEncoder().encode(header + "." + claims),
      );
      return new Response(null, { status: 201 });
    };
    await deliverBrowserPush(bindings, send);
    expect(verifiedSignature).toBe(true);
    await deliverBrowserPush(bindings, send);
    expect(sends).toEqual([fcm]);
    await env.DB.prepare(`INSERT INTO memberships(organization_id,user_id,client_role,can_manage_billing)
      VALUES(?,?,'member',1)`).bind(first.organizationId, second.ownerId).run();
    await env.DB.prepare(`INSERT INTO notifications(id,user_id,organization_id,event_key,title,body)
      VALUES(?,?,?,?,'Invoice issued','A billing event')`)
      .bind(newId(), second.ownerId, first.organizationId,
        `billing:${newId()}:invoice_issued:${newId()}:${second.ownerId}`).run();
    await deliverBrowserPush(bindings, send);
    expect(sends).toEqual([fcm, "https://web.push.apple.com/test"]);
    await env.DB.prepare(`UPDATE memberships SET can_manage_billing=0
      WHERE organization_id=? AND user_id=?`).bind(first.organizationId, second.ownerId).run();
    await env.DB.prepare(`INSERT INTO notifications(id,user_id,organization_id,event_key,title,body)
      VALUES(?,?,?,?,'Payment recorded','A billing event')`)
      .bind(newId(), second.ownerId, first.organizationId,
        `billing:${newId()}:payment_recorded:${newId()}:${second.ownerId}`).run();
    await deliverBrowserPush(bindings, send);
    expect(sends).toEqual([fcm, "https://web.push.apple.com/test"]);
    await requestAs(firstCookie, "/api/auth/logout", "POST");
    await notify(first.ownerId, first.organizationId);
    await deliverBrowserPush(bindings, send);
    expect(sends).toEqual([fcm, "https://web.push.apple.com/test"]);
  });

  it("tests only the caller's browser subscription, clears expired endpoints and limits repeated sends", async () => {
    const first = await createOrganization();
    const second = await createOrganization();
    const firstCookie = await createSession(first.ownerId);
    const secondCookie = await createSession(second.ownerId);
    const pair = await crypto.subtle.generateKey(
      { name: "ECDSA", namedCurve: "P-256" },
      true,
      ["sign", "verify"],
    );
    const bindings = {
      ...env,
      PUSH_VAPID_JWK: JSON.stringify(
        await crypto.subtle.exportKey("jwk", pair.privateKey),
      ),
      PUSH_VAPID_SUBJECT: "mailto:push@test.invalid",
    };
    const request = (
      cookie: string,
      path: string,
      method: string,
      endpoint?: string,
    ) =>
      worker.fetch(
        new Request(`https://zellink.test/api/push${path}`, {
          method,
          headers: {
            Cookie: cookie,
            ...(endpoint ? { "Content-Type": "application/json" } : {}),
          },
          body: endpoint ? JSON.stringify({ endpoint }) : undefined,
        }),
        bindings,
        createExecutionContext(),
      );
    let providerStatus = 201;
    const send = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(
        async () => new Response(null, { status: providerStatus }),
      );
    const endpoint = "https://fcm.googleapis.com/fcm/send/self-test";
    await expectStatus(await request(firstCookie, "", "PUT", endpoint), 200);
    await expectStatus(await request("", "/test", "POST"), 401);
    await expectStatus(
      await request(secondCookie, "/test", "POST", endpoint),
      409,
    );
    expect(send).not.toHaveBeenCalled();

    await expectStatus(
      await request(
        firstCookie,
        "/test",
        "POST",
        "https://web.push.apple.com/other-device",
      ),
      200,
    );
    const [destination, options] = send.mock.calls[0]!;
    expect(destination).toBe(endpoint);
    expect(options?.body).toBeUndefined();
    expect(new Headers(options?.headers).get("Topic")).toBe("studio-test");

    providerStatus = 410;
    await expectStatus(await request(firstCookie, "/test", "POST"), 409);
    expect(await (await request(firstCookie, "", "GET")).json()).toMatchObject({
      enabled: false,
    });

    providerStatus = 201;
    await expectStatus(await request(firstCookie, "", "PUT", endpoint), 200);
    await expectStatus(await request(firstCookie, "/test", "POST"), 200);
    await expectStatus(await request(firstCookie, "/test", "POST"), 429);
    expect(send).toHaveBeenCalledTimes(3);
  });

  it("creates the first super-admin before claiming the foreign-keyed bootstrap record", async () => {
    const previous = await env.DB.prepare(
      "SELECT user_id FROM system_bootstrap WHERE id = 1",
    ).first<{ user_id: string | null }>();
    if (previous?.user_id) {
      await env.DB.batch([
        env.DB.prepare("DELETE FROM auth_sessions WHERE user_id = ?").bind(
          previous.user_id,
        ),
        env.DB.prepare(
          "DELETE FROM password_credentials WHERE user_id = ?",
        ).bind(previous.user_id),
        env.DB.prepare(
          "DELETE FROM audit_events WHERE actor_user_id = ? AND action = 'bootstrap_admin_created'",
        ).bind(previous.user_id),
        env.DB.prepare(
          `UPDATE system_bootstrap SET state = 'pending', user_id = NULL,
          updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = 1 AND user_id = ?`,
        ).bind(previous.user_id),
        env.DB.prepare("DELETE FROM app_users WHERE id = ?").bind(
          previous.user_id,
        ),
      ]);
    }

    const email = `bootstrap-${newId()}@test.invalid`;
    const password = "Correct Horse Battery Staple 2026!";
    const bootstrap = () =>
      worker.fetch(
        new Request("https://zellink.test/api/auth/bootstrap", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Setup-Secret": env.BOOTSTRAP_SECRET ?? "",
          },
          body: JSON.stringify({
            email,
            displayName: "Bootstrap Test",
            password,
          }),
        }),
        env,
        createExecutionContext(),
      );

    const response = await bootstrap();
    await expectStatus(response, 201);
    expect(await response.json()).toMatchObject({
      authenticated: true,
      actor: {
        email,
        displayName: "Bootstrap Test",
        globalRole: "super_admin",
      },
    });
    expect(response.headers.get("set-cookie")).toContain("HttpOnly");

    const state = await env.DB.prepare(
      "SELECT state, user_id FROM system_bootstrap WHERE id = 1",
    ).first<{ state: string; user_id: string }>();
    expect(state).toMatchObject({ state: "claimed" });
    expect(state?.user_id).toBeTruthy();

    const replay = await bootstrap();
    await expectStatus(replay, 409);
    const login = await requestAs("", "/api/auth/login", "POST", {
      email,
      password,
    });
    await expectStatus(login, 200);
    expect(await login.json()).toMatchObject({
      authenticated: true,
      actor: { globalRole: "super_admin" },
    });
  }, 30_000);

  it("reserves one lane atomically when two requests compete for Foundation capacity", async () => {
    const fixture = await createOrganization({ plan: "foundation" });
    const requests = await Promise.all([
      createRequest(fixture, "queued"),
      createRequest(fixture, "queued"),
    ]);
    const attempts = await Promise.allSettled(
      requests.map((requestId) =>
        env.DB.prepare(
          `INSERT INTO lane_allocations
      (id, organization_id, request_id, lane_number, allocated_by) VALUES (?, ?, ?, 1, ?)`,
        )
          .bind(newId(), fixture.organizationId, requestId, fixture.pmId)
          .run(),
      ),
    );
    expect(
      attempts.filter((result) => result.status === "fulfilled"),
    ).toHaveLength(1);
    const active = await env.DB.prepare(
      `SELECT COUNT(*) AS count FROM lane_allocations WHERE organization_id = ? AND released_at IS NULL`,
    )
      .bind(fixture.organizationId)
      .first<{ count: number }>();
    expect(active?.count).toBe(1);
  });

  it("does not offer draft submission when onboarding or the organization blocks it", async () => {
    const fixture = await createOrganization({ onboardingStatus: "in_progress" });
    const requestId = await createRequest(fixture, "draft");
    const client = await createSession(fixture.ownerId);
    const path = `/api/orgs/${fixture.organizationId}/requests`;
    await env.DB.prepare(`INSERT INTO workflow_transitions
      (organization_id,from_status,to_status,actor_role,client_visible,enabled)
      VALUES (?, 'draft', 'submitted', 'client_owner', 1, 1)`).bind(fixture.organizationId).run();
    const action = async () => {
      const detail = await requestAs(client, `${path}/${requestId}`);
      await expectStatus(detail, 200);
      const single = (await detail.json() as { request: { nextAction: unknown } }).request.nextAction;
      const list = await requestAs(client, path);
      const rows = (await list.json() as { requests: Array<{ id: string; nextAction: unknown }> }).requests;
      expect(rows.find((row) => row.id === requestId)?.nextAction).toEqual(single);
      return single;
    };
    expect(await action()).toMatchObject({ canAct: false, label: expect.stringContaining("onboarding") });
    await env.DB.prepare("UPDATE onboarding_records SET status='complete' WHERE organization_id=?").bind(fixture.organizationId).run();
    expect(await action()).toMatchObject({ kind: "submit_request", canAct: true });
    await env.DB.prepare("UPDATE workflow_transitions SET enabled=0 WHERE organization_id=? AND from_status='draft' AND to_status='submitted' AND actor_role='client_owner'").bind(fixture.organizationId).run();
    expect(await action()).toMatchObject({ owner: "studio", canAct: false, label: expect.stringContaining("enable") });
    await env.DB.prepare("UPDATE workflow_transitions SET enabled=1 WHERE organization_id=? AND from_status='draft' AND to_status='submitted' AND actor_role='client_owner'").bind(fixture.organizationId).run();
    await env.DB.prepare("UPDATE organizations SET status='paused' WHERE id=?").bind(fixture.organizationId).run();
    expect(await action()).toMatchObject({ owner: "studio", canAct: false, label: expect.stringContaining("paused") });
    await env.DB.prepare("UPDATE organizations SET status='active' WHERE id=?").bind(fixture.organizationId).run();
    await env.DB.prepare("UPDATE capacity_pools SET state='paused' WHERE id=(SELECT capacity_pool_id FROM requests WHERE id=?)").bind(requestId).run();
    expect(await action()).toMatchObject({ owner: "studio", canAct: false, label: expect.stringContaining("paused") });
    await env.DB.prepare("UPDATE capacity_pools SET state='active' WHERE id=(SELECT capacity_pool_id FROM requests WHERE id=?)").bind(requestId).run();
    await env.DB.prepare("UPDATE requests SET service_type='Web design' WHERE id=?").bind(requestId).run();
    expect(await action()).toMatchObject({ owner: "studio", canAct: false, label: expect.stringContaining("agreement") });
    await env.DB.prepare("UPDATE agreements SET terms_json=json_set(terms_json,'$.services',json_array('Web design')),version=version+1 WHERE organization_id=? AND kind='base'").bind(fixture.organizationId).run();
    expect(await action()).toMatchObject({ kind: "submit_request", canAct: true });
  });

  it("blocks new paused work while allowing a request already waiting on the client to continue", async () => {
    const fixture = await createOrganization({ subscriptionState: "active" });
    const waitingRequestId = await createRequest(fixture, "waiting_on_client");
    await env.DB.prepare(
      `INSERT INTO workflow_transitions
      (organization_id, from_status, to_status, actor_role, client_visible, enabled)
      VALUES (?, 'waiting_on_client', 'submitted', 'client_owner', 1, 1)`,
    )
      .bind(fixture.organizationId)
      .run();
    await env.DB.prepare(
      `UPDATE organization_entitlements SET subscription_state = 'paused' WHERE organization_id = ?`,
    )
      .bind(fixture.organizationId)
      .run();

    const newRequest = env.DB.prepare(
      `INSERT INTO requests (id, organization_id, project_id, title, status, created_by)
      VALUES (?, ?, ?, 'New paused request', 'draft', ?)`,
    )
      .bind(newId(), fixture.organizationId, fixture.projectId, fixture.ownerId)
      .run();
    await expectSqlRejects(newRequest, /organization_paused/u);

    await env.DB.prepare(
      `UPDATE requests SET status = 'submitted', version = version + 1, updated_by = ?,
      last_transition_role = 'client_owner', last_transition_reason = 'Client replied'
      WHERE organization_id = ? AND id = ? AND status = 'waiting_on_client'`,
    )
      .bind(fixture.ownerId, fixture.organizationId, waitingRequestId)
      .run();
    const continued = await env.DB.prepare(
      `SELECT status FROM requests WHERE organization_id = ? AND id = ?`,
    )
      .bind(fixture.organizationId, waitingRequestId)
      .first<{ status: string }>();
    expect(continued?.status).toBe("submitted");
  });

  it("blocks lane allocation while paused even if the request is queued", async () => {
    const fixture = await createOrganization({ subscriptionState: "active" });
    const requestId = await createRequest(fixture, "queued");
    await env.DB.prepare(
      `UPDATE organization_entitlements SET subscription_state = 'paused' WHERE organization_id = ?`,
    )
      .bind(fixture.organizationId)
      .run();
    const allocation = env.DB.prepare(
      `INSERT INTO lane_allocations (id, organization_id, request_id, lane_number, allocated_by)
      VALUES (?, ?, ?, 1, ?)`,
    )
      .bind(newId(), fixture.organizationId, requestId, fixture.pmId)
      .run();
    await expectSqlRejects(allocation, /lane_unavailable_or_policy_pending/u);
  });

  it("requires a completed onboarding record before a draft can be submitted", async () => {
    const fixture = await createOrganization({
      onboardingStatus: "in_progress",
    });
    const requestId = await createRequest(fixture, "draft");
    const submit = env.DB.prepare(
      `UPDATE requests SET status = 'submitted', version = version + 1, updated_by = ?,
      last_transition_role = 'client_owner' WHERE organization_id = ? AND id = ? AND status = 'draft'`,
    )
      .bind(fixture.ownerId, fixture.organizationId, requestId)
      .run();
    await expectSqlRejects(submit, /onboarding_incomplete/u);
  });

  it("requires a version-matched client approval before a deliverable can be approved", async () => {
    const fixture = await createOrganization();
    const requestId = await createRequest(fixture, "client_review");
    const approvalId = newId();
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO workflow_transitions (organization_id, from_status, to_status, actor_role, client_visible, enabled)
        VALUES (?, 'client_review', 'approved', 'client_owner', 1, 1)`,
      ).bind(fixture.organizationId),
      env.DB.prepare(
        `INSERT INTO approvals (id, organization_id, request_id, approval_kind, state, submitted_version)
        VALUES (?, ?, ?, 'deliverable', 'pending', 1)`,
      ).bind(approvalId, fixture.organizationId, requestId),
    ]);
    const bypass = env.DB.prepare(
      `UPDATE requests SET status = 'approved', version = version + 1,
      updated_by = ?, last_transition_role = 'client_owner' WHERE organization_id = ? AND id = ?`,
    )
      .bind(fixture.ownerId, fixture.organizationId, requestId)
      .run();
    await expectSqlRejects(bypass, /approval_required_for_transition/u);

    await env.DB.prepare(
      `UPDATE approvals SET state = 'approved', decided_by = ? WHERE organization_id = ? AND id = ?`,
    )
      .bind(fixture.ownerId, fixture.organizationId, approvalId)
      .run();
    await env.DB.prepare(
      `UPDATE requests SET status = 'approved', version = version + 1,
      updated_by = ?, last_transition_role = 'client_owner' WHERE organization_id = ? AND id = ?`,
    )
      .bind(fixture.ownerId, fixture.organizationId, requestId)
      .run();
    const result = await env.DB.prepare(
      `SELECT status FROM requests WHERE organization_id = ? AND id = ?`,
    )
      .bind(fixture.organizationId, requestId)
      .first<{ status: string }>();
    expect(result?.status).toBe("approved");
  });

  it("hides a different organization’s requests from a client session", async () => {
    const own = await createOrganization();
    const other = await createOrganization();
    const cookie = await createSession(own.ownerId);
    const response = await requestAs(
      cookie,
      `/api/orgs/${other.organizationId}/requests`,
    );
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ error: "not_found" });
  });

  it("scopes specialist project rows and counts to assigned requests and isolates another client", async () => {
    const first = await createOrganization();
    const second = await createOrganization();
    const assignedRequest = await createRequest(first, "queued");
    const unrelatedRequest = await createRequest(first, "queued");
    const otherProject = newId();
    const specialist = newId();
    const task = newId();
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO projects(id,organization_id,name,created_by) VALUES(?,?,'Unassigned project',?)",
      ).bind(otherProject, first.organizationId, first.adminId),
      env.DB.prepare(
        "INSERT INTO app_users(id,email,display_name,global_role) VALUES(?,?,'Test designer','specialist')",
      ).bind(specialist, specialist + "@test.invalid"),
      env.DB.prepare(
        "INSERT INTO studio_team_members(team_id,specialist_user_id,added_by) VALUES(?,?,?)",
      ).bind(first.teamId, specialist, first.adminId),
      env.DB.prepare(
        "INSERT INTO specialist_tasks(id,organization_id,request_id,title,status,created_by) VALUES(?,?,?,'Design','assigned',?)",
      ).bind(task, first.organizationId, assignedRequest, first.pmId),
      env.DB.prepare(
        "INSERT INTO task_assignments(id,organization_id,task_id,specialist_user_id,assigned_by,reason) VALUES(?,?,?,?,?,'Fixture')",
      ).bind(newId(), first.organizationId, task, specialist, first.pmId),
    ]);
    const designer = await createSession(specialist);
    const taskFeed = async (cookie: string) => {
      const reply = await requestAs(cookie, "/api/tasks");
      await expectStatus(reply, 200);
      return (
        (await reply.json()) as {
          tasks: { id: string; assignees?: unknown[] }[];
        }
      ).tasks;
    };
    const pm = await createSession(first.pmId);
    const admin = await createSession(first.adminId);
    for (const manager of [pm, admin]) {
      const assigned = (await taskFeed(manager)).find(
        (item) => item.id === task,
      );
      expect(assigned).toMatchObject({
        status: "assigned",
        assignees: [{ id: specialist, name: "Test designer", avatarUrl: null }],
      });
    }
    expect(
      (await taskFeed(await createSession(second.pmId))).some(
        (item) => item.id === task,
      ),
    ).toBe(false);
    expect(
      (await taskFeed(designer)).find((item) => item.id === task),
    ).not.toHaveProperty("assignees");
    const projects = await requestAs(
      designer,
      `/api/orgs/${first.organizationId}/projects`,
    );
    expect(projects.status).toBe(200);
    expect(
      (
        (await projects.json()) as {
          projects: { id: string; request_count: number }[];
        }
      ).projects,
    ).toMatchObject([{ id: first.projectId, request_count: 1 }]);
    expect(
      (
        await requestAs(
          designer,
          `/api/orgs/${first.organizationId}/requests/${assignedRequest}`,
        )
      ).status,
    ).toBe(200);
    expect(
      (
        await requestAs(
          designer,
          `/api/orgs/${first.organizationId}/requests/${unrelatedRequest}`,
        )
      ).status,
    ).toBe(404);
    expect(
      (await requestAs(designer, `/api/orgs/${first.organizationId}/pools`))
        .status,
    ).toBe(403);
    const otherClient = await createSession(second.ownerId);
    await expectStatus(await requestAs(otherClient, "/api/tasks"), 403);
    for (const resource of [
      "members",
      "onboarding",
      "channels",
      "pools",
      "projects",
      "requests",
      `requests/${assignedRequest}`,
      `requests/${assignedRequest}/approvals`,
      `requests/${assignedRequest}/files`,
      `requests/${assignedRequest}/comments`,
      `requests/${assignedRequest}/events`,
    ]) {
      expect(
        (
          await requestAs(
            otherClient,
            `/api/orgs/${first.organizationId}/${resource}`,
          )
        ).status,
      ).toBe(404);
    }
    for (const resource of ["agreements", "invoices"]) {
      expect(
        (
          await requestAs(
            otherClient,
            `/api/orgs/${first.organizationId}/${resource}`,
          )
        ).status,
      ).toBe(403);
    }
    expect(
      (await requestAs(otherClient, `/api/settings/${first.organizationId}`))
        .status,
    ).toBe(404);
    const staleNotice = newId();
    await env.DB.prepare(
      `
      INSERT INTO notifications(id,user_id,organization_id,request_id,event_key,title,body)
      VALUES(?,?,?,?,?,'Stale fixture','Private client content')
    `,
    )
      .bind(
        staleNotice,
        second.ownerId,
        first.organizationId,
        assignedRequest,
        staleNotice,
      )
      .run();
    const inbox = await requestAs(otherClient, "/api/notifications");
    expect(inbox.status).toBe(200);
    expect(await inbox.text()).not.toContain(staleNotice);

    const remainingTask = newId();
    await env.DB.batch([
      env.DB.prepare("UPDATE requests SET project_id=? WHERE id=?").bind(
        otherProject,
        unrelatedRequest,
      ),
      env.DB.prepare(
        "INSERT INTO specialist_tasks(id,organization_id,request_id,title,status,created_by) VALUES(?,?,?,'Remaining work','assigned',?)",
      ).bind(remainingTask, first.organizationId, unrelatedRequest, first.pmId),
      env.DB.prepare(
        "INSERT INTO task_assignments(id,organization_id,task_id,specialist_user_id,assigned_by,reason) VALUES(?,?,?,?,?,'Fixture')",
      ).bind(
        newId(),
        first.organizationId,
        remainingTask,
        specialist,
        first.pmId,
      ),
    ]);
    const firstOrg = `/api/orgs/${first.organizationId}`;
    const assignedPath = firstOrg + `/requests/${assignedRequest}`;
    const verifyScope = async () => {
      for (const resource of [
        "",
        "/comments",
        "/events",
        "/briefs",
        "/approvals",
        "/files",
      ]) {
        await expectStatus(
          await requestAs(designer, assignedPath + resource),
          404,
        );
      }
      expect(
        await (await requestAs(designer, `${firstOrg}/projects`)).json(),
      ).toMatchObject({ projects: [{ id: otherProject, request_count: 1 }] });
      const remaining = (await (
        await requestAs(designer, "/api/tasks")
      ).json()) as { tasks: { id: string }[] };
      expect(remaining.tasks.map(({ id }) => id)).toEqual([remainingTask]);
    };
    await env.DB.prepare(
      "UPDATE requests SET deleted_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?",
    )
      .bind(assignedRequest)
      .run();
    await verifyScope();
    await env.DB.batch([
      env.DB.prepare(
        "UPDATE task_assignments SET ended_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE task_id=?",
      ).bind(task),
      env.DB.prepare("UPDATE requests SET deleted_at=NULL WHERE id=?").bind(
        assignedRequest,
      ),
    ]);
    await verifyScope();
    await expectStatus(
      await requestAs(designer, `${firstOrg}/tasks/${task}`, "PATCH", {
        status: "in_progress",
      }),
      404,
    );
    expect(
      (await taskFeed(pm)).find((item) => item.id === task)?.assignees,
    ).toEqual([]);
    await env.DB.prepare(
      "UPDATE task_assignments SET ended_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE task_id=?",
    )
      .bind(remainingTask)
      .run();
    await expectStatus(await requestAs(designer, `${firstOrg}/projects`), 404);
    expect(
      await (await requestAs(designer, "/api/organizations")).json(),
    ).toEqual({ organizations: [] });
  });

  it("derives studio setup from saved records and keeps each admin's position private", async () => {
    const fixture = await createOrganization();
    const admin = await createSession(fixture.adminId);
    const client = await createSession(fixture.ownerId);
    const path = "/api/admin/studio-setup";
    await expectStatus(await requestAs(client, path), 403);
    await expectStatus(await requestAs(client, path, "PUT", { step: 1, skipped: true }), 403);
    await expectStatus(await requestAs(admin, path, "PUT", { step: 3, skipped: true }), 200);
    const before = await requestAs(admin, path);
    await expectStatus(before, 200);
    const initial = (await before.json()) as { setup: { step: number; skipped: boolean; completed: boolean[] } };
    expect(initial.setup).toMatchObject({ step: 3, skipped: true });
    expect(initial.setup.completed[3]).toBe(true);

    const specialist = newId();
    await env.DB.batch([
      env.DB.prepare("UPDATE company_settings SET details_json=?, updated_by=? WHERE scope_id='studio'").bind(JSON.stringify({ name: "Test Studio" }), fixture.adminId),
      env.DB.prepare("INSERT INTO app_users (id,email,display_name,global_role) VALUES (?,?,'Setup Specialist','specialist')").bind(specialist, `${specialist}@test.invalid`),
      env.DB.prepare("INSERT INTO studio_team_members (team_id,specialist_user_id,added_by) VALUES (?,?,?)").bind(fixture.teamId, specialist, fixture.adminId),
      env.DB.prepare("INSERT INTO products (id,name,kind,created_by) VALUES (?, 'Setup product', 'base', ?)").bind(`setup-${fixture.adminId}`, fixture.adminId),
      env.DB.prepare("INSERT INTO product_versions (id,product_id,number,terms_json,created_by) VALUES (?,?,1,?,?)").bind(`version-${fixture.adminId}`, `setup-${fixture.adminId}`, JSON.stringify({ services: ["", "  ", "\t\n", 42] }), fixture.adminId),
    ]);
    const emptyServices = await requestAs(admin, path);
    expect((await emptyServices.json() as { setup: { completed: boolean[] } }).setup.completed[2]).toBe(initial.setup.completed[2]);
    await env.DB.prepare("INSERT INTO product_versions (id,product_id,number,terms_json,created_by) VALUES (?,?,2,?,?)")
      .bind(`version-2-${fixture.adminId}`, `setup-${fixture.adminId}`, JSON.stringify({ services: ["Design"] }), fixture.adminId).run();
    const complete = await requestAs(admin, path);
    expect(await complete.json()).toMatchObject({ setup: { step: 3, skipped: true, completed: [true, true, true, true] } });
    await env.DB.prepare("INSERT INTO product_versions (id,product_id,number,terms_json,created_by) VALUES (?,?,3,?,?)")
      .bind(`version-3-${fixture.adminId}`, `setup-${fixture.adminId}`, "{malformed", fixture.adminId).run();
    const malformed = await requestAs(admin, path);
    await expectStatus(malformed, 200);
    expect((await malformed.json() as { setup: { completed: boolean[] } }).setup.completed[2]).toBe(initial.setup.completed[2]);
    await env.DB.prepare("INSERT INTO product_versions (id,product_id,number,terms_json,created_by) VALUES (?,?,4,?,?)")
      .bind(`version-4-${fixture.adminId}`, `setup-${fixture.adminId}`, JSON.stringify({ services: ["Design"] }), fixture.adminId).run();
    const otherTeams = await env.DB.prepare(`SELECT 1 FROM studio_teams t JOIN app_users pm ON pm.id=t.pm_user_id AND pm.disabled_at IS NULL AND pm.global_role='pm'
      WHERE t.id<>? AND t.archived_at IS NULL AND EXISTS (SELECT 1 FROM studio_team_members m JOIN app_users u ON u.id=m.specialist_user_id
        WHERE m.team_id=t.id AND u.disabled_at IS NULL AND u.global_role='specialist') LIMIT 1`).bind(fixture.teamId).first();
    const otherClients = await env.DB.prepare(`SELECT 1 FROM organizations o WHERE o.id<>? AND o.status<>'closed'
      AND EXISTS (SELECT 1 FROM memberships m JOIN app_users u ON u.id=m.user_id AND u.disabled_at IS NULL
        WHERE m.organization_id=o.id AND m.client_role='owner' AND u.global_role='client')
      AND EXISTS (SELECT 1 FROM pm_assignments a JOIN app_users pm ON pm.id=a.pm_user_id AND pm.disabled_at IS NULL AND pm.global_role='pm'
        WHERE a.organization_id=o.id AND a.assignment_role='primary' AND a.ends_at IS NULL) LIMIT 1`).bind(fixture.organizationId).first();
    await env.DB.prepare("UPDATE app_users SET global_role='admin' WHERE id=?").bind(fixture.pmId).run();
    const missingPm = await requestAs(admin, path);
    expect(await missingPm.json()).toMatchObject({ setup: { completed: [true, Boolean(otherTeams), true, Boolean(otherClients)] } });
    await env.DB.prepare("UPDATE app_users SET global_role='pm' WHERE id=?").bind(fixture.pmId).run();
    await env.DB.prepare("UPDATE app_users SET disabled_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?").bind(fixture.ownerId).run();
    const missingOwner = await requestAs(admin, path);
    expect(await missingOwner.json()).toMatchObject({ setup: { completed: [true, true, true, Boolean(otherClients)] } });
    await env.DB.prepare("UPDATE app_users SET disabled_at=NULL WHERE id=?").bind(fixture.ownerId).run();
    const secondAdmin = newId();
    await env.DB.prepare("INSERT INTO app_users (id,email,display_name,global_role) VALUES (?,?,'Second admin','admin')").bind(secondAdmin, `${secondAdmin}@test.invalid`).run();
    const second = await requestAs(await createSession(secondAdmin), path);
    expect(await second.json()).toMatchObject({ setup: { step: 0, skipped: false, completed: [true, true, true, true] } });
    await env.DB.prepare("UPDATE products SET archived=1 WHERE id=?").bind(`setup-${fixture.adminId}`).run();
    const reopened = await requestAs(admin, path);
    expect(await reopened.json()).toMatchObject({ setup: { completed: [true, true, initial.setup.completed[2], true] } });
  });

  it("saves and resumes client onboarding drafts, then submits them for PM review", async () => {
    const fixture = await createOrganization({ onboardingStatus: "in_progress" });
    const other = await createOrganization({ onboardingStatus: "in_progress" });
    const owner = await createSession(fixture.ownerId);
    const pm = await createSession(fixture.pmId);
    const outsider = await createSession(other.ownerId);
    const path = `/api/orgs/${fixture.organizationId}/onboarding`;
    const answers = { companyName: "Example Co", mainContact: "Alex", businessGoals: "Grow", setupStep: 1 };
    const secondClient = newId();
    await env.DB.batch([
      env.DB.prepare("UPDATE organizations SET status='onboarding' WHERE id=?").bind(fixture.organizationId),
      env.DB.prepare("INSERT INTO app_users (id,email,display_name,global_role) VALUES (?,?,'Second client','client')").bind(secondClient, `${secondClient}@test.invalid`),
      env.DB.prepare("INSERT INTO memberships (organization_id,user_id,client_role,can_submit,can_approve,can_manage_members,invited_by) VALUES (?,?,'member',0,0,0,?)").bind(fixture.organizationId, secondClient, fixture.adminId),
    ]);

    await expectStatus(await requestAs(owner, path, "PUT", { answers, submit: false }), 200);
    const resumed = await requestAs(owner, path);
    await expectStatus(resumed, 200);
    expect(await resumed.json()).toMatchObject({ onboarding: { status: "in_progress", answers } });
    await expectStatus(await requestAs(outsider, path), 404);
    await expectStatus(await requestAs(outsider, path, "PUT", { answers, submit: true }), 404);

    const checklist = Object.fromEntries(["company_contact", "website_links", "business_goals", "brand_assets", "communication_preferences", "existing_tools"].map((key) => [key, true]));
    await expectStatus(await requestAs(pm, path, "PUT", { checklist }), 200);
    await expectStatus(await requestAs(pm, `${path}/complete`, "POST"), 409);
    expect(await (await requestAs(pm, path)).json()).toMatchObject({ onboarding: { status: "in_progress", answers, checklist } });

    const completedAnswers = { ...answers, setupStep: 2, brandAssets: "Brand guide" };
    await expectStatus(await requestAs(owner, path, "PUT", { answers: completedAnswers, submit: true }), 200);
    const pmReview = await requestAs(pm, path);
    await expectStatus(pmReview, 200);
    expect(await pmReview.json()).toMatchObject({ onboarding: { status: "submitted", answers: completedAnswers } });
    await expectStatus(await requestAs(owner, path, "PUT", { answers, submit: false }), 409);
    await expectStatus(await requestAs(pm, path, "PUT", { checklist }), 200);
    const revisedAnswers = { ...completedAnswers, priorities: "Clarified with the client" };
    await expectStatus(await requestAs(pm, path, "PUT", { answers: revisedAnswers }), 200);
    await expectStatus(await requestAs(pm, `${path}/complete`, "POST"), 409);
    expect(await (await requestAs(pm, path)).json()).toMatchObject({ onboarding: { status: "submitted", answers: revisedAnswers } });
    await expectStatus(await requestAs(pm, path, "PUT", { checklist }), 200);
    await env.DB.prepare(`CREATE TRIGGER test_onboarding_notification_failure BEFORE INSERT ON notifications
      WHEN NEW.event_key LIKE 'onboarding:%:complete' BEGIN SELECT RAISE(ABORT, 'synthetic_notification_failure'); END`).run();
    try {
      await expectStatus(await requestAs(pm, `${path}/complete`, "POST"), 500);
      expect(await env.DB.prepare("SELECT status FROM onboarding_records WHERE organization_id=?").bind(fixture.organizationId).first("status")).toBe("pm_review");
      expect(await env.DB.prepare("SELECT status FROM organizations WHERE id=?").bind(fixture.organizationId).first("status")).toBe("onboarding");
      expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM audit_events WHERE organization_id=? AND action='onboarding_completed'")
        .bind(fixture.organizationId).first("n")).toBe(0);
    } finally {
      await env.DB.prepare("DROP TRIGGER test_onboarding_notification_failure").run();
    }
    await expectStatus(await requestAs(pm, `${path}/complete`, "POST"), 200);
    expect(await (await requestAs(pm, path)).json()).toMatchObject({ onboarding: { status: "complete", answers: revisedAnswers } });
    expect(await env.DB.prepare("SELECT status FROM organizations WHERE id=?").bind(fixture.organizationId).first("status")).toBe("active");
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM notifications WHERE organization_id=? AND event_key=?")
      .bind(fixture.organizationId, `onboarding:${fixture.organizationId}:complete`).first("n")).toBe(2);
    await expectStatus(await requestAs(pm, `${path}/complete`, "POST"), 200);
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM audit_events WHERE organization_id=? AND action='onboarding_completed'")
      .bind(fixture.organizationId).first("n")).toBe(1);
    await env.DB.batch([
      env.DB.prepare("INSERT INTO memberships (organization_id,user_id,client_role,can_submit,can_approve,can_manage_members,invited_by) VALUES (?,?,'member',1,0,0,?)")
        .bind(other.organizationId, fixture.ownerId, other.adminId),
      env.DB.prepare("UPDATE onboarding_records SET status='pm_review',checklist_json=? WHERE organization_id=?")
        .bind(JSON.stringify(checklist), other.organizationId),
    ]);
    await expectStatus(await requestAs(await createSession(other.pmId), `/api/orgs/${other.organizationId}/onboarding/complete`, "POST"), 200);
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM notifications WHERE user_id=? AND event_key IN (?,?)")
      .bind(fixture.ownerId, `onboarding:${fixture.organizationId}:complete`, `onboarding:${other.organizationId}:complete`).first("n")).toBe(2);
  });

  it("rejects an old onboarding form without replacing a newer draft", async () => {
    const fixture = await createOrganization({ onboardingStatus: "in_progress" });
    const owner = await createSession(fixture.ownerId);
    const path = `/api/orgs/${fixture.organizationId}/onboarding`;
    const initial = (await (await requestAs(owner, path)).json() as { onboarding: { answers: Record<string, unknown> } }).onboarding.answers;
    const newer = { companyName: "Newer draft", setupStep: 1 };
    await expectStatus(await requestAs(owner, path, "PUT", { answers: newer, expectedAnswers: initial }), 200);
    const stale = await requestAs(owner, path, "PUT", { answers: { companyName: "Old draft" }, expectedAnswers: initial });
    await expectStatus(stale, 409);
    expect(await stale.json()).toMatchObject({ error: "onboarding_changed_or_stale" });
    expect(await (await requestAs(owner, path)).json()).toMatchObject({ onboarding: { answers: newer } });
  });

  it("accepts validated onboarding files without malware scanning and keeps downloads tenant-scoped", async () => {
    const fixture = await createOrganization({
      onboardingStatus: "in_progress",
    });
    const other = await createOrganization({ onboardingStatus: "in_progress" });
    const ownerCookie = await createSession(fixture.ownerId);
    const otherOwnerCookie = await createSession(other.ownerId);
    const form = new FormData();
    const pdfBytes = new Uint8Array([
      0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37, 0x0a,
    ]);
    form.append(
      "file",
      new File([pdfBytes], "brand-guidelines.pdf", { type: "application/pdf" }),
    );
    const upload = await requestAs(
      ownerCookie,
      `/api/orgs/${fixture.organizationId}/onboarding/files`,
      "POST",
      form,
    );
    await expectStatus(upload, 201);
    const uploaded = (
      (await upload.json()) as {
        file: { id: string; scanState: string; malwareScanSkipped: boolean };
      }
    ).file;
    expect(uploaded.scanState).toBe("clean");
    expect(uploaded.malwareScanSkipped).toBe(true);

    const listing = await requestAs(
      ownerCookie,
      `/api/orgs/${fixture.organizationId}/onboarding`,
    );
    await expectStatus(listing, 200);
    const listed = (
      (await listing.json()) as {
        onboarding: {
          files: { id: string; scan_state: string; malware_scan_skipped: number }[];
        };
      }
    ).onboarding.files;
    expect(listed).toEqual([
      expect.objectContaining({ id: uploaded.id, scan_state: "clean", malware_scan_skipped: 1 }),
    ]);

    const authorizedDownload = await requestAs(
      ownerCookie,
      `/api/orgs/${fixture.organizationId}/onboarding/files/${uploaded.id}/download`,
    );
    await expectStatus(authorizedDownload, 200);
    expect(new Uint8Array(await authorizedDownload.arrayBuffer())).toEqual(pdfBytes);
    const crossTenantDownload = await requestAs(
      otherOwnerCookie,
      `/api/orgs/${other.organizationId}/onboarding/files/${uploaded.id}/download`,
    );
    await expectStatus(crossTenantDownload, 404);

  });

  it("suspends accounts by revoking sessions and restores new sign-in access", async () => {
    const fixture = await createOrganization();
    const adminCookie = await createSession(fixture.adminId);
    const oldPmCookie = await createSession(fixture.pmId);
    const suspended = await requestAs(
      adminCookie,
      `/api/admin/users/${fixture.pmId}/access`,
      "PATCH",
      {
        disabled: true,
        reason: "Temporary access review",
      },
    );
    await expectStatus(suspended, 200);
    const oldSession = await requestAs(oldPmCookie, "/api/auth/session");
    expect(await oldSession.json()).toMatchObject({ authenticated: false });
    const blocked = await requestAs(oldPmCookie, "/api/organizations");
    await expectStatus(blocked, 401);
    const revoked = await env.DB.prepare(
      `SELECT revoked_at FROM auth_sessions WHERE user_id = ? AND revoked_at IS NOT NULL`,
    )
      .bind(fixture.pmId)
      .first<{ revoked_at: string }>();
    expect(revoked?.revoked_at).toBeTruthy();

    const restored = await requestAs(
      adminCookie,
      `/api/admin/users/${fixture.pmId}/access`,
      "PATCH",
      {
        disabled: false,
        reason: "Review completed",
      },
    );
    await expectStatus(restored, 200);
    const newPmCookie = await createSession(fixture.pmId);
    const accessible = await requestAs(
      newPmCookie,
      `/api/orgs/${fixture.organizationId}/requests`,
    );
    await expectStatus(accessible, 200);
  });

  it("resets a staff password once, revokes old sessions and requires a password change", async () => {
    const fixture = await createOrganization();
    const adminCookie = await createSession(fixture.adminId);
    const oldPmCookie = await createSession(fixture.pmId);
    const ownerCookie = await createSession(fixture.ownerId);
    const reset = await requestAs(
      adminCookie,
      `/api/admin/users/${fixture.pmId}/reset-password`,
      "POST",
      {
        reason: "The project manager cannot access their account",
      },
    );
    await expectStatus(reset, 200);
    expect(reset.headers.get("Cache-Control")).toBe("no-store");
    const payload = (await reset.json()) as {
      user: { id: string; mustChangePassword: boolean };
      temporaryPassword: string;
    };
    expect(payload.user).toEqual({
      id: fixture.pmId,
      mustChangePassword: true,
    });
    expect(payload.temporaryPassword).toHaveLength(32);
    const revokedSession = await requestAs(oldPmCookie, "/api/auth/session");
    expect(await revokedSession.json()).toMatchObject({ authenticated: false });

    const login = await requestAs("", "/api/auth/login", "POST", {
      email: `${fixture.pmId}@test.invalid`,
      password: payload.temporaryPassword,
    });
    await expectStatus(login, 200);
    expect(await login.json()).toMatchObject({
      authenticated: true,
      actor: { id: fixture.pmId, mustChangePassword: true },
    });
    const privilegedSelfReset = await requestAs(
      adminCookie,
      `/api/admin/users/${fixture.adminId}/reset-password`,
      "POST",
      { reason: "Self reset test" },
    );
    await expectStatus(privilegedSelfReset, 403);
    const clientReset = await requestAs(
      ownerCookie,
      `/api/admin/users/${fixture.pmId}/reset-password`,
      "POST",
      { reason: "Unauthorized reset test" },
    );
    await expectStatus(clientReset, 403);
  });

  it("lets admins provision client members and reset a client password", async () => {
    const fixture = await createOrganization();
    const adminCookie = await createSession(fixture.adminId);
    const added = await requestAs(
      adminCookie,
      `/api/orgs/${fixture.organizationId}/members`,
      "POST",
      {
        email: "new-member@test.invalid",
        displayName: "New Client Member",
        canSubmit: true,
        canApprove: false,
      },
    );
    await expectStatus(added, 201);
    const created = (await added.json()) as {
      member: { id: string; email: string };
      temporaryPassword: string;
    };
    expect(created.member.email).toBe("new-member@test.invalid");
    expect(created.temporaryPassword).toHaveLength(32);

    const listing = await requestAs(
      adminCookie,
      `/api/orgs/${fixture.organizationId}/members`,
    );
    await expectStatus(listing, 200);
    expect(
      ((await listing.json()) as { members: { id: string }[] }).members,
    ).toContainEqual(expect.objectContaining({ id: created.member.id }));

    const permissionChange = await requestAs(
      adminCookie,
      `/api/orgs/${fixture.organizationId}/members/${created.member.id}/permissions`,
      "PATCH",
      {
        canSubmit: false,
        canApprove: true,
        canManageMembers: false,
        canManageBilling: true,
      },
    );
    await expectStatus(permissionChange, 200);
    const unchangedPermissions = await requestAs(
      adminCookie,
      `/api/orgs/${fixture.organizationId}/members/${created.member.id}/permissions`,
      "PATCH",
      {
        canSubmit: false,
        canApprove: true,
        canManageMembers: false,
        canManageBilling: true,
      },
    );
    await expectStatus(unchangedPermissions, 200);
    const permissionEmails = await env.DB.prepare(`SELECT json_extract(payload_json,'$.userId') AS user_id
      FROM notification_outbox
      WHERE organization_id=? AND event_key LIKE 'workflow:permission_changed:%'
      ORDER BY created_at DESC`)
      .bind(fixture.organizationId)
      .all<{ user_id: string }>();
    const permissionRecipients = permissionEmails.results.map(({ user_id }) => user_id);
    expect(permissionRecipients).toContain(fixture.adminId);
    expect(permissionRecipients).toContain(fixture.ownerId);
    expect(permissionRecipients).not.toContain(created.member.id);
    expect(await env.DB.prepare(`SELECT COUNT(*) AS count FROM notifications
      WHERE organization_id=? AND user_id=? AND event_key LIKE 'permission:%'`)
      .bind(fixture.organizationId, created.member.id)
      .first<number>("count")).toBe(0);
    const ownerCookie = await createSession(fixture.ownerId);
    const [adminInboxResponse, ownerInboxResponse] = await Promise.all([
      requestAs(adminCookie, "/api/notifications"),
      requestAs(ownerCookie, "/api/notifications"),
    ]);
    const adminInbox = (await adminInboxResponse.json()) as { notifications: { event_key: string; title: string }[] };
    const ownerInbox = (await ownerInboxResponse.json()) as { notifications: { event_key: string; title: string }[] };
    expect(adminInbox.notifications).toContainEqual(expect.objectContaining({
      event_key: expect.stringMatching(/^permission:/),
      title: "Workspace member permissions changed",
    }));
    expect(ownerInbox.notifications).toContainEqual(expect.objectContaining({
      event_key: expect.stringMatching(/^permission:/),
      title: "Workspace member permissions changed",
    }));

    const ownerPermissionEvent = await env.DB.prepare(`SELECT event_key FROM notification_outbox
      WHERE organization_id=? AND json_extract(payload_json,'$.userId')=?
        AND json_extract(payload_json,'$.workflowEvent')='permission_changed'
      ORDER BY created_at DESC LIMIT 1`)
      .bind(fixture.organizationId, fixture.ownerId)
      .first<{ event_key: string }>();
    expect(ownerPermissionEvent).toBeTruthy();
    await env.DB.batch([
      env.DB.prepare("UPDATE memberships SET client_role='member' WHERE organization_id=? AND user_id=?")
        .bind(fixture.organizationId, fixture.ownerId),
      env.DB.prepare("UPDATE notification_outbox SET created_at='2000-01-01T00:00:00.000Z',next_attempt_at=NULL WHERE event_key=?")
        .bind(ownerPermissionEvent!.event_key),
    ]);
    await studioScheduled({ ...env, APP_MODE: "development" }, "manual");
    expect(await env.DB.prepare("SELECT state,payload_json,last_error FROM notification_outbox WHERE event_key=?")
      .bind(ownerPermissionEvent!.event_key)
      .first()).toEqual({
        state: "skipped",
        payload_json: "{}",
        last_error: "recipient_no_longer_authorized",
      });

    const reset = await requestAs(
      adminCookie,
      `/api/admin/users/${created.member.id}/reset-password`,
      "POST",
      {
        reason: "The client member cannot sign in",
      },
    );
    await expectStatus(reset, 200);
    const temporaryPassword = (
      (await reset.json()) as {
        user: { mustChangePassword: boolean };
        temporaryPassword: string;
      }
    ).temporaryPassword;
    const login = await requestAs("", "/api/auth/login", "POST", {
      email: created.member.email,
      password: temporaryPassword,
    });
    await expectStatus(login, 200);
    expect(await login.json()).toMatchObject({
      authenticated: true,
      actor: {
        id: created.member.id,
        globalRole: "client",
        mustChangePassword: true,
      },
    });
  });

  it("gives one temporary backup PM scoped access and records the assignment history", async () => {
    const fixture = await createOrganization();
    const backupId = newId();
    await env.DB.prepare(
      `INSERT INTO app_users (id, email, display_name, global_role) VALUES (?, ?, 'Backup PM', 'pm')`,
    )
      .bind(backupId, `${backupId}@test.invalid`)
      .run();
    const adminCookie = await createSession(fixture.adminId);
    const backupCookie = await createSession(backupId);
    const assigned = await requestAs(
      adminCookie,
      `/api/admin/orgs/${fixture.organizationId}/pm-assignments`,
      "POST",
      {
        pmUserId: backupId,
        assignmentRole: "backup",
        reason: "Cover while the primary PM is away",
      },
    );
    await expectStatus(assigned, 201);
    const requests = await requestAs(
      backupCookie,
      `/api/orgs/${fixture.organizationId}/requests`,
    );
    await expectStatus(requests, 200);
    const history = await requestAs(
      adminCookie,
      `/api/admin/orgs/${fixture.organizationId}/history`,
    );
    await expectStatus(history, 200);
    const assignments = (
      (await history.json()) as {
        pmAssignments: {
          pm_user_id: string;
          assignment_role: string;
          ends_at: string | null;
        }[];
      }
    ).pmAssignments;
    expect(assignments).toContainEqual(
      expect.objectContaining({
        pm_user_id: backupId,
        assignment_role: "backup",
        ends_at: null,
      }),
    );

    const ended = await requestAs(
      adminCookie,
      `/api/admin/orgs/${fixture.organizationId}/pm-assignments/backup/end`,
      "POST",
      {
        reason: "Primary PM has returned",
      },
    );
    await expectStatus(ended, 200);
    const revokedScope = await requestAs(
      backupCookie,
      `/api/orgs/${fixture.organizationId}/requests`,
    );
    await expectStatus(revokedScope, 404);
  });

  it("reorders a queue larger than one hundred items and rejects an incomplete order", async () => {
    const fixture = await createOrganization();
    const ids = Array.from({ length: 101 }, () => newId());
    await env.DB.batch(
      ids.map((id, index) =>
        env.DB.prepare(
          `INSERT INTO requests
      (id, organization_id, project_id, title, status, created_by, updated_by, queue_position)
      VALUES (?, ?, ?, ?, 'queued', ?, ?, ?)`,
        ).bind(
          id,
          fixture.organizationId,
          fixture.projectId,
          `Queued item ${index + 1}`,
          fixture.ownerId,
          fixture.ownerId,
          index + 1,
        ),
      ),
    );
    const pmCookie = await createSession(fixture.pmId);
    const reorderedIds = [...ids].reverse();
    const reordered = await requestAs(
      pmCookie,
      `/api/orgs/${fixture.organizationId}/requests/reorder`,
      "POST",
      { requestIds: reorderedIds },
    );
    await expectStatus(reordered, 200);
    const orderedRows = await env.DB.prepare(
      `SELECT id FROM requests WHERE organization_id = ? AND status = 'queued' ORDER BY queue_position`,
    )
      .bind(fixture.organizationId)
      .all<{ id: string }>();
    expect(orderedRows.results.map((row) => row.id)).toEqual(reorderedIds);

    const incomplete = await requestAs(
      pmCookie,
      `/api/orgs/${fixture.organizationId}/requests/reorder`,
      "POST",
      { requestIds: reorderedIds.slice(1) },
    );
    await expectStatus(incomplete, 409);
  });

  it("requires the evidence-recording action for review states even when custom transitions are enabled", async () => {
    const fixture = await createOrganization();
    const requestId = await createRequest(fixture, "pm_review");
    const cookie = await createSession(fixture.pmId);
    const version = await env.DB.prepare(
      "SELECT version FROM requests WHERE id=?",
    )
      .bind(requestId)
      .first<number>("version");
    const requiredActions = {
      brief_ready: "use_brief_submission_action",
      internal_review: "use_task_review_action",
      client_review: "use_delivery_review_action",
      approved: "use_approval_decision_action",
      revision_requested: "use_approval_decision_action",
    };
    await env.DB.batch(
      Object.keys(requiredActions).map((status) =>
        env.DB.prepare(
          `
      INSERT INTO workflow_transitions (organization_id, from_status, to_status, actor_role, client_visible, enabled)
      VALUES (?, 'pm_review', ?, 'pm', 0, 1)
    `,
        ).bind(fixture.organizationId, status),
      ),
    );
    for (const [toStatus, error] of Object.entries(requiredActions)) {
      const result = await requestAs(
        cookie,
        `/api/orgs/${fixture.organizationId}/requests/${requestId}/transition`,
        "POST",
        {
          toStatus,
          expectedVersion: version,
        },
      );
      await expectStatus(result, 409);
      expect(await result.json()).toEqual({ error });
    }
    expect(
      await env.DB.prepare("SELECT status,version FROM requests WHERE id=?")
        .bind(requestId)
        .first(),
    ).toEqual({ status: "pm_review", version });
  });

  it("lets a client request written changes to the brief before work is queued", async () => {
    const fixture = await createOrganization();
    const requestId = await createRequest(fixture, "pm_review");
    const path = `/api/orgs/${fixture.organizationId}/requests/${requestId}`;
    const [pm, client] = await Promise.all([createSession(fixture.pmId), createSession(fixture.ownerId)]);
    await env.DB.prepare(`INSERT INTO workflow_transitions
      (organization_id, from_status, to_status, actor_role, client_visible, enabled) VALUES
      (?, 'pm_review', 'brief_ready', 'pm', 1, 1),
      (?, 'brief_ready', 'revision_requested', 'client_owner', 1, 1),
      (?, 'revision_requested', 'brief_ready', 'pm', 1, 1)`)
      .bind(fixture.organizationId, fixture.organizationId, fixture.organizationId).run();

    const first = await requestAs(pm, `${path}/briefs`, "POST", { content: "Original direction for this client project." });
    await expectStatus(first, 201);
    const pending = await requestAs(client, `${path}/approvals`);
    const { approvals } = await pending.json() as { approvals: Array<{ id: string; version: number }> };
    const decision = await requestAs(client, `${path}/approvals/${approvals[0]!.id}/decision`, "POST", {
      decision: "revision_requested", note: "Please focus on the new audience.", expectedRequestVersion: approvals[0]!.version,
    });
    await expectStatus(decision, 200);
    const revised = await requestAs(pm, `${path}/briefs`, "POST", { content: "Revised direction for the new client audience." });
    await expectStatus(revised, 201);
    const history = await requestAs(client, `${path}/approvals`);
    await expectStatus(history, 200);
    expect(await history.json()).toMatchObject({ approvals: expect.arrayContaining([
      expect.objectContaining({ state: "revision_requested", decision_note: "Please focus on the new audience." }),
      expect.objectContaining({ state: "pending", approval_kind: "first_brief" }),
    ]) });
    const detail = await requestAs(client, path);
    expect(await detail.json()).toMatchObject({ request: { status: "brief_ready", nextAction: { owner: "client", kind: "review_brief", canAct: true } } });
  });

  it("runs a request from client submission through brief approval, specialist revision and final handoff", async () => {
    const fixture = await createOrganization({ plan: "foundation" });
    const specialistId = newId();
    let requestId = "";
    await env.DB.prepare(
      `INSERT INTO app_users (id, email, display_name, global_role) VALUES (?, ?, 'Test Specialist', 'specialist')`,
    )
      .bind(specialistId, `${specialistId}@test.invalid`)
      .run();
    await env.DB.prepare(
      `INSERT INTO studio_team_members (team_id, specialist_user_id, added_by) VALUES (?, ?, ?)`,
    )
      .bind(fixture.teamId, specialistId, fixture.adminId)
      .run();
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO workflow_transitions (organization_id, from_status, to_status, actor_role, client_visible, enabled) VALUES
        (?, 'draft', 'submitted', 'client_owner', 1, 1), (?, 'submitted', 'pm_review', 'pm', 0, 1),
        (?, 'pm_review', 'brief_ready', 'pm', 1, 1), (?, 'brief_ready', 'queued', 'pm', 1, 1),
        (?, 'internal_review', 'client_review', 'pm', 1, 1), (?, 'client_review', 'approved', 'client_owner', 1, 1),
        (?, 'client_review', 'revision_requested', 'client_owner', 1, 1), (?, 'revision_requested', 'in_progress', 'pm', 0, 1),
        (?, 'in_progress', 'internal_review', 'specialist', 0, 1), (?, 'approved', 'delivered', 'pm', 1, 1),
        (?, 'internal_review', 'in_progress', 'pm', 0, 1),
        (?, 'client_review', 'delivered', 'pm', 0, 1)`,
      ).bind(...Array.from({ length: 12 }, () => fixture.organizationId)),
    ]);
    const clientCookie = await createSession(fixture.ownerId);
    const pmCookie = await createSession(fixture.pmId);
    const specialistCookie = await createSession(specialistId);

    const requestPath = `/api/orgs/${fixture.organizationId}/requests`;
    const draft = {
      projectId: fixture.projectId,
      title: "Launch page",
      serviceType: "Web design",
    };
    const unconfigured = await requestAs(
      clientCookie,
      requestPath,
      "POST",
      draft,
    );
    expect(await unconfigured.json()).toMatchObject({
      error: "agreement_services_unconfigured",
    });
    await env.DB.prepare(
      `
      UPDATE agreements SET terms_json=json_set(terms_json,'$.services',json_array('Web design')),version=version+1
      WHERE organization_id=? AND kind='base'
    `,
    )
      .bind(fixture.organizationId)
      .run();
    const available = await requestAs(
      clientCookie,
      `/api/orgs/${fixture.organizationId}/pools`,
    );
    expect(await available.json()).toMatchObject({
      pools: [{ services: ["Web design"] }],
    });
    const unlisted = await requestAs(clientCookie, requestPath, "POST", {
      ...draft,
      serviceType: "Unlisted service",
    });
    expect(await unlisted.json()).toMatchObject({
      error: "service_not_in_agreement",
    });

    const submitted = await requestAs(
      clientCookie,
      `/api/orgs/${fixture.organizationId}/requests`,
      "POST",
      {
        projectId: fixture.projectId,
        title: "Launch page",
        summary: "A clear first draft for the launch.",
        objective: "Help new customers understand the new product.",
        serviceType: "Web design",
        priority: "normal",
        desiredTiming: "Flexible",
        references: [],
        submit: true,
      },
    );
    await expectStatus(submitted, 201);
    let request = (
      (await submitted.json()) as {
        request: { id: string; version: number; status: string };
      }
    ).request;
    requestId = request.id;
    const submissionMail = await env.DB.prepare(`SELECT payload_json FROM notification_outbox
      WHERE event_key=?`).bind(`workflow:request_submitted:${requestId}:${fixture.pmId}`)
      .first<{ payload_json: string }>();
    expect(JSON.parse(submissionMail!.payload_json)).toMatchObject({
      to: `${fixture.pmId}@test.invalid`,
      workflowEvent: "request_submitted",
      requestId,
      path: `/app/clients/${fixture.organizationId}/requests/${requestId}`,
    });
    const actionFor = async (cookie: string) => {
      const detailResponse = await requestAs(cookie, `${requestPath}/${requestId}`);
      await expectStatus(detailResponse, 200);
      const detail = (await detailResponse.json() as { request: { nextAction: unknown } }).request;
      const listResponse = await requestAs(cookie, requestPath);
      await expectStatus(listResponse, 200);
      const listed = (await listResponse.json() as { requests: { id: string; nextAction: unknown }[] }).requests.find((item) => item.id === requestId);
      expect(listed?.nextAction).toEqual(detail.nextAction);
      return detail.nextAction;
    };
    expect(await actionFor(clientCookie)).toMatchObject({ owner: "studio", canAct: false });
    expect(request.status).toBe("submitted");
    const storedRequest = await env.DB.prepare(
      `SELECT status, version FROM requests WHERE organization_id = ? AND id = ?`,
    )
      .bind(fixture.organizationId, requestId)
      .first<{ status: string; version: number }>();
    expect({ status: request.status, version: request.version }).toEqual(
      storedRequest,
    );

    const reviewed = await requestAs(
      pmCookie,
      `/api/orgs/${fixture.organizationId}/requests/${requestId}/transition`,
      "POST",
      { toStatus: "pm_review", expectedVersion: request.version },
    );
    await expectStatus(reviewed, 200);
    request = ((await reviewed.json()) as { request: typeof request }).request;
    const briefResponse = await requestAs(
      pmCookie,
      `/api/orgs/${fixture.organizationId}/requests/${requestId}/briefs`,
      "POST",
      {
        content:
          "Goal: help new customers understand the product. Audience: first-time visitors. Direction: lead with the primary benefit, then show the proof points and next step.",
      },
    );
    await expectStatus(briefResponse, 201);
    const briefMail = await env.DB.prepare(`SELECT payload_json FROM notification_outbox
      WHERE organization_id=? AND json_extract(payload_json,'$.requestId')=?
        AND json_extract(payload_json,'$.workflowEvent')='brief_ready'`)
      .bind(fixture.organizationId, requestId).first<{ payload_json: string }>();
    expect(JSON.parse(briefMail!.payload_json)).toMatchObject({
      to: `${fixture.ownerId}@test.invalid`,
      workflowEvent: "brief_ready",
    });
    const firstApprovals = await requestAs(
      clientCookie,
      `/api/orgs/${fixture.organizationId}/requests/${requestId}/approvals`,
    );
    const firstApproval = (
      (await firstApprovals.json()) as {
        approvals: { id: string; version: number; approval_kind: string }[];
      }
    ).approvals[0]!;
    expect(firstApproval.approval_kind).toBe("first_brief");
    const prematureQueue = await requestAs(
      pmCookie,
      `/api/orgs/${fixture.organizationId}/requests/${requestId}/transition`,
      "POST",
      { toStatus: "queued", expectedVersion: firstApproval.version },
    );
    await expectStatus(prematureQueue, 409);
    expect(await prematureQueue.json()).toEqual({ error: "approval_required_for_transition" });
    expect(await actionFor(clientCookie)).toMatchObject({ owner: "client", kind: "review_brief", canAct: true });
    const memberId = newId();
    await env.DB.batch([
      env.DB.prepare("INSERT INTO app_users (id, email, display_name, global_role) VALUES (?, ?, 'Read only client', 'client')").bind(memberId, `${memberId}@test.invalid`),
      env.DB.prepare("INSERT INTO memberships (organization_id, user_id, client_role, can_submit, can_approve, can_manage_members, invited_by) VALUES (?, ?, 'member', 0, 0, 0, ?)").bind(fixture.organizationId, memberId, fixture.adminId),
    ]);
    const memberCookie = await createSession(memberId);
    expect(await actionFor(memberCookie)).toMatchObject({ owner: "client", kind: "review_brief", canAct: false });
    const approverId = newId();
    await env.DB.batch([
      env.DB.prepare("INSERT INTO app_users (id,email,display_name,global_role) VALUES (?,?,'Review approver','client')")
        .bind(approverId, `${approverId}@test.invalid`),
      env.DB.prepare("INSERT INTO memberships (organization_id,user_id,client_role,can_submit,can_approve,can_manage_billing,invited_by) VALUES (?,?,'member',1,1,0,?)")
        .bind(fixture.organizationId, approverId, fixture.adminId),
    ]);
    const firstDecision = await requestAs(
      clientCookie,
      `/api/orgs/${fixture.organizationId}/requests/${requestId}/approvals/${firstApproval.id}/decision`,
      "POST",
      { decision: "approved", expectedRequestVersion: firstApproval.version },
    );
    await expectStatus(firstDecision, 200);
    expect(await actionFor(clientCookie)).toMatchObject({ owner: "studio", canAct: false });
    const queued = await requestAs(
      pmCookie,
      `/api/orgs/${fixture.organizationId}/requests/${requestId}/transition`,
      "POST",
      { toStatus: "queued", expectedVersion: firstApproval.version },
    );
    await expectStatus(queued, 200);
    const queuedRequest = (
      (await queued.json()) as { request: { version: number } }
    ).request;
    const allocation = await requestAs(
      pmCookie,
      `/api/orgs/${fixture.organizationId}/requests/${requestId}/allocate`,
      "POST",
      { expectedVersion: queuedRequest.version },
    );
    await expectStatus(allocation, 201);

    const taskResult = await requestAs(
      pmCookie,
      `/api/orgs/${fixture.organizationId}/requests/${requestId}/tasks`,
      "POST",
      {
        title: "Design the launch page",
        internalScope:
          "Use the approved brief and the supplied product references.",
        specialistIds: [specialistId],
      },
    );
    await expectStatus(taskResult, 201);
    const taskId = ((await taskResult.json()) as { task: { id: string } }).task
      .id;
    const taskAssignmentMail = await env.DB.prepare(`SELECT payload_json FROM notification_outbox
      WHERE organization_id=? AND json_extract(payload_json,'$.requestId')=?
        AND json_extract(payload_json,'$.workflowEvent')='task_assigned'`)
      .bind(fixture.organizationId, requestId).all<{ payload_json: string }>();
    expect(taskAssignmentMail.results).toHaveLength(1);
    expect(JSON.parse(taskAssignmentMail.results[0]!.payload_json)).toMatchObject({
      to: `${specialistId}@test.invalid`,
      workflowEvent: "task_assigned",
      taskId,
    });
    expect(taskAssignmentMail.results[0]!.payload_json).not.toContain("approved brief");
    await expectStatus(await requestAs(specialistCookie,
      `/api/orgs/${fixture.organizationId}/tasks/${taskId}`, "PATCH",
      { status: "blocked", blockReason: "Waiting on client assets" }), 200);
    const blockedMail = await env.DB.prepare(`SELECT payload_json FROM notification_outbox
      WHERE organization_id=? AND json_extract(payload_json,'$.requestId')=?
        AND json_extract(payload_json,'$.workflowEvent')='task_blocked'`)
      .bind(fixture.organizationId, requestId).first<{ payload_json: string }>();
    expect(JSON.parse(blockedMail!.payload_json)).toMatchObject({
      to: `${fixture.pmId}@test.invalid`,
      workflowEvent: "task_blocked",
    });
    expect(blockedMail!.payload_json).not.toContain("Waiting on client assets");
    await expectStatus(await requestAs(specialistCookie,
      `/api/orgs/${fixture.organizationId}/tasks/${taskId}`, "PATCH",
      { status: "in_progress", expectedVersion: 2 }), 200);
    const specialistSubmission = await requestAs(
      specialistCookie,
      `/api/orgs/${fixture.organizationId}/tasks/${taskId}`,
      "PATCH",
      { status: "submitted" },
    );
    await expectStatus(specialistSubmission, 200);

    const awaitingReview = await env.DB.prepare(
      "SELECT version FROM requests WHERE id=?",
    )
      .bind(requestId)
      .first<number>("version");
    const returnToProduction = () =>
      requestAs(
        pmCookie,
        `/api/orgs/${fixture.organizationId}/requests/${requestId}/transition`,
        "POST",
        {
          toStatus: "in_progress",
          expectedVersion: awaitingReview,
          reason: "Improve the first design proof",
        },
      );
    expect(
      (await Promise.all([returnToProduction(), returnToProduction()]))
        .map(({ status }) => status)
        .sort(),
    ).toEqual([200, 409]);
    const returnedMail = await env.DB.prepare(`SELECT payload_json FROM notification_outbox
      WHERE organization_id=? AND json_extract(payload_json,'$.requestId')=?
        AND json_extract(payload_json,'$.workflowEvent')='task_returned'`)
      .bind(fixture.organizationId, requestId).first<{ payload_json: string }>();
    expect(JSON.parse(returnedMail!.payload_json)).toMatchObject({
      to: `${specialistId}@test.invalid`,
      workflowEvent: "task_returned",
    });
    expect(returnedMail!.payload_json).not.toContain("Improve the first design proof");
    expect(
      await env.DB.prepare(
        "SELECT status,review_url FROM specialist_tasks WHERE id=?",
      )
        .bind(taskId)
        .first(),
    ).toEqual({ status: "in_progress", review_url: null });
    expect(
      await env.DB.prepare(
        "SELECT COUNT(*) AS n FROM audit_events WHERE action='specialist_task_reopened_for_revision' AND subject_id=?",
      )
        .bind(taskId)
        .first<number>("n"),
    ).toBe(1);
    await expectStatus(
      await requestAs(
        specialistCookie,
        `/api/orgs/${fixture.organizationId}/tasks/${taskId}`,
        "PATCH",
        {
          status: "submitted",
          reviewUrl: "https://www.figma.com/design/first-review/Launch",
        },
      ),
      200,
    );
    const deliveryPath = `/api/orgs/${fixture.organizationId}/requests/${requestId}/submit-deliverable`;
    const deliveryVersion = await env.DB.prepare("SELECT version FROM requests WHERE id=?").bind(requestId).first<number>("version");
    const staleVersion = await requestAs(pmCookie, deliveryPath, "POST", {
      links: ["https://www.figma.com/design/first-review/Launch"], expectedVersion: deliveryVersion! - 1,
    });
    await expectStatus(staleVersion, 409);
    expect(await staleVersion.json()).toEqual({ error: "request_changed_or_stale" });
    const staleLinks = await requestAs(pmCookie, deliveryPath, "POST", {
      links: ["https://www.figma.com/design/stale-review/Launch"],
    });
    await expectStatus(staleLinks, 409);
    expect(await staleLinks.json()).toEqual({
      error: "delivery_links_or_tasks_changed",
    });
    expect(
      await env.DB.prepare(
        "SELECT COUNT(*) AS n FROM approvals WHERE request_id=? AND approval_kind='deliverable'",
      )
        .bind(requestId)
        .first<number>("n"),
    ).toBe(0);
    const firstDelivery = await requestAs(pmCookie, deliveryPath, "POST", {
      links: ["https://www.figma.com/design/first-review/Launch"],
      expectedVersion: deliveryVersion,
    });
    await expectStatus(firstDelivery, 201);
    const firstDeliveryApproval = (await firstDelivery.json()) as { approval: { id: string } };
    const deliveryMail = await env.DB.prepare(`SELECT json_extract(payload_json,'$.userId') AS user_id,payload_json FROM notification_outbox
      WHERE organization_id=? AND json_extract(payload_json,'$.requestId')=?
        AND json_extract(payload_json,'$.workflowEvent')='deliverable_shared'`)
      .bind(fixture.organizationId, requestId).all<{ user_id: string; payload_json: string }>();
    expect(deliveryMail.results.map((item) => item.user_id).sort()).toEqual([fixture.ownerId, approverId].sort());
    expect(JSON.parse(deliveryMail.results.find((item) => item.user_id === fixture.ownerId)!.payload_json)).toMatchObject({
      to: `${fixture.ownerId}@test.invalid`,
      workflowEvent: "deliverable_shared",
      eventId: firstDeliveryApproval.approval.id,
    });
    const revokedApproverEvent = `workflow:deliverable_shared:${firstDeliveryApproval.approval.id}:${approverId}`;
    await env.DB.batch([
      env.DB.prepare("UPDATE memberships SET can_approve=0 WHERE organization_id=? AND user_id=?")
        .bind(fixture.organizationId, approverId),
      env.DB.prepare("UPDATE notification_outbox SET created_at='2000-01-01T00:00:00.000Z',next_attempt_at=NULL WHERE event_key=?")
        .bind(revokedApproverEvent),
    ]);
    await studioScheduled({ ...env, APP_MODE: "development" }, "manual");
    expect(await env.DB.prepare("SELECT state,payload_json FROM notification_outbox WHERE event_key=?")
      .bind(revokedApproverEvent).first()).toEqual({ state: "skipped", payload_json: "{}" });
    expect(await env.DB.prepare(`SELECT COUNT(*) AS count FROM notifications
      WHERE organization_id=? AND request_id=? AND user_id=? AND event_key=?`)
      .bind(fixture.organizationId, requestId, memberId,
        `request:${requestId}:version:${deliveryVersion! + 1}:${memberId}`)
      .first<number>("count")).toBe(0);
    expect(await actionFor(clientCookie)).toMatchObject({ owner: "client", kind: "review_deliverable", canAct: true });
    expect(await actionFor(memberCookie)).toMatchObject({ owner: "client", kind: "review_deliverable", canAct: false });
    await env.DB.prepare("UPDATE workflow_transitions SET enabled=0 WHERE organization_id=? AND from_status='client_review' AND actor_role='client_owner'").bind(fixture.organizationId).run();
    expect(await actionFor(clientCookie)).toMatchObject({ owner: "studio", canAct: false, label: expect.stringContaining("enable") });
    await env.DB.prepare("UPDATE workflow_transitions SET enabled=1 WHERE organization_id=? AND from_status='client_review' AND actor_role='client_owner'").bind(fixture.organizationId).run();
    const blockedDelivery = await requestAs(
      pmCookie,
      `/api/orgs/${fixture.organizationId}/requests/${requestId}/transition`,
      "POST",
      {
        toStatus: "delivered",
        expectedVersion: await env.DB.prepare(
          "SELECT version FROM requests WHERE id=?",
        )
          .bind(requestId)
          .first<number>("version"),
      },
    );
    expect(blockedDelivery.status).toBe(409);
    expect(await blockedDelivery.json()).toEqual({
      error: "delivery_requires_client_approval",
    });
    let deliverableApproval = (
      (await requestAs(
        clientCookie,
        `/api/orgs/${fixture.organizationId}/requests/${requestId}/approvals`,
      ).then((response) => response.json())) as {
        approvals: { id: string; version: number; approval_kind: string }[];
      }
    ).approvals.find((approval) => approval.approval_kind === "deliverable")!;
    const noFeedback = await requestAs(
      clientCookie,
      `/api/orgs/${fixture.organizationId}/requests/${requestId}/approvals/${deliverableApproval.id}/decision`,
      "POST",
      {
        decision: "revision_requested",
        expectedRequestVersion: deliverableApproval.version,
      },
    );
    expect(await noFeedback.json()).toEqual({
      error: "revision_reason_required",
    });
    const feedbackPath = `/api/orgs/${fixture.organizationId}/requests/${requestId}/approvals/${deliverableApproval.id}/decision`;
    const loomUrl = "https://www.loom.com/share/demofeedback";
    await expectStatus(
      await requestAs(clientCookie, feedbackPath, "POST", {
        decision: "revision_requested",
        loomUrl: "https://loom.example.test/share/demo",
        expectedRequestVersion: deliverableApproval.version,
      }),
      400,
    );
    const revision = await requestAs(clientCookie, feedbackPath, "POST", {
      decision: "revision_requested",
      loomUrl,
      expectedRequestVersion: deliverableApproval.version,
    });
    await expectStatus(revision, 200);
    const decisionMail = await env.DB.prepare(`SELECT json_extract(payload_json,'$.userId') AS user_id,payload_json FROM notification_outbox
      WHERE organization_id=? AND json_extract(payload_json,'$.requestId')=?
        AND json_extract(payload_json,'$.workflowEvent')='client_decision'
        AND json_extract(payload_json,'$.eventId')=?`)
      .bind(fixture.organizationId, requestId, deliverableApproval.id)
      .all<{ user_id: string; payload_json: string }>();
    expect(decisionMail.results.map((item) => item.user_id).sort()).toEqual([fixture.pmId, specialistId].sort());
    expect(decisionMail.results.every((item) => !item.payload_json.includes(loomUrl))).toBe(true);
    let currentRequest = (
      (await requestAs(
        pmCookie,
        `/api/orgs/${fixture.organizationId}/requests`,
      ).then((response) => response.json())) as {
        requests: { id: string; version: number; status: string }[];
      }
    ).requests.find((item) => item.id === requestId)!;
    expect(currentRequest.status).toBe("revision_requested");
    const restart = await requestAs(
      pmCookie,
      `/api/orgs/${fixture.organizationId}/requests/${requestId}/transition`,
      "POST",
      {
        toStatus: "in_progress",
        expectedVersion: currentRequest.version,
        reason: "Revision requested by client",
      },
    );
    await expectStatus(restart, 200);
    const resubmittedTask = await requestAs(
      specialistCookie,
      `/api/orgs/${fixture.organizationId}/tasks/${taskId}`,
      "PATCH",
      { status: "submitted" },
    );
    await expectStatus(resubmittedTask, 200);

    const secondFileId = newId();
    const secondObjectKey = `org/${fixture.organizationId}/request/${requestId}/${secondFileId}`;
    await env.FILES.put(secondObjectKey, new Uint8Array([68, 69, 70]));
    await env.DB.prepare(
      `INSERT INTO file_versions (id, organization_id, request_id, uploader_user_id, object_key, original_name,
      media_type, byte_size, scan_state, client_visible) VALUES (?, ?, ?, ?, ?, 'launch-v2.pdf', 'application/pdf', 3, 'clean', 1)`,
    )
      .bind(
        secondFileId,
        fixture.organizationId,
        requestId,
        fixture.pmId,
        secondObjectKey,
      )
      .run();
    const secondDelivery = await requestAs(pmCookie, deliveryPath, "POST", {
      links: [],
    });
    await expectStatus(secondDelivery, 201);
    const snapshots = (await requestAs(
      clientCookie,
      `/api/orgs/${fixture.organizationId}/requests/${requestId}/approvals`,
    ).then((response) => response.json())) as {
      approvals: {
        deliverables: { url: string }[];
        feedback_loom_url: string | null;
      }[];
    };
    expect(
      snapshots.approvals
        .flatMap((approval) => approval.deliverables.map((item) => item.url))
        .sort(),
    ).toEqual(["https://www.figma.com/design/first-review/Launch"]);
    expect(
      snapshots.approvals.find((approval) => approval.feedback_loom_url),
    ).toMatchObject({ feedback_loom_url: loomUrl });
    expect(
      await (
        await requestAs(
          specialistCookie,
          `/api/orgs/${fixture.organizationId}/requests/${requestId}/approvals`,
        )
      ).json(),
    ).toMatchObject({
      approvals: expect.arrayContaining([
        expect.objectContaining({ feedback_loom_url: loomUrl }),
      ]),
    });

    deliverableApproval = (
      (await requestAs(
        clientCookie,
        `/api/orgs/${fixture.organizationId}/requests/${requestId}/approvals`,
      ).then((response) => response.json())) as {
        approvals: {
          id: string;
          version: number;
          approval_kind: string;
          state: string;
        }[];
      }
    ).approvals.find(
      (approval) =>
        approval.approval_kind === "deliverable" &&
        approval.state === "pending",
    )!;
    const approve = () =>
      requestAs(
        clientCookie,
        `/api/orgs/${fixture.organizationId}/requests/${requestId}/approvals/${deliverableApproval.id}/decision`,
        "POST",
        {
          decision: "approved",
          note: "The final design is approved.",
          expectedRequestVersion: deliverableApproval.version,
        },
      );
    expect(
      (await Promise.all([approve(), approve()]))
        .map(({ status }) => status)
        .sort(),
    ).toEqual([200, 409]);
    const decisions = await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM audit_events WHERE action='approval_decided' AND subject_id=?",
    )
      .bind(deliverableApproval.id)
      .first<number>("n");
    expect(decisions).toBe(1);
    expect(
      await env.DB.prepare("SELECT decision_note FROM approvals WHERE id=?")
        .bind(deliverableApproval.id)
        .first<string>("decision_note"),
    ).toBe("The final design is approved.");
    currentRequest = (
      (await requestAs(
        pmCookie,
        `/api/orgs/${fixture.organizationId}/requests`,
      ).then((response) => response.json())) as {
        requests: { id: string; version: number; status: string }[];
      }
    ).requests.find((item) => item.id === requestId)!;
    await expectStatus(
      await requestAs(
        pmCookie,
        `/api/orgs/${fixture.organizationId}/tasks/${taskId}`,
        "PATCH",
        { status: "complete" },
      ),
      200,
    );
    const delivered = await requestAs(
      pmCookie,
      `/api/orgs/${fixture.organizationId}/requests/${requestId}/transition`,
      "POST",
      { toStatus: "delivered", expectedVersion: currentRequest.version },
    );
    await expectStatus(delivered, 200);
    const finalDeliveryMail = await env.DB.prepare(`SELECT json_extract(payload_json,'$.userId') AS user_id
      FROM notification_outbox WHERE organization_id=? AND json_extract(payload_json,'$.requestId')=?
        AND json_extract(payload_json,'$.workflowEvent')='request_delivered'`)
      .bind(fixture.organizationId, requestId).all<{ user_id: string }>();
    expect(finalDeliveryMail.results.map((item) => item.user_id).sort())
      .toEqual([fixture.ownerId, memberId, approverId].sort());
    expect(await actionFor(clientCookie)).toMatchObject({ owner: "complete", canAct: false });
    expect(await env.DB.prepare(
      "SELECT released_at, release_reason FROM lane_allocations WHERE organization_id=? AND request_id=?",
    ).bind(fixture.organizationId, requestId).first()).toMatchObject({
      released_at: expect.any(String),
      release_reason: "Request delivered",
    });
    const released = await requestAs(
      pmCookie,
      `/api/orgs/${fixture.organizationId}/requests/${requestId}/release-lane`,
      "POST",
      { reason: "Final version delivered" },
    );
    expect(released.status).toBe(200);
    const download = await requestAs(
      clientCookie,
      `/api/orgs/${fixture.organizationId}/files/${secondFileId}/download`,
    );
    expect(download.status).toBe(200);
    expect(new Uint8Array(await download.arrayBuffer())).toEqual(
      new Uint8Array([68, 69, 70]),
    );
  });

  it("lets only admins manage named studio teams and lets PMs read only their own roster", async () => {
    const f = await createOrganization();
    const specialistId = newId();
    await env.DB.prepare(
      `INSERT INTO app_users (id,email,display_name,global_role) VALUES (?,?,'Team designer','specialist')`,
    )
      .bind(specialistId, `${specialistId}@test.invalid`)
      .run();
    const adminCookie = await createSession(f.adminId);
    const pmCookie = await createSession(f.pmId);
    const clientCookie = await createSession(f.ownerId);
    const create = await requestAs(
      adminCookie,
      "/api/admin/studio-teams",
      "POST",
      {
        name: "Brand design",
        pmUserId: f.pmId,
        specialistIds: [specialistId],
        reason: "Create scoped test roster",
      },
    );
    await expectStatus(create, 201);
    const created = (await create.json()) as {
      team: { id: string; version: number };
    };
    const pmTeams = await requestAs(pmCookie, "/api/studio-teams");
    await expectStatus(pmTeams, 200);
    const pmTeamData = (await pmTeams.json()) as {
      teams: {
        id: string;
        members: { id: string; email?: string }[];
        pm_email: string | null;
      }[];
      staff?: unknown[];
    };
    expect(pmTeamData).not.toHaveProperty("staff");
    expect(
      pmTeamData.teams.every(
        (team) =>
          team.pm_email === null &&
          team.members.every((member) => !member.email),
      ),
    ).toBe(true);
    expect(pmTeamData).toMatchObject({
      teams: expect.arrayContaining([
        expect.objectContaining({
          id: created.team.id,
          members: expect.arrayContaining([
            expect.objectContaining({ id: specialistId }),
          ]),
        }),
      ]),
    });
    expect((await requestAs(clientCookie, "/api/studio-teams")).status).toBe(
      403,
    );
    expect(
      (
        await requestAs(pmCookie, "/api/admin/studio-teams", "POST", {
          name: "PM-created team",
          pmUserId: f.pmId,
          specialistIds: [specialistId],
          reason: "Should be denied",
        })
      ).status,
    ).toBe(403);

    const secondSpecialist = newId();
    await env.DB.prepare(
      `INSERT INTO app_users (id,email,display_name,global_role) VALUES (?,?,'Second designer','specialist')`,
    )
      .bind(secondSpecialist, `${secondSpecialist}@test.invalid`)
      .run();
    const update = await requestAs(
      adminCookie,
      `/api/admin/studio-teams/${created.team.id}`,
      "PUT",
      {
        name: "Brand design",
        pmUserId: f.pmId,
        specialistIds: [specialistId, secondSpecialist],
        reason: "Add backup designer",
        expectedVersion: 1,
      },
    );
    await expectStatus(update, 200);
    const rosterAudit = await env.DB.prepare(
      `SELECT before_json, after_json FROM audit_events
      WHERE action='studio_team_updated' AND subject_id=? ORDER BY created_at DESC LIMIT 1`,
    )
      .bind(created.team.id)
      .first<{ before_json: string; after_json: string }>();
    expect(JSON.parse(rosterAudit!.before_json)).toMatchObject({
      specialistIds: [specialistId],
    });
    expect(JSON.parse(rosterAudit!.after_json)).toMatchObject({
      specialistIds: [specialistId, secondSpecialist],
    });
    await env.DB.prepare(
      `UPDATE app_users SET disabled_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?`,
    )
      .bind(secondSpecialist)
      .run();
    const removeDisabled = await requestAs(
      adminCookie,
      `/api/admin/studio-teams/${created.team.id}`,
      "PUT",
      {
        name: "Brand design",
        pmUserId: f.pmId,
        specialistIds: [specialistId],
        reason: "Remove disabled specialist",
        expectedVersion: 2,
      },
    );
    await expectStatus(removeDisabled, 200);
    expect(
      await env.DB.prepare(
        `SELECT COUNT(*) AS count FROM studio_team_members WHERE team_id=? AND specialist_user_id=?`,
      )
        .bind(created.team.id, secondSpecialist)
        .first<number>("count"),
    ).toBe(0);
    const stale = await requestAs(
      adminCookie,
      `/api/admin/studio-teams/${created.team.id}`,
      "PUT",
      {
        name: "Brand design",
        pmUserId: f.pmId,
        specialistIds: [specialistId],
        reason: "Stale edit",
        expectedVersion: 1,
      },
    );
    await expectStatus(stale, 409);
    const archive = await requestAs(
      adminCookie,
      `/api/admin/studio-teams/${created.team.id}/archive`,
      "POST",
      {
        expectedVersion: 3,
        reason: "Archive test team",
      },
    );
    await expectStatus(archive, 200);
    const afterArchive = (await requestAs(pmCookie, "/api/studio-teams").then(
      (response) => response.json(),
    )) as { teams: { id: string }[] };
    expect(afterArchive.teams.some((team) => team.id === created.team.id)).toBe(
      false,
    );
  });

  it("limits PM assignments to active team members while preserving existing assignments", async () => {
    const first = await createOrganization();
    const second = await createOrganization();
    const assignedSpecialist = newId();
    const outsideSpecialist = newId();
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO app_users (id,email,display_name,global_role) VALUES (?,?,'Assigned designer','specialist')`,
      ).bind(assignedSpecialist, `${assignedSpecialist}@test.invalid`),
      env.DB.prepare(
        `INSERT INTO app_users (id,email,display_name,global_role) VALUES (?,?,'Outside designer','specialist')`,
      ).bind(outsideSpecialist, `${outsideSpecialist}@test.invalid`),
    ]);
    const firstAdmin = await createSession(first.adminId);
    const secondAdmin = await createSession(second.adminId);
    const firstRoster = await requestAs(
      firstAdmin,
      `/api/admin/studio-teams/${first.teamId}`,
      "PUT",
      {
        name: `Team ${first.teamId}`,
        pmUserId: first.pmId,
        specialistIds: [assignedSpecialist],
        reason: "Add eligible designer",
        expectedVersion: 1,
      },
    );
    await expectStatus(firstRoster, 200);
    const secondRoster = await requestAs(
      secondAdmin,
      `/api/admin/studio-teams/${second.teamId}`,
      "PUT",
      {
        name: `Team ${second.teamId}`,
        pmUserId: second.pmId,
        specialistIds: [outsideSpecialist],
        reason: "Add different PM designer",
        expectedVersion: 1,
      },
    );
    await expectStatus(secondRoster, 200);

    const pmCookie = await createSession(first.pmId);
    const specialists = (await requestAs(
      pmCookie,
      `/api/orgs/${first.organizationId}/specialists`,
    ).then((response) => response.json())) as { specialists: { id: string }[] };
    expect(specialists.specialists.map((person) => person.id)).toEqual([
      assignedSpecialist,
    ]);
    const firstPmTeams = (await requestAs(pmCookie, "/api/studio-teams").then(
      (response) => response.json(),
    )) as { teams: { id: string; members: { id: string }[] }[] };
    expect(firstPmTeams.teams.some((team) => team.id === second.teamId)).toBe(
      false,
    );
    expect(
      firstPmTeams.teams.flatMap((team) =>
        team.members.map((member) => member.id),
      ),
    ).not.toContain(outsideSpecialist);
    const secondPmCookie = await createSession(second.pmId);
    const secondPmTeams = (await requestAs(
      secondPmCookie,
      "/api/studio-teams",
    ).then((response) => response.json())) as {
      teams: { id: string; members: { id: string }[] }[];
    };
    expect(secondPmTeams.teams.some((team) => team.id === second.teamId)).toBe(
      true,
    );
    expect(secondPmTeams.teams.some((team) => team.id === first.teamId)).toBe(
      false,
    );
    expect(
      secondPmTeams.teams.flatMap((team) =>
        team.members.map((member) => member.id),
      ),
    ).toEqual([outsideSpecialist]);
    const requestId = await createRequest(first, "queued");
    const rejected = await requestAs(
      pmCookie,
      `/api/orgs/${first.organizationId}/requests/${requestId}/tasks`,
      "POST",
      {
        title: "Out-of-team assignment",
        internalScope: "",
        specialistIds: [outsideSpecialist],
      },
    );
    await expectStatus(rejected, 403);
    expect(
      await env.DB.prepare(
        `SELECT COUNT(*) AS count FROM specialist_tasks WHERE request_id=?`,
      )
        .bind(requestId)
        .first<number>("count"),
    ).toBe(0);

    const accepted = await requestAs(
      pmCookie,
      `/api/orgs/${first.organizationId}/requests/${requestId}/tasks`,
      "POST",
      {
        title: "Assigned design task",
        internalScope: "Private production notes",
        specialistIds: [assignedSpecialist],
      },
    );
    await expectStatus(accepted, 201);
    const taskId = ((await accepted.json()) as { task: { id: string } }).task
      .id;
    const replacement = newId();
    await env.DB.prepare(
      `INSERT INTO app_users (id,email,display_name,global_role) VALUES (?,?,'Replacement designer','specialist')`,
    )
      .bind(replacement, `${replacement}@test.invalid`)
      .run();
    const updatedRoster = await requestAs(
      firstAdmin,
      `/api/admin/studio-teams/${first.teamId}`,
      "PUT",
      {
        name: `Team ${first.teamId}`,
        pmUserId: first.pmId,
        specialistIds: [replacement],
        reason: "Rotate future assignment roster",
        expectedVersion: 2,
      },
    );
    await expectStatus(updatedRoster, 200);
    expect(
      await env.DB.prepare(
        `SELECT ended_at FROM task_assignments WHERE task_id=? AND specialist_user_id=?`,
      )
        .bind(taskId, assignedSpecialist)
        .first<string | null>("ended_at"),
    ).toBeNull();
    const reassignment = await requestAs(
      pmCookie,
      `/api/orgs/${first.organizationId}/tasks/${taskId}/assignments`,
      "POST",
      {
        specialistUserId: assignedSpecialist,
        reason: "Try removed member",
      },
    );
    await expectStatus(reassignment, 403);
    await expectSqlRejects(
      env.DB.prepare(
        `INSERT INTO task_assignments(id,organization_id,task_id,specialist_user_id,assigned_by,reason)
      VALUES(?,?,?,?,?,'Direct database guard test')`,
      )
        .bind(
          newId(),
          first.organizationId,
          taskId,
          assignedSpecialist,
          first.pmId,
        )
        .run(),
      /task_assignment_not_eligible/,
    );
  });

  it("limits request notes and history to authorized viewers", async () => {
    const fixture = await createOrganization();
    const other = await createOrganization();
    const requestId = await createRequest(fixture, "queued");
    const pm = await createSession(fixture.pmId);
    const client = await createSession(fixture.ownerId);
    const otherPm = await createSession(other.pmId);
    const otherClient = await createSession(other.ownerId);
    const path = `/api/orgs/${fixture.organizationId}/requests/${requestId}`;

    await expectStatus(await requestAs(pm, `${path}/comments`, "POST", {
      body: "Private production instruction", visibility: "internal",
    }), 201);
    await env.DB.prepare(`INSERT INTO comments (id, organization_id, request_id, author_user_id, body, visibility)
      VALUES (?, ?, ?, ?, 'Previously shared note', 'client')`)
      .bind(newId(), fixture.organizationId, requestId, fixture.pmId).run();

    const staffNotes = await requestAs(pm, `${path}/comments`);
    await expectStatus(staffNotes, 200);
    expect(await staffNotes.json()).toMatchObject({ comments: expect.arrayContaining([
      expect.objectContaining({ body: "Private production instruction" }),
      expect.objectContaining({ body: "Previously shared note" }),
    ]) });
    const clientNotes = await requestAs(client, `${path}/comments`);
    await expectStatus(clientNotes, 200);
    expect(await clientNotes.json()).toMatchObject({ comments: [expect.objectContaining({ body: "Previously shared note" })] });
    for (const cookie of [otherPm, otherClient]) {
      await expectStatus(await requestAs(cookie, path), 404);
      await expectStatus(await requestAs(cookie, `${path}/comments`), 404);
      await expectStatus(await requestAs(cookie, `${path}/events`), 404);
    }
  });

  it("keeps internal return instructions private even when a transition is configured as client visible", async () => {
    const f = await createOrganization();
    const requestId = await createRequest(f, "revision_requested");
    const pmCookie = await createSession(f.pmId);
    const clientCookie = await createSession(f.ownerId);
    await env.DB.prepare(
      `INSERT INTO workflow_transitions (organization_id,from_status,to_status,actor_role,client_visible,enabled,policy_source)
      VALUES (?, 'revision_requested','in_progress','pm',1,1,'test')`,
    )
      .bind(f.organizationId)
      .run();
    const transition = await requestAs(
      pmCookie,
      `/api/orgs/${f.organizationId}/requests/${requestId}/transition`,
      "POST",
      {
        toStatus: "in_progress",
        expectedVersion: 1,
        reason: "Internal production instruction that must remain private",
      },
    );
    await expectStatus(transition, 200);
    expect(await transition.json()).toMatchObject({ clientVisible: false });
    const clientEvents = (await requestAs(
      clientCookie,
      `/api/orgs/${f.organizationId}/requests/${requestId}/events`,
    ).then((response) => response.json())) as { events: { reason: string }[] };
    expect(clientEvents.events).toHaveLength(0);
    const pmEvents = (await requestAs(
      pmCookie,
      `/api/orgs/${f.organizationId}/requests/${requestId}/events`,
    ).then((response) => response.json())) as {
      events: { reason: string; client_visible: number }[];
    };
    expect(pmEvents.events[0]).toMatchObject({
      reason: "Internal production instruction that must remain private",
      client_visible: 0,
    });
  });
});
