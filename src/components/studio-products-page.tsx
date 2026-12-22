import { useState } from "react";
import { Plus } from "lucide-react";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Textarea } from "./ui/textarea";
import { Card } from "./ui/card";
import { ProgressiveForm } from "./progressive-form";
import { DraftDialog } from "./draft-dialog";
import { studioApi } from "@/lib/studio-api";
import { money, Field, Notice, Heading, useResource, useAction, type Product } from "./studio-pages-shared";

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
      <Field label="Eligible services (comma separated)">
        <Input name="services" defaultValue={t?.services?.join(", ")} />
      </Field>
      <Button disabled={a.busy}>Publish product version</Button>
      {a.message && <Notice>{a.message}</Notice>}
    </ProgressiveForm>
  );
}
