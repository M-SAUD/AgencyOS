import { useState } from "react";
import { Plus, FileDown, RefreshCw } from "lucide-react";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Textarea } from "./ui/textarea";
import { Card } from "./ui/card";
import { DraftDialog } from "./draft-dialog";
import { studioApi } from "@/lib/studio-api";
import { money, Field, Notice, Heading, useResource, useAction, type Invoice } from "./studio-pages-shared";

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
