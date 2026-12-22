import { useState } from "react";
import { UserRound } from "lucide-react";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Card } from "./ui/card";
import { studioApi } from "@/lib/studio-api";
import { StaffMfaSettings } from "./staff-mfa-settings";
import { AnalyticsPreferences } from "./analytics-preferences";
import { Field, Notice, Heading, useResource, useAction, type Actor, type DeletionRequest } from "./studio-pages-shared";

export function ProfilePage({
  actor,
  onSaved,
}: {
  actor: Actor;
  onSaved: () => Promise<void>;
}) {
  const r = useResource<{
      profile: {
        display_name: string;
        job_title: string;
        avatar_key: string | null;
        tutorial_step: number;
      };
    }>("/api/profile", {
      profile: {
        display_name: actor.displayName,
        job_title: "",
        avatar_key: null,
        tutorial_step: 0,
      },
    }),
    a = useAction(async () => {
      await r.reload();
      await onSaved();
    });
  return (
    <>
      <Heading
        title="Your profile"
        copy="Choose how your name and role description appear to your team."
      />
      <div className="settings-layout profile-layout">
        <Card className="settings-panel profile-image-panel">
          <div className="profile-photo">
            {r.data.profile.avatar_key ? (
              <img
                src={`/api/avatars/${actor.id}?v=${r.data.profile.avatar_key}`}
                alt="Your profile"
              />
            ) : (
              <UserRound size={40} />
            )}
          </div>
          <form className="form-grid" onSubmit={(event) => {
            event.preventDefault();
            const form = event.currentTarget;
            const image = new FormData(form);
            void a.run(async () => {
              await studioApi("/api/profile/avatar", "POST", image);
              form.reset();
            }, "Profile photo updated");
          }}>
            <Field label="Profile photo">
              <Input name="file" type="file" accept="image/png,image/jpeg,image/webp" required disabled={a.busy} />
            </Field>
            <small>PNG, JPEG or WebP, up to 5 MB.</small>
            <Button disabled={a.busy}>Upload photo</Button>
          </form>
          {r.data.profile.avatar_key && (
            <Button type="button" variant="outline" disabled={a.busy} onClick={() =>
              void a.run(() => studioApi("/api/profile/avatar", "DELETE"), "Photo removed")
            }>Remove profile photo</Button>
          )}
        </Card>
        <Card className="settings-panel">
          <form
            key={r.data.profile.display_name + r.data.profile.job_title}
            className="form-grid"
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              void a.run(() =>
                studioApi("/api/profile", "PATCH", {
                  displayName: f.get("displayName"),
                  jobTitle: f.get("jobTitle"),
                }),
              );
            }}
          >
            <Field label="Display name">
              <Input
                name="displayName"
                required
                maxLength={120}
                defaultValue={r.data.profile.display_name}
              />
            </Field>
            <Field label="Job title">
              <Input
                name="jobTitle"
                maxLength={100}
                defaultValue={r.data.profile.job_title}
                placeholder="e.g. Brand designer"
              />
            </Field>
            <Field label="Email address">
              <Input readOnly value={actor.email} />
            </Field>
            <p className="muted-label">
              Your job title describes your work. Access is managed through your
              assigned role.
            </p>
            <Button disabled={a.busy}>Save profile</Button>
          </form>
          <PasswordForm />
          {actor.globalRole !== "client" && <StaffMfaSettings />}
          <SessionSettings />
          <AccountDataSettings />
          <AnalyticsPreferences userId={actor.id} />
        </Card>
      </div>
      {a.message && <Notice>{a.message}</Notice>}
      {r.error && <Notice>{r.error}</Notice>}
    </>
  );
}

function AccountDataSettings() {
  const r = useResource<{ request: DeletionRequest | null }>("/api/profile/deletion-request", { request: null });
  const a = useAction(r.reload);
  const [confirming, setConfirming] = useState(false);
  const open = r.data.request?.state === "open" || r.data.request?.state === "in_review";
  return (
    <section className="form-grid password-settings">
      <h2>Account data</h2>
      <a href="/api/profile/export" download>Download account data</a>
      {r.data.request && <p>Latest deletion request: {r.data.request.state.replaceAll("_", " ")}</p>}
      {r.data.request?.resolution && <p>{r.data.request.resolution}</p>}
      {r.error && <p role="alert">Could not load deletion request status.</p>}
      {!open && !confirming && !r.loading && !r.error && (
        <Button variant="outline" onClick={() => setConfirming(true)}>Request account data deletion</Button>
      )}
      {confirming && !open && <>
        <p>A studio admin will review your request and record the outcome here.</p>
        <div className="form-action-row">
          <Button variant="outline" disabled={a.busy} onClick={() => setConfirming(false)}>Cancel</Button>
          <Button disabled={a.busy} onClick={() => void a.run(
            () => studioApi("/api/profile/deletion-request", "POST"), "Deletion request submitted",
          )}>Submit request</Button>
        </div>
      </>}
      {a.message && <Notice>{a.message}</Notice>}
    </section>
  );
}

function SessionSettings() {
  const r = useResource<{ sessions: { id: string; created_at: string; expires_at: string; current: boolean }[] }>(
    "/api/auth/sessions", { sessions: [] },
  );
  const a = useAction(r.reload);
  return (
    <section className="form-grid password-settings">
      <h2>Active sessions</h2>
      {r.loading && <p role="status">Loading sessions…</p>}
      {r.error && <p role="alert">Could not load active sessions.</p>}
      <ul className="form-grid">
        {r.data.sessions.map((session) => (
          <li key={session.id}>
            <strong>{session.current ? "This session" : "Other session"}</strong>
            <p>Signed in {new Date(session.created_at).toLocaleString()} · Expires {new Date(session.expires_at).toLocaleString()}</p>
            {!session.current && <Button variant="outline" disabled={a.busy} onClick={() =>
              void a.run(() => studioApi(`/api/auth/sessions/${session.id}`, "DELETE"), "Session revoked")
            }>Revoke session</Button>}
          </li>
        ))}
      </ul>
      {a.message && <Notice>{a.message}</Notice>}
    </section>
  );
}
function PasswordForm() {
  const a = useAction();
  return (
    <form
      className="form-grid password-settings"
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        void a.run(
          () =>
            studioApi("/api/auth/change-password", "POST", {
              currentPassword: f.get("current"),
              newPassword: f.get("password"),
            }),
          "Password updated",
        );
      }}
    >
      <h2>Change password</h2>
      <Field label="Current password">
        <Input
          type="password"
          name="current"
          required
          autoComplete="current-password"
        />
      </Field>
      <Field label="New password">
        <Input
          type="password"
          name="password"
          minLength={12}
          required
          autoComplete="new-password"
        />
      </Field>
      <Button disabled={a.busy} variant="outline">
        Update password
      </Button>
      {a.message && <Notice>{a.message}</Notice>}
    </form>
  );
}
