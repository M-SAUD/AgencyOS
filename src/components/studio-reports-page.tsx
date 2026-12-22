import { Card } from "./ui/card";
import { money, Notice, Heading, useResource } from "./studio-pages-shared";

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
