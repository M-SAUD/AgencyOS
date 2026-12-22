import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Textarea } from "./ui/textarea";
import { Card } from "./ui/card";
import { studioApi } from "@/lib/studio-api";
import { Field, Notice, Heading, useResource, useAction, type Company } from "./studio-pages-shared";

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
                      r.data.details[key] ?? "",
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
