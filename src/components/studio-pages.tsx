import { useEffect, useState, useRef, type ReactNode } from "react";
import { Link } from "react-router-dom";
import {
  Plus,
  ArrowRight,
  ExternalLink,
  FileDown,
  UserRound,
  RefreshCw,
} from "lucide-react";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Textarea } from "./ui/textarea";
import { Card } from "./ui/card";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "./ui/dialog";
import { MilestoneFields } from "./milestone-fields";
import { ProgressiveForm } from "./progressive-form";
import { DraftDialog } from "./draft-dialog";
import { studioApi } from "@/lib/studio-api";
import { StaffMfaSettings } from "./staff-mfa-settings";
import { AnalyticsPreferences } from "./analytics-preferences";
import { TurnstileChallenge, useTurnstileConfig } from "./turnstile-challenge";

type Actor = {
  id: string;
  displayName: string;
  globalRole: string;
  email: string;
  avatarUrl?: string | null;
};
type Terms = {
  description: string;
  priceMinor: number | null;
  currency: string | null;
  interval: string;
  lanes: number;
  services?: string[];
  turnaroundDays?: number | null;
  durationMonths?: number | null;
  taxBps?: number;
  pricing?: string;
  percentage?: number;
};
type Product = {
  id: string;
  name: string;
  kind: string;
  archived: number;
  version_id: string;
  number: number;
  terms: Terms;
};
type Agreement = {
  id: string;
  name: string;
  kind: string;
  state: string;
  version: number;
  starts_on: string;
  ends_on: string | null;
  terms: Terms;
  project_id: string | null;
  parent_id: string | null;
};
type Invoice = {
  id: string;
  number: string | null;
  state: string;
  currency: string;
  total_minor: number;
  paid_minor: number;
  credit_minor?: number;
  due_on: string;
  lines_json: string;
};
type Company = Record<string, string | number[] | string[]>;
const money = (n: number | null, c: string | null) =>
  n === null || !c
    ? "Price not configured"
    : new Intl.NumberFormat("en", { style: "currency", currency: c }).format(
        n / 100,
      );
function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="form-field">
      <span>{label}</span>
      {children}
    </label>
  );
}
function Notice({ children }: { children: ReactNode }) {
  return (
    <p className="studio-notice" role="status">
      {children}
    </p>
  );
}
function Heading({
  title,
  copy,
  action,
}: {
  title: string;
  copy: string;
  action?: ReactNode;
}) {
  return (
    <div className="page-heading">
      <div>
        <h1>{title}</h1>
        <p>{copy}</p>
      </div>
      {action}
    </div>
  );
}
function useResource<T>(url: string, initial: T) {
  const urlRef = useRef(url);
  urlRef.current = url;
  const [data, setData] = useState<T>(initial),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(true);
  const reload = async () => {
    try {
      const next = await studioApi<T>(url);
      if (urlRef.current === url) {
        setData(next);
        setError("");
      }
    } catch (e) {
      setError(String(e));
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    setLoading(true);
    void reload();
  }, [url]);
  return { data, error, loading, reload, setError };
}
function useAction(reload?: () => Promise<void>) {
  const [message, setMessage] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const run = async (action: () => Promise<unknown>, success = "Saved") => {
    setBusy(true);
    setError("");
    try {
      await action();
      await reload?.();
      setMessage(success);
    } catch (e) {
      const reason = e instanceof Error ? e.message : String(e);
      setError(reason);
      setMessage(reason);
    } finally {
      setBusy(false);
    }
  };
  return { message, error, busy, run };
}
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
      <div className="settings-layout">
        <Card className="settings-panel">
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
type DeletionRequest = { id: string; state: "open" | "in_review" | "completed" | "declined"; resolution: string | null };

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
export function CompanyPage({
  scope,
  studio,
}: {
  scope: string;
  studio: boolean;
}) {
  const r = useResource<{
      details: Company;
      version: number;
      canEdit?: boolean;
      canEditProfile?: boolean;
      canManageBilling?: boolean;
      canManageClientReports?: boolean;
    }>(`/api/settings/${scope}`, { details: {}, version: 0 }),
    a = useAction(r.reload);
  return (
    <>
      <Heading
        title={studio ? "Studio settings" : "Company settings"}
        copy={
          studio
            ? "Your business identity, invoice details and working calendar."
            : "Keep your company and billing contact details current."
        }
        action={!studio && scope && r.data.canEditProfile ? (
          <Button asChild variant="outline">
            <a href={`/api/orgs/${encodeURIComponent(scope)}/export`} download>Download workspace data</a>
          </Button>
        ) : undefined}
      />
      {r.error ? (
        <Notice>{r.error}</Notice>
      ) : r.loading ? (
        <Notice>Loading settings…</Notice>
      ) : (
        <Card className="settings-panel">
          <form
            key={scope + r.data.version}
            className="form-grid"
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget),
                details: Company = { ...r.data.details };
              for (const [k, v] of f.entries()) details[k] = String(v);
              details.weekdays = String(f.get("weekdays") ?? "1,2,3,4,5")
                .split(",")
                .map(Number);
              details.holidays = String(f.get("holidays") ?? "")
                .split(",")
                .map((s) => s.trim())
                .filter(Boolean);
              details.reminderDays = String(f.get("reminderDays") ?? "-3,3,7")
                .split(",")
                .filter(Boolean)
                .map(Number);
              void a.run(() =>
                studioApi(`/api/settings/${scope}`, "PUT", {
                  details,
                  expectedVersion: r.data.version,
                }),
              );
            }}
          >
            <div className="form-two-columns">
              {[
                ["name", "Company name"],
                ["legalName", "Legal / invoice name"],
                ["email", "Contact email"],
                ["billingEmail", "Billing email"],
                ["phone", "Phone"],
                ["website", "Website"],
                ["taxId", "Tax / registration number"],
                ["timezone", "Timezone"],
              ].map(([key, label]) => (
                <Field key={key} label={label}>
                  <Input
                    name={key}
                    readOnly={
                      !r.data.canEdit ||
                      (!r.data.canEditProfile &&
                        !["legalName", "billingEmail", "taxId"].includes(key))
                    }
                    defaultValue={String(
                      r.data.details[key] ??
                        (key === "timezone" ? "Asia/Colombo" : ""),
                    )}
                    type={
                      key.toLowerCase().includes("email")
                        ? "email"
                        : key === "website"
                          ? "url"
                          : "text"
                    }
                  />
                </Field>
              ))}
            </div>
            <Field label="Address">
              <Textarea
                name="address"
                readOnly={!r.data.canManageBilling}
                defaultValue={String(r.data.details.address ?? "")}
              />
            </Field>
            {!studio && r.data.canManageClientReports && (
              <Field label="Monthly report and anniversary email recipient">
                <Input
                  name="clientReportEmail"
                  type="email"
                  placeholder="Leave blank to turn these emails off"
                  defaultValue={String(r.data.details.clientReportEmail ?? "")}
                />
                <small>Only administrators can choose this address. The monthly summary includes submitted, delivered and currently pending request counts.</small>
              </Field>
            )}
            {studio && (
              <>
                <Field label="Payment instructions on invoices">
                  <Textarea
                    name="paymentInstructions"
                    defaultValue={String(
                      r.data.details.paymentInstructions ?? "",
                    )}
                  />
                </Field>
                <Field label="Working weekdays (0 = Sunday, 1 = Monday)">
                  <Input
                    name="weekdays"
                    defaultValue={String(
                      r.data.details.weekdays ?? "1,2,3,4,5",
                    )}
                  />
                </Field>
                <Field label="Holidays (YYYY-MM-DD, comma separated)">
                  <Input
                    name="holidays"
                    defaultValue={String(r.data.details.holidays ?? "")}
                  />
                </Field>
                <Field label="Invoice reminder offsets in days (negative = before due)">
                  <Input
                    name="reminderDays"
                    defaultValue={String(
                      r.data.details.reminderDays ?? "-3,3,7",
                    )}
                  />
                </Field>
              </>
            )}
            <Button disabled={a.busy || !r.data.canEdit}>
              Save company settings
            </Button>
            {a.message && <Notice>{a.message}</Notice>}
          </form>
        </Card>
      )}
      {studio && <StudioMfaPolicy />}
    </>
  );
}

function StudioMfaPolicy() {
  const r = useResource("/api/auth/mfa-policy", { enabled: true, version: 0, configured: false });
  const a = useAction(r.reload);
  return (
    <Card className="settings-panel">
      <h2>Staff two-step verification</h2>
      <p>When enabled, staff can choose to enroll in My profile. Staff who enroll use a code to sign in.</p>
      {r.loading ? <p role="status">Loading sign-in policy…</p> : r.error ? <p role="alert">Could not load sign-in policy.</p> : (
        <form className="form-grid" key={r.data.version} onSubmit={(event) => {
          event.preventDefault();
          const form = event.currentTarget;
          const fields = new FormData(form);
          const enabled = fields.has("enabled");
          if (enabled === r.data.enabled) return;
          void a.run(async () => {
            const result = await studioApi<{ signInAgain: boolean }>("/api/auth/mfa-policy", "PUT", {
              enabled, password: fields.get("password"), expectedVersion: r.data.version,
            });
            form.reset();
            if (result.signInAgain) window.location.assign("/login");
          }, "Sign-in policy saved");
        }}>
          <label className="check-field">
            <input type="checkbox" name="enabled" defaultChecked={r.data.enabled} disabled={!r.data.enabled && !r.data.configured} />
            Allow optional staff MFA
          </label>
          <p>Turning this off pauses code prompts and new enrollment. Turning it back on restores existing enrollments and signs enrolled staff out so they can verify again.</p>
          {!r.data.configured && <p>Enabling MFA requires the Worker encryption key.</p>}
          <Field label="Confirm with your current password"><Input type="password" name="password" autoComplete="current-password" required /></Field>
          <Button disabled={a.busy || (!r.data.enabled && !r.data.configured)}>Save sign-in policy</Button>
        </form>
      )}
      {a.message && <Notice>{a.message}</Notice>}
    </Card>
  );
}
export function ProductsPage() {
  const r = useResource<{ products: Product[] }>("/api/products", {
      products: [],
    }),
    a = useAction(r.reload),
    [edit, setEdit] = useState<Product | null | undefined>();
  return (
    <>
      <Heading
        title="Products"
        copy="Publish service packages. Existing client agreements retain their accepted terms."
        action={
          <Button onClick={() => setEdit(null)}>
            <Plus size={16} />
            Create product
          </Button>
        }
      />
      {r.error && <Notice>{r.error}</Notice>}
      <div className="product-grid">
        {r.data.products.map((p) => (
          <Card className="product-card" key={p.id}>
            <span className="status-chip">
              {p.kind.replace("_", " ")} · Version {p.number}
              {p.archived ? " · Archived" : ""}
            </span>
            <h2>{p.name}</h2>
            <p>{p.terms.description}</p>
            <strong className="product-price">
              {p.terms.pricing === "percentage"
                ? `${p.terms.percentage}% of base monthly`
                : money(p.terms.priceMinor, p.terms.currency)}
            </strong>
            <p>
              {p.terms.interval.replace("_", " ")} · {p.terms.lanes} request
              lanes
            </p>
            <p>
              {p.terms.turnaroundDays
                ? `${p.terms.turnaroundDays} business days target`
                : "Turnaround not specified"}
            </p>
            <div className="form-action-row">
              <Button
                variant="outline"
                onClick={() => setEdit(p)}
                disabled={Boolean(p.archived)}
              >
                New version
              </Button>
              <Button
                variant="ghost"
                onClick={() =>
                  void a.run(() =>
                    studioApi(`/api/products/${p.id}`, "PATCH", {
                      archived: !p.archived,
                    }),
                  )
                }
              >
                {p.archived ? "Restore" : "Archive"}
              </Button>
            </div>
          </Card>
        ))}
      </div>
      {!r.loading && !r.data.products.length && (
        <Notice>
          Create your first product to define pricing, service scope and
          capacity.
        </Notice>
      )}
      {a.message && <Notice>{a.message}</Notice>}
      <DraftDialog open={edit !== undefined} onClose={() => setEdit(undefined)}
        title={edit ? "Publish a new version" : "Create product"}
        description="Published terms are preserved for existing clients.">
          <ProductForm
            product={edit ?? undefined}
            onSave={async (d) => {
              await studioApi("/api/products", "POST", d);
              await r.reload();
              setEdit(undefined);
            }}
          />
      </DraftDialog>
    </>
  );
}
function ProductForm({
  product,
  onSave,
}: {
  product?: Product;
  onSave: (data: unknown) => Promise<void>;
}) {
  const [kind, setKind] = useState(product?.kind ?? "base"),
    a = useAction();
  const t = product?.terms;
  return (
    <ProgressiveForm busy={a.busy}
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        void a.run(
          () =>
            onSave({
              name: f.get("name"),
              kind,
              productId: product?.id,
              terms: {
                description: f.get("description"),
                priceMinor: Math.round(Number(f.get("price")) * 100),
                currency: f.get("currency"),
                interval: kind === "one_off" ? "one_off" : f.get("interval"),
                lanes: Number(f.get("lanes")),
                services: String(f.get("services") ?? "")
                  .split(",")
                  .map((s) => s.trim())
                  .filter(Boolean),
                turnaroundDays: f.get("turnaround")
                  ? Number(f.get("turnaround"))
                  : null,
                durationMonths: f.get("duration")
                  ? Number(f.get("duration"))
                  : null,
                pricing: f.get("pricing") ?? "fixed",
                percentage: Number(f.get("percentage") ?? 25),
                taxBps: Math.round(Number(f.get("tax")) * 100),
              },
            }),
          "Product published",
        );
      }}
    >
      <Field label="Product name">
        <Input
          name="name"
          defaultValue={product?.name}
          required
          maxLength={120}
        />
      </Field>
      <Field label="Product type">
        <select
          value={kind}
          onChange={(e) => setKind(e.target.value)}
          disabled={Boolean(product)}
        >
          <option value="base">Recurring base plan</option>
          <option value="addon">Add-on</option>
          <option value="one_off">Standalone one-off project</option>
        </select>
      </Field>
      <Field label="Description">
        <Textarea name="description" defaultValue={t?.description} />
      </Field>
      <div className="form-two-columns">
        <Field label="Price">
          <Input
            name="price"
            type="number"
            min="0"
            step="0.01"
            required
            defaultValue={
              t?.priceMinor === null ? undefined : (t?.priceMinor ?? 0) / 100
            }
          />
        </Field>
        <Field label="Currency (ISO code)">
          <Input
            name="currency"
            required
            pattern="[A-Z]{3}"
            maxLength={3}
            defaultValue={t?.currency ?? ""}
            placeholder="USD"
          />
        </Field>
        <Field label="Request lanes">
          <Input
            name="lanes"
            type="number"
            min={kind === "addon" ? 0 : 1}
            max={100}
            required
            defaultValue={t?.lanes ?? 1}
          />
        </Field>
        <Field label="Tax rate (%)">
          <Input
            name="tax"
            type="number"
            min="0"
            max="100"
            step="0.01"
            required
            defaultValue={(t?.taxBps ?? 0) / 100}
          />
        </Field>
        {kind !== "one_off" && (
          <Field label="Billing interval">
            <select name="interval" defaultValue={t?.interval ?? "monthly"}>
              <option value="monthly">Monthly</option>
              <option value="annual">Annual</option>
            </select>
          </Field>
        )}
        <Field label="Contract duration (months, optional)">
          <Input
            name="duration"
            type="number"
            min="1"
            max="120"
            defaultValue={t?.durationMonths ?? ""}
          />
        </Field>
        <Field label="Target turnaround (business days)">
          <Input
            name="turnaround"
            type="number"
            min="1"
            max="365"
            defaultValue={t?.turnaroundDays ?? ""}
          />
        </Field>
        {kind === "addon" && (
          <>
            <Field label="Pricing method">
              <select name="pricing" defaultValue={t?.pricing ?? "fixed"}>
                <option value="fixed">Fixed price</option>
                <option value="percentage">
                  Percentage of base monthly equivalent
                </option>
              </select>
            </Field>
            <Field label="Percentage">
              <Input
                name="percentage"
                type="number"
                min="0"
                max="100"
                defaultValue={t?.percentage ?? 25}
              />
            </Field>
          </>
        )}
      </div>
      <Field label="Eligible services (comma separated; blank means all)">
        <Input name="services" defaultValue={t?.services?.join(", ")} />
      </Field>
      <Button disabled={a.busy}>Publish product version</Button>
      {a.message && <Notice>{a.message}</Notice>}
    </ProgressiveForm>
  );
}
export function AgreementsPage({
  org,
  admin,
}: {
  org: string;
  admin: boolean;
}) {
  const r = useResource<{
      agreements: Agreement[];
      milestones: {
        id: string;
        agreement_id: string;
        name: string;
        amount_minor: number;
        due_on: string;
        ready?: number;
      }[];
      changes: {
        id: string;
        agreement_id: string;
        reason: string;
        state: string;
        terms_json: string;
      }[];
    }>(`/api/orgs/${org}/agreements`, {
      agreements: [],
      milestones: [],
      changes: [],
    }),
    a = useAction(r.reload),
    [open, setOpen] = useState(false),
    [state, setState] = useState<{ row: Agreement; value: string } | null>(
      null,
    ),
    [change, setChange] = useState<Agreement | null>(null);
  return (
    <>
      <Heading
        title="Client agreements"
        copy="Review accepted scope, billing dates and request capacity."
        action={
          admin && (
            <Button onClick={() => setOpen(true)}>
              <Plus size={16} />
              Assign product
            </Button>
          )
        }
      />
      {r.error && <Notice>{r.error}</Notice>}
      <div className="record-list">
        {r.data.agreements.map((row) => (
          <Card className="record-card" key={row.id}>
            <div>
              <span className="status-chip">
                {row.kind.replace("_", " ")} · {row.state}
              </span>
              <h2>{row.name}</h2>
              <p>
                {money(row.terms.priceMinor, row.terms.currency)} ·{" "}
                {row.terms.interval} · {row.terms.lanes} lanes
              </p>
              <p>
                Starts {row.starts_on}
                {row.ends_on ? ` · Ends ${row.ends_on}` : ""}
              </p>
              {r.data.milestones
                .filter((m) => m.agreement_id === row.id)
                .map((m) => (
                  <p key={m.id}>
                    {m.name} · {money(m.amount_minor, row.terms.currency)} · Due{" "}
                    {m.due_on}
                  </p>
                ))}
            </div>
            {admin && !["ended", "cancelled"].includes(row.state) && (
              <div className="record-actions">
                <Button
                  variant="outline"
                  onClick={() =>
                    setState({
                      row,
                      value:
                        row.starts_on > new Date().toISOString().slice(0, 10)
                          ? "scheduled"
                          : "active",
                    })
                  }
                >
                  {row.starts_on > new Date().toISOString().slice(0, 10)
                    ? "Approve scheduled start"
                    : "Activate"}
                </Button>
                <Button
                  variant="outline"
                  onClick={() => setState({ row, value: "paused" })}
                >
                  Pause
                </Button>
                <Button variant="outline" onClick={() => setChange(row)}>
                  Change terms
                </Button>
                <Button
                  variant="ghost"
                  onClick={() => setState({ row, value: "ended" })}
                >
                  End
                </Button>
                <Button
                  variant="ghost"
                  onClick={() => setState({ row, value: "cancelled" })}
                >
                  Cancel agreement
                </Button>
              </div>
            )}
          </Card>
        ))}
      </div>
      {r.data.changes.map((ch) => (
        <Card className="record-card" key={ch.id}>
          <p>
            Change order: {ch.reason} · {ch.state}
          </p>
          {!admin && ch.state === "pending" && (
            <div className="form-action-row">
              <Button
                onClick={() =>
                  void a.run(() =>
                    studioApi(
                      `/api/orgs/${org}/changes/${ch.id}/decision`,
                      "POST",
                      { accept: true },
                    ),
                  )
                }
              >
                Accept
              </Button>
              <Button
                variant="outline"
                onClick={() =>
                  void a.run(() =>
                    studioApi(
                      `/api/orgs/${org}/changes/${ch.id}/decision`,
                      "POST",
                      { accept: false },
                    ),
                  )
                }
              >
                Decline
              </Button>
            </div>
          )}
        </Card>
      ))}
      {a.message && <Notice>{a.message}</Notice>}
      <DraftDialog open={open} onClose={() => setOpen(false)}
        title="Assign a product"
        description="Review all terms before creating a client agreement.">
          <AgreementForm
            org={org}
            agreements={r.data.agreements}
            onSaved={async () => {
              await r.reload();
              setOpen(false);
            }}
          />
      </DraftDialog>
      <DraftDialog open={Boolean(state)} onClose={() => setState(null)} busy={a.busy}
        title={`${state?.value} agreement`}
        description="Existing active work can finish. Changes are recorded in audit history.">
          <form
            className="form-grid"
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              if (state)
                void a.run(async () => {
                  await studioApi(
                    `/api/orgs/${org}/agreements/${state.row.id}`,
                    "PATCH",
                    {
                      state: state.value,
                      expectedVersion: state.row.version,
                      reason: f.get("reason"),
                      pauseBilling: f.get("pauseBilling") ?? null,
                      resumeOn: f.get("resumeOn") ?? null,
                      settlementNote: f.get("settlementNote") ?? undefined,
                    },
                  );
                  setState(null);
                });
            }}
          >
            {state?.value === "paused" && (
              <>
                <Field label="Billing during pause">
                  <select name="pauseBilling" required>
                    <option value="">Choose explicitly</option>
                    <option value="continue">Continue billing</option>
                    <option value="stop">Stop future billing</option>
                  </select>
                </Field>
                <Field label="Resume date">
                  <Input name="resumeOn" type="date" required />
                </Field>
              </>
            )}
            {state?.value === "cancelled" && (
              <Field label="Cancellation settlement: paid work, unpaid milestones and agreed credits">
                <Textarea name="settlementNote" required minLength={3} />
              </Field>
            )}
            <Field label="Reason / payment or credit approval">
              <Textarea name="reason" required minLength={3} />
            </Field>
            <Button disabled={a.busy}>Confirm change</Button>
          </form>
          {a.message && <Notice>{a.message}</Notice>}
      </DraftDialog>
      <DraftDialog open={Boolean(change)} onClose={() => setChange(null)} busy={a.busy}
        title="Propose agreement change"
        description="Client billing approval is required before these terms take effect.">
          {change && (
            <form
              className="form-grid"
              onSubmit={(e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget);
                void a.run(async () => {
                  await studioApi(
                    `/api/orgs/${org}/agreements/${change.id}/changes`,
                    "POST",
                    {
                      terms: {
                        ...change.terms,
                        priceMinor: Math.round(Number(f.get("price")) * 100),
                        lanes: Number(f.get("lanes")),
                      },
                      reason: f.get("reason"),
                      effectiveOn: f.get("effective"),
                      adjustmentInvoiceId:
                        f.get("adjustmentInvoiceId") || undefined,
                    },
                  );
                  setChange(null);
                });
              }}
            >
              <Field label="New price">
                <Input
                  name="price"
                  type="number"
                  min="0"
                  step="0.01"
                  defaultValue={(change.terms.priceMinor ?? 0) / 100}
                  required
                />
              </Field>
              <Field label="New lane limit">
                <Input
                  name="lanes"
                  type="number"
                  min="0"
                  max="100"
                  defaultValue={change.terms.lanes}
                  required
                />
              </Field>
              <Field label="Effective date">
                <Input name="effective" type="date" required />
              </Field>
              <Field label="Adjustment invoice / credited invoice ID (when required)">
                <Input name="adjustmentInvoiceId" />
              </Field>
              <Field label="Scope change and reason">
                <Textarea name="reason" minLength={3} required />
              </Field>
              <Button disabled={a.busy}>Request approval</Button>
            </form>
          )}
          {a.error && <p className="form-error" role="alert">{a.error}</p>}
      </DraftDialog>
    </>
  );
}
function AgreementForm({
  org,
  agreements,
  onSaved,
}: {
  org: string;
  agreements: Agreement[];
  onSaved: () => Promise<void>;
}) {
  const products = useResource<{ products: Product[] }>("/api/products", {
      products: [],
    }),
    projects = useResource<{ projects: { id: string; name: string }[] }>(
      `/api/orgs/${org}/projects`,
      { projects: [] },
    ),
    [version, setVersion] = useState(""),
    a = useAction();
  const p = products.data.products.find((p) => p.version_id === version);
  return (
    <ProgressiveForm busy={a.busy}
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        void a.run(async () => {
          const ms = f.getAll("milestoneName").map((name, i) => ({
            name: String(name),
            amountMinor: Math.round(
              Number(f.getAll("milestoneAmount")[i]) * 100,
            ),
            dueOn: String(f.getAll("milestoneDate")[i]),
            trigger: String(f.getAll("milestoneTrigger")[i]),
            requiredToStart: f.getAll("milestoneRequired")[i] === "yes",
          }));
          await studioApi(`/api/orgs/${org}/agreements`, "POST", {
            productVersionId: version,
            projectId: f.get("projectId") || null,
            parentId: f.get("parentId") || null,
            startsOn: f.get("startsOn"),
            endsOn: f.get("endsOn") || null,
            renewal: f.get("renewal"),
            reason: f.get("reason"),
            milestones: ms,
          });
          await onSaved();
        });
      }}
    >
      <Field label="Published product">
        <select
          required
          value={version}
          onChange={(e) => setVersion(e.target.value)}
        >
          <option value="">Select product</option>
          {products.data.products
            .filter((p) => !p.archived)
            .map((p) => (
              <option value={p.version_id} key={p.id}>
                {p.name} · {p.kind} · v{p.number}
              </option>
            ))}
        </select>
      </Field>
      {p && (
        <Notice>
          {money(p.terms.priceMinor, p.terms.currency)} · {p.terms.lanes} lanes
          · {p.terms.interval}
        </Notice>
      )}
      {p?.kind === "addon" && (
        <Field label="Base agreement">
          <select name="parentId" required>
            <option value="">Choose base</option>
            {agreements
              .filter(
                (a) =>
                  a.kind === "base" &&
                  !["ended", "cancelled"].includes(a.state),
              )
              .map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
          </select>
        </Field>
      )}
      {p?.kind === "one_off" && (
        <>
          <Field label="Project">
            <select name="projectId" required>
              <option value="">Choose project</option>
              {projects.data.projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </Field>
          <MilestoneFields />
        </>
      )}
      <div className="form-two-columns">
        <Field label="Start date">
          <Input name="startsOn" type="date" required />
        </Field>
        <Field label="End date (optional)">
          <Input name="endsOn" type="date" />
        </Field>
      </div>
      <Field label="Renewal">
        <select name="renewal" required defaultValue="">
          <option value="" disabled>
            Choose explicitly
          </option>
          <option value="end">End on contract date</option>
          <option value="auto">Auto-renew agreed terms</option>
        </select>
      </Field>
      <Field label="Agreement notes and approval basis">
        <Textarea name="reason" required minLength={3} />
      </Field>
      <Button disabled={a.busy || !p}>Create draft agreement</Button>
      {a.message && <Notice>{a.message}</Notice>}
    </ProgressiveForm>
  );
}
export function InvoicesPage({ org, admin }: { org: string; admin: boolean }) {
  const r = useResource<{ invoices: Invoice[] }>(`/api/orgs/${org}/invoices`, {
      invoices: [],
    }),
    a = useAction(r.reload),
    [open, setOpen] = useState(false),
    [pay, setPay] = useState<Invoice | null>(null),
    [adjust, setAdjust] = useState<{
      invoice: Invoice;
      kind: "credit" | "void";
    } | null>(null);
  return (
    <>
      <Heading
        title="Invoices"
        copy="Issued invoices keep the agreed prices and business details from their issue date."
        action={
          admin && (
            <div className="form-action-row">
              <Button
                variant="outline"
                onClick={() =>
                  void a.run(
                    () =>
                      studioApi(`/api/orgs/${org}/invoices/generate`, "POST"),
                    "Billing drafts generated",
                  )
                }
              >
                <RefreshCw size={16} />
                Generate due drafts
              </Button>
              <Button onClick={() => setOpen(true)}>
                <Plus size={16} />
                New invoice
              </Button>
            </div>
          )
        }
      />
      {r.error && <Notice>{r.error}</Notice>}
      <div className="record-list">
        {r.data.invoices.map((i) => (
          <Card className="record-card" key={i.id}>
            <div>
              <span className="status-chip">
                {i.state === "issued"
                  ? i.paid_minor >= i.total_minor
                    ? i.credit_minor
                      ? "Settled with credit"
                      : "Paid"
                    : i.paid_minor > 0
                      ? "Partially paid"
                      : i.due_on < new Date().toISOString().slice(0, 10)
                        ? "Overdue"
                        : "Issued"
                  : i.state}
              </span>
              <h2>{i.number ?? "Draft invoice"}</h2>
              <p>
                {money(i.total_minor, i.currency)} · Due {i.due_on}
              </p>
              <p>
                Outstanding: {money(i.total_minor - i.paid_minor, i.currency)}
              </p>
            </div>
            <div className="record-actions">
              <small>Reference: {i.id}</small>
              <Button asChild variant="outline">
                <a href={`/api/orgs/${org}/invoices/${i.id}/pdf`}>
                  <FileDown size={16} />
                  PDF
                </a>
              </Button>
              {admin && i.state === "draft" && (
                <Button
                  onClick={() =>
                    void a.run(() =>
                      studioApi(
                        `/api/orgs/${org}/invoices/${i.id}/issue`,
                        "POST",
                      ),
                    )
                  }
                >
                  Issue & email
                </Button>
              )}
              {admin &&
                i.state === "issued" &&
                i.paid_minor < i.total_minor && (
                  <Button onClick={() => setPay(i)}>Record payment</Button>
                )}
              {admin &&
                i.state === "issued" &&
                i.paid_minor < i.total_minor && (
                  <Button
                    variant="outline"
                    onClick={() => setAdjust({ invoice: i, kind: "credit" })}
                  >
                    Record credit
                  </Button>
                )}
              {admin && i.state !== "void" && i.paid_minor === 0 && (
                <Button
                  variant="ghost"
                  onClick={() => setAdjust({ invoice: i, kind: "void" })}
                >
                  Void
                </Button>
              )}
            </div>
          </Card>
        ))}
      </div>
      {!r.data.invoices.length && (
        <Notice>
          No invoices yet. Configure company billing details and assign a
          product to generate drafts.
        </Notice>
      )}
      {a.message && <Notice>{a.message}</Notice>}
      <DraftDialog open={open} onClose={() => setOpen(false)} busy={a.busy}
        title="New invoice"
        description="Enter an approved amount and explicit tax treatment.">
          <form
            className="form-grid"
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              void a.run(async () => {
                await studioApi(`/api/orgs/${org}/invoices`, "POST", {
                  key: crypto.randomUUID(),
                  currency: f.get("currency"),
                  lines: [
                    {
                      description: f.get("description"),
                      quantity: 1,
                      unitMinor: Math.round(Number(f.get("amount")) * 100),
                    },
                  ],
                  taxBps: Math.round(Number(f.get("tax")) * 100),
                  dueOn: f.get("due"),
                });
                setOpen(false);
              });
            }}
          >
            <Field label="Description">
              <Input name="description" required />
            </Field>
            <Field label="Amount">
              <Input name="amount" type="number" min="0" step="0.01" required />
            </Field>
            <Field label="Currency">
              <Input
                name="currency"
                pattern="[A-Z]{3}"
                placeholder="USD"
                required
              />
            </Field>
            <Field label="Tax (%)">
              <Input
                name="tax"
                type="number"
                min="0"
                max="100"
                step="0.01"
                required
              />
            </Field>
            <Field label="Due date">
              <Input name="due" type="date" required />
            </Field>
            <Button disabled={a.busy}>Create draft</Button>
          </form>
          {a.error && <p className="form-error" role="alert">{a.error}</p>}
      </DraftDialog>
      <DraftDialog open={Boolean(pay)} onClose={() => setPay(null)} busy={a.busy}
        title="Record payment"
        description="This records an offline payment. Use it after confirming receipt.">
          <form
            className="form-grid"
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              if (pay)
                void a.run(async () => {
                  await studioApi(
                    `/api/orgs/${org}/invoices/${pay.id}/payment`,
                    "POST",
                    {
                      amountMinor: Math.round(Number(f.get("amount")) * 100),
                      paidOn: f.get("paidOn"),
                      reference: f.get("reference"),
                      key: crypto.randomUUID(),
                    },
                  );
                  setPay(null);
                });
            }}
          >
            <Field label="Amount received">
              <Input
                name="amount"
                type="number"
                min="0.01"
                max={pay ? (pay.total_minor - pay.paid_minor) / 100 : undefined}
                step="0.01"
                required
              />
            </Field>
            <Field label="Payment date">
              <Input type="date" name="paidOn" required />
            </Field>
            <Field label="Bank / payment reference">
              <Input name="reference" minLength={2} required />
            </Field>
            <Button disabled={a.busy}>Record payment</Button>
          </form>
          {a.error && <p className="form-error" role="alert">{a.error}</p>}
      </DraftDialog>
      <DraftDialog open={Boolean(adjust)} onClose={() => setAdjust(null)} busy={a.busy}
        title={adjust?.kind === "credit" ? "Record agreed credit" : "Void invoice"}
        description="Preserve the original invoice and record the reason for this adjustment.">
          <form
            className="form-grid"
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              if (adjust)
                void a.run(async () => {
                  await studioApi(
                    `/api/orgs/${org}/invoices/${adjust.invoice.id}/${adjust.kind}`,
                    "POST",
                    {
                      amountMinor: Math.round(Number(f.get("amount")) * 100),
                      reason: f.get("reason"),
                    },
                  );
                  setAdjust(null);
                });
            }}
          >
            {adjust?.kind === "credit" && (
              <Field label="Credit against unpaid balance">
                <Input
                  name="amount"
                  type="number"
                  required
                  min="0.01"
                  step="0.01"
                  max={
                    (adjust.invoice.total_minor - adjust.invoice.paid_minor) /
                    100
                  }
                />
              </Field>
            )}
            <Field label="Reason">
              <Textarea name="reason" required minLength={3} />
            </Field>
            <Button disabled={a.busy}>Confirm adjustment</Button>
          </form>
          {a.error && <p className="form-error" role="alert">{a.error}</p>}
      </DraftDialog>
    </>
  );
}
const reviewSystems = { app: "Zellink account data and files", backups: "Backups", external: "External services such as Figma and Slack" } as const;
const reviewOutcomes = { pending: "Still to review", actioned: "Required action completed", retained: "Retained under studio policy", not_applicable: "No relevant data" } as const;
type DeletionReview = Record<keyof typeof reviewSystems, keyof typeof reviewOutcomes> & { identityVerified: boolean; notes: string };
type AdminDeletionRequest = DeletionRequest & { display_name: string; email: string; review: DeletionReview | null; review_version: number };

function DataRequestQueue() {
  const r = useResource<{ requests: AdminDeletionRequest[] }>(
    "/api/admin/data-requests", { requests: [] },
  );
  const a = useAction(r.reload);
  return (
    <Card className="settings-panel">
      <h2>Account data requests</h2>
      <Button variant="ghost" disabled={r.loading || a.busy} onClick={() => void r.reload()}>Refresh requests</Button>
      {r.loading && <p role="status">Loading account data requests…</p>}
      {r.error && <p role="alert">Could not load account data requests.</p>}
      {!r.loading && !r.error && !r.data.requests.length && <p>No account data requests.</p>}
      <ul className="form-grid">
        {r.data.requests.map((request) => {
          const review = request.review;
          const reviewed = Boolean(review?.identityVerified && Object.keys(reviewSystems).every((system) => review[system as keyof typeof reviewSystems] !== "pending"));
          return (
          <li key={request.id}>
            <strong>{request.display_name}</strong>
            <p>{request.email} · {request.state.replaceAll("_", " ")}</p>
            {request.resolution && <p>{request.resolution}</p>}
            {request.state === "open" && <Button disabled={a.busy} onClick={() => void a.run(
              () => studioApi(`/api/admin/data-requests/${request.id}`, "PATCH", { state: "in_review" }), "Review started",
            )}>Start review</Button>}
            {request.state !== "open" && (
              <details className="form-grid" open={request.state === "in_review"}>
                <summary>Private review checklist</summary>
                {request.state === "in_review" ? (
                  <form className="form-grid" key={request.review_version} onSubmit={(event) => {
                    event.preventDefault();
                    const values = new FormData(event.currentTarget);
                    void a.run(() => studioApi(`/api/admin/data-requests/${request.id}`, "PATCH", {
                      state: "save_review", expectedVersion: request.review_version,
                      review: {
                        identityVerified: values.has("identityVerified"), app: values.get("app"),
                        backups: values.get("backups"), external: values.get("external"), notes: values.get("notes"),
                      },
                    }), "Review progress saved");
                  }}>
                    <label className="check-field"><input name="identityVerified" type="checkbox" defaultChecked={review?.identityVerified} /> Requester identity verified</label>
                    {Object.entries(reviewSystems).map(([system, label]) => (
                      <Field label={label} key={system}>
                        <select name={system} defaultValue={review?.[system as keyof typeof reviewSystems] ?? "pending"}>
                          {Object.entries(reviewOutcomes).map(([value, outcome]) => <option key={value} value={value}>{outcome}</option>)}
                        </select>
                      </Field>
                    ))}
                    <Field label="Private notes"><Textarea name="notes" maxLength={2000} defaultValue={review?.notes} /></Field>
                    <Button variant="outline" disabled={a.busy}>Save review progress</Button>
                  </form>
                ) : review ? (
                  <ul>
                    <li>{review.identityVerified ? "Requester identity verified" : "Identity verification not recorded"}</li>
                    {Object.entries(reviewSystems).map(([system, label]) => <li key={system}>{label} · {reviewOutcomes[review[system as keyof typeof reviewSystems]]}</li>)}
                    {review.notes && <li>{review.notes}</li>}
                  </ul>
                ) : <p>No private review recorded.</p>}
              </details>
            )}
            {request.state === "in_review" && (
              <form className="form-grid" onSubmit={(event) => {
                event.preventDefault();
                const values = new FormData(event.currentTarget);
                void a.run(() => studioApi(`/api/admin/data-requests/${request.id}`, "PATCH", {
                  state: values.get("state"), resolution: values.get("resolution"),
                  expectedVersion: request.review_version,
                }), "Resolution recorded");
              }}>
                {!reviewed && <p>Save the completed checklist before marking this case completed.</p>}
                <Field label="Outcome"><select name="state" defaultValue="" required>
                  <option value="" disabled>Choose an outcome</option>
                  <option value="completed" disabled={!reviewed}>Completed</option><option value="declined">Declined</option>
                </select></Field>
                <Field label="Response visible to the requester"><Textarea name="resolution" required maxLength={2000} /></Field>
                <Button disabled={a.busy}>Record outcome</Button>
              </form>
            )}
          </li>
          );
        })}
      </ul>
      {a.message && <Notice>{a.message}</Notice>}
    </Card>
  );
}

const automationJobs = {
  business: "Agreements and invoices",
  outbox: "Email and Slack delivery",
  maintenance: "Account cleanup",
  browser_push: "Browser notifications",
} as const;
const automationStatus = {
  succeeded: "Completed",
  needs_attention: "Needs attention",
  failed: "Failed",
  disabled: "Awaiting setup",
} as const;

export function AutomationPage({ org }: { org: string }) {
  const r = useResource<{
      jobs: {
        job: keyof typeof automationJobs;
        source: "scheduled" | "manual";
        status: keyof typeof automationStatus;
        finished_at: string;
        last_succeeded_at: string | null;
      }[];
      deliveries: {
        id: string;
        event_key: string;
        delivery_kind: string;
        state: string;
        last_error: string | null;
      }[];
      emailReady: boolean;
      accountMailEncryptionReady: boolean;
      slackReady: boolean;
      uploadsEnabled: boolean;
      maxUploadBytes: number;
      maxFilesPerRecord: number;
      malwareScanning: boolean;
    }>("/api/automation", {
      jobs: [],
      deliveries: [],
      emailReady: false,
      accountMailEncryptionReady: false,
      slackReady: false,
      uploadsEnabled: false,
      maxUploadBytes: 20 * 1024 * 1024,
      maxFilesPerRecord: 10,
      malwareScanning: false,
    }),
    a = useAction(r.reload),
    channels = useResource<{
      channels: {
        client_channel?: string;
        internal_channel?: string;
        slack_url?: string;
      };
    }>(`/api/orgs/${org}/channels`, { channels: {} });
  return (
    <>
      <Heading
        title="Automation & integrations"
        copy="Inspect readiness and recover failed deliveries without recreating business actions."
      />
      {r.error && <p className="form-error" role="alert">Could not load automation status.</p>}
      <Card className="settings-panel">
        <h2>Automation runs</h2>
        <p>Cloudflare checks for due work every minute. Manual runs process agreements, invoices, email and Slack.</p>
        <div>
          <Button variant="outline" disabled={a.busy} onClick={() =>
            void a.run(async () => {
              try {
                await studioApi("/api/automation/run", "POST");
              } catch (error) {
                await r.reload();
                throw error;
              }
            }, "Manual run finished. See job statuses below.")
          }>Run pending automation</Button>
          <Button variant="ghost" aria-label="Refresh automation status" disabled={a.busy || r.loading} onClick={() => void r.reload()}>
            <RefreshCw aria-hidden="true" /> Refresh status
          </Button>
        </div>
        {(["scheduled", "manual"] as const).map((source) => (
          <section key={source}>
            <h3>{source === "scheduled" ? "Scheduled by Cloudflare" : "Run manually"}</h3>
            <ul className="record-list">
              {(Object.entries(automationJobs) as [keyof typeof automationJobs, string][])
                .filter(([job]) => source === "scheduled" || job === "business" || job === "outbox")
                .map(([job, label]) => {
                  const run = r.data.jobs.find((item) => item.source === source && item.job === job);
                  return (
                    <li className="delivery-row" key={job}>
                      <span>{label}{run && <small>Finished {new Date(run.finished_at).toLocaleString()}
                        {run.last_succeeded_at && run.last_succeeded_at !== run.finished_at &&
                          <> · Last completed {new Date(run.last_succeeded_at).toLocaleString()}</>}
                      </small>}</span>
                      <span className="status-chip">{run ? automationStatus[run.status] : r.loading ? "Loading" : "No run recorded"}</span>
                    </li>
                  );
                })}
            </ul>
          </section>
        ))}
        {a.message && <Notice>{a.message}</Notice>}
      </Card>
      <div className="integration-status">
        <span>
          Email: {r.data.emailReady ? "Configured" : "Needs sender binding"}
        </span>
        <span>
          Invitation and recovery mail: {r.data.accountMailEncryptionReady ? "Encryption configured" : "Needs encryption key"}
        </span>
        <span>
          Slack: {r.data.slackReady ? "Configured" : "Needs bot token"}
        </span>
        <span>
          Uploads: {r.data.uploadsEnabled ? "Enabled" : "Paused by administrator"} · maximum {Math.round(r.data.maxUploadBytes / (1024 * 1024))} MB per file · {r.data.maxFilesPerRecord} per record · {r.data.malwareScanning ? "malware scanning on" : "file type, size and count checked"}
        </span>
      </div>
      {org && (
        <Card className="settings-panel">
          <h2>Client Slack channels</h2>
          <form
            key={JSON.stringify(channels.data)}
            className="form-grid"
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              void a.run(() =>
                studioApi(`/api/orgs/${org}/channels`, "PUT", {
                  clientChannel: f.get("client"),
                  internalChannel: f.get("internal"),
                  slackUrl: f.get("url"),
                }),
              );
            }}
          >
            <Field label="Client channel ID">
              <Input
                name="client"
                defaultValue={channels.data.channels.client_channel}
              />
            </Field>
            <Field label="Internal channel ID">
              <Input
                name="internal"
                defaultValue={channels.data.channels.internal_channel}
              />
            </Field>
            <Field label="Client Slack channel URL">
              <Input
                name="url"
                type="url"
                defaultValue={channels.data.channels.slack_url}
              />
            </Field>
            <Button>Save channels</Button>
          </form>
        </Card>
      )}
      <h2>Delivery history</h2>
      <div className="record-list">
        {r.data.deliveries.map((d) => (
          <div className="delivery-row" key={d.id}>
            <span>
              {d.delivery_kind} · {d.event_key}
              <small>{d.last_error?.replaceAll("_", " ")}</small>
            </span>
            <span className="status-chip">{d.state}</span>
            {["failed", "skipped"].includes(d.state) && (
              <Button
                variant="outline"
                onClick={() =>
                  void a.run(() =>
                    studioApi(`/api/automation/${d.id}/retry`, "POST"),
                  )
                }
              >
                Retry
              </Button>
            )}
          </div>
        ))}
      </div>
      <DataRequestQueue />
    </>
  );
}
export function SlackLink({ org }: { org: string }) {
  const r = useResource<{ channels: { slack_url?: string } }>(
    `/api/orgs/${org}/channels`,
    { channels: {} },
  );
  return r.data.channels?.slack_url ? (
    <Button asChild variant="outline">
      <a href={r.data.channels.slack_url} target="_blank" rel="noreferrer">
        Open Slack <ExternalLink size={14} />
      </a>
    </Button>
  ) : null;
}
export function AccountRecovery() {
  const token = new URLSearchParams(location.search).get("token"),
    a = useAction();
  const turnstile = useTurnstileConfig();
  const [turnstileToken, setTurnstileToken] = useState("");
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);
  return (
    <div className="recovery-page">
      <Card className="settings-panel">
        <img
          className="login-logo"
          src="/zellink-logo.png"
          alt="Zellink Studio"
        />
        <h1>{token ? "Choose your password" : "Reset your password"}</h1>
        <form
          className="form-grid"
          onSubmit={(e) => {
            e.preventDefault();
            if (!token && (turnstile.loading || (turnstile.enabled && (!turnstile.siteKey || !turnstileToken)))) return;
            const f = new FormData(e.currentTarget);
            void a.run(
              () =>
                studioApi(
                  token ? "/api/auth/accept-token" : "/api/auth/request-reset",
                  "POST",
                  token
                    ? { token, password: f.get("password") }
                    : { email: f.get("email"), turnstileToken: f.get("turnstileToken") || undefined },
                ),
              token
                ? "Password saved. You can now sign in."
                : "If an account exists, a reset link will be sent.",
            ).finally(() => {
              if (!token && turnstile.enabled) {
                setTurnstileToken("");
                setTurnstileResetKey((value) => value + 1);
              }
            });
          }}
        >
          {token ? (
            <Field label="New password">
              <Input
                name="password"
                type="password"
                required
                minLength={12}
                autoComplete="new-password"
              />
            </Field>
          ) : (
            <Field label="Account email">
              <Input name="email" type="email" required autoComplete="email" />
            </Field>
          )}
          {!token && turnstile.enabled && turnstile.siteKey && (
            <>
              <input type="hidden" name="turnstileToken" value={turnstileToken} />
              <TurnstileChallenge
                key={turnstileResetKey}
                siteKey={turnstile.siteKey}
                action="request_reset"
                resetKey={turnstileResetKey}
                onToken={setTurnstileToken}
              />
            </>
          )}
          {!token && turnstile.enabled && !turnstile.loading && !turnstile.siteKey && (
            <p className="turnstile-error" role="alert">
              {turnstile.failed ? "Password reset protection could not be loaded." : "Password reset protection is not configured."}
            </p>
          )}
          <Button disabled={a.busy || (!token && (turnstile.loading || (turnstile.enabled && (!turnstile.siteKey || !turnstileToken))))}>
            {token ? "Save password" : "Send reset link"}
          </Button>
          <Link to="/login">Return to sign in</Link>
          {a.message && <Notice>{a.message}</Notice>}
        </form>
      </Card>
    </div>
  );
}
export function SearchDialog({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const [q, setQ] = useState(""),
    [results, setResults] = useState<
      { id: string; organization_id: string; title: string }[]
    >([]);
  useEffect(() => {
    const timer = setTimeout(() => {
      void studioApi<{ results: typeof results }>(
        `/api/search?q=${encodeURIComponent(q)}`,
      )
        .then((r) => setResults(r.results))
        .catch(() => setResults([]));
    }, 200);
    return () => clearTimeout(timer);
  }, [q]);
  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (!v) onClose();
      }}
    >
      <DialogContent className="studio-dialog">
        <DialogTitle>Search workspace</DialogTitle>
        <DialogDescription>Find requests you have access to.</DialogDescription>
        <Input
          autoFocus
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Type at least two letters…"
        />
        {results.map((r) => (
          <Link
            className="search-result"
            key={r.id}
            to={`/app/clients/${r.organization_id}/requests/${r.id}`}
            onClick={onClose}
          >
            {r.title}
            <ArrowRight size={15} />
          </Link>
        ))}
        {q.length > 1 && !results.length && <p>No matching requests.</p>}
      </DialogContent>
    </Dialog>
  );
}
export function TemplatePage() {
  const r = useResource<{
      templates: {
        id: string;
        name: string;
        service: string;
        tasks_json: string;
      }[];
    }>("/api/templates", { templates: [] }),
    a = useAction(r.reload);
  return (
    <>
      <Heading
        title="Service templates"
        copy="Create reusable brief questions and task suggestions for PM review."
      />
      <Card className="settings-panel">
        <form
          className="form-grid"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            void a.run(() =>
              studioApi("/api/templates", "POST", {
                name: f.get("name"),
                service: f.get("service"),
                questions: String(f.get("questions"))
                  .split("\n")
                  .filter(Boolean),
                tasks: String(f.get("tasks")).split("\n").filter(Boolean),
              }),
            );
          }}
        >
          <Field label="Template name">
            <Input name="name" required minLength={2} />
          </Field>
          <Field label="Service">
            <Input name="service" required />
          </Field>
          <Field label="Brief questions (one per line)">
            <Textarea name="questions" />
          </Field>
          <Field label="Suggested tasks (one per line)">
            <Textarea name="tasks" />
          </Field>
          <Button disabled={a.busy}>Save template</Button>
          {a.message && <Notice>{a.message}</Notice>}
        </form>
      </Card>
      {r.data.templates.map((t) => (
        <div className="record-card" key={t.id}>
          <h2>{t.name}</h2>
          <p>
            {t.service} · {JSON.parse(t.tasks_json).length} task drafts
          </p>
        </div>
      ))}
    </>
  );
}
export type { Actor, Agreement, Invoice };
export function ReportsPage() {
  const r = useResource<{
    organizations: {
      id: string;
      name: string;
      statuses: { status: string; count: number }[];
      lanes: { name: string; lanes: number; occupied: number; state: string }[];
      blocked: number | null;
      onboarding: string;
      balances: { currency: string; outstanding: number }[];
    }[];
  }>("/api/reports", { organizations: [] });
  return (
    <>
      <Heading
        title="Work reports"
        copy="Live workload, capacity and onboarding across your accessible clients. Balances are separated by currency."
      />
      {r.error && <Notice>{r.error}</Notice>}
      {r.data.organizations.map((o) => (
        <Card className="settings-panel report-panel" key={o.id}>
          <h2>{o.name}</h2>
          <p>
            Onboarding: {o.onboarding.replaceAll("_", " ")}
            {o.blocked !== null ? ` · ${o.blocked} blocked tasks` : ""}
          </p>
          <div className="report-statuses">
            {o.statuses.map((s) => (
              <span className="status-chip" key={s.status}>
                {s.status.replaceAll("_", " ")}: {s.count}
              </span>
            ))}
          </div>
          {o.lanes.map((l, i) => (
            <p key={i}>
              {l.name}: {l.occupied} occupied / {l.lanes} lanes · {l.state}
            </p>
          ))}
          {o.balances.map((b) => (
            <p key={b.currency}>
              Outstanding invoices:{" "}
              <strong>{money(b.outstanding, b.currency)}</strong>
            </p>
          ))}
        </Card>
      ))}
    </>
  );
}
