import { useState } from "react";
import { Plus } from "lucide-react";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Textarea } from "./ui/textarea";
import { Card } from "./ui/card";
import { MilestoneFields } from "./milestone-fields";
import { ProgressiveForm } from "./progressive-form";
import { DraftDialog } from "./draft-dialog";
import { studioApi } from "@/lib/studio-api";
import { money, Field, Notice, Heading, useResource, useAction, type Product, type Agreement } from "./studio-pages-shared";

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
                        services: String(f.get("services") ?? "").split(",").map((service) => service.trim()).filter(Boolean),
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
              <Field label="Eligible services (comma separated)">
                <Input name="services" defaultValue={change.terms.services?.join(", ") ?? ""} />
                <small>These services become available when the accepted change takes effect.</small>
              </Field>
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
