import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, RefreshCw, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { studioApi } from "@/lib/studio-api";

type Lead = {
  resource_name: string;
  id: string;
  email: string;
  latest_source: string;
  resource_delivery_status: "pending" | "sent" | "failed";
  marketing_status: string;
  resource_requested_at: string;
};
type LeadResponse = { leads: Lead[]; count: number; limit: number; offset: number };
const statuses = [
  ["all", "All leads"],
  ["not_subscribed", "Download only"],
  ["pending_confirmation", "Awaiting confirmation"],
  ["confirmation_failed", "Confirmation failed"],
  ["subscribed", "Subscribed"],
  ["unsubscribed", "Unsubscribed"],
  ["sync_error", "Brevo sync issue"],
] as const;

export function MarketingLeadsPage() {
  const [leads, setLeads] = useState<Lead[]>([]);
  const [count, setCount] = useState(0);
  const [status, setStatus] = useState("all");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [refreshKey, setRefreshKey] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const pageSize = 50;

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams({ status, limit: String(pageSize), offset: String(page * pageSize) });
    if (search.trim()) params.set("q", search.trim());
    setLoading(true);
    setError("");
    studioApi<LeadResponse>(`/api/admin/marketing/leads?${params}`)
      .then((result) => {
        if (!active) return;
        setLeads(result.leads);
        setCount(result.count);
      })
      .catch((cause: unknown) => {
        if (active) setError(cause instanceof Error ? cause.message : "Could not load marketing leads.");
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [status, search, page, refreshKey]);

  const first = count === 0 ? 0 : page * pageSize + 1;
  const last = Math.min(count, page * pageSize + leads.length);

  return (
    <section className="marketing-leads-page" aria-labelledby="marketing-leads-title">
      <header className="marketing-leads-heading">
        <div>
          <h1 id="marketing-leads-title">Marketing leads</h1>
          <p>Checklist requests, delivery status, and separately confirmed Brevo subscriptions.</p>
        </div>
        <Button variant="outline" onClick={() => setRefreshKey((value) => value + 1)} disabled={loading}>
          <RefreshCw size={15} aria-hidden="true" /> Refresh
        </Button>
      </header>
      <div className="marketing-leads-toolbar">
        <label className="marketing-leads-search">
          <Search size={16} aria-hidden="true" />
          <span className="sr-only">Search email addresses</span>
          <input value={search} onChange={(event) => { setSearch(event.target.value); setPage(0); }} placeholder="Search email" type="search" />
        </label>
        <label className="marketing-leads-filter">
          <span className="sr-only">Filter subscription status</span>
          <select value={status} onChange={(event) => { setStatus(event.target.value); setPage(0); }}>
            {statuses.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <span className="marketing-leads-count">{count} {count === 1 ? "request" : "requests"}</span>
      </div>
      <div className="marketing-leads-table-wrap">
        <table className="marketing-leads-table">
          <thead><tr>
            <th scope="col">Email</th><th scope="col">Resource and delivery</th><th scope="col">Email updates</th>
            <th scope="col">Source</th><th scope="col">Requested</th>
          </tr></thead>
          <tbody>
            {loading && <tr><td colSpan={5} className="marketing-leads-message" role="status">Loading leads…</td></tr>}
            {!loading && error && <tr><td colSpan={5} className="marketing-leads-message marketing-leads-error" role="alert">{error}. Refresh to try again.</td></tr>}
            {!loading && !error && leads.length === 0 && <tr><td colSpan={5} className="marketing-leads-message">No leads match this view yet.</td></tr>}
            {!loading && !error && leads.map((lead) => (
              <tr key={lead.id}>
                <td className="marketing-leads-email">{lead.email}</td>
                <td>{lead.resource_name} <span className={`marketing-leads-status is-${lead.resource_delivery_status}`}>{lead.resource_delivery_status}</span></td>
                <td><span className={`marketing-leads-status is-${lead.marketing_status}`}>{labelStatus(lead.marketing_status)}</span></td>
                <td>{lead.latest_source.replaceAll("-", " ")}</td>
                <td><time dateTime={lead.resource_requested_at}>{formatDate(lead.resource_requested_at)}</time></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <footer className="marketing-leads-pagination">
        <span>{first}–{last} of {count}</span>
        <div>
          <Button variant="outline" size="sm" onClick={() => setPage((value) => Math.max(0, value - 1))} disabled={page === 0 || loading} aria-label="Previous page">
            <ChevronLeft size={16} aria-hidden="true" /> Previous
          </Button>
          <Button variant="outline" size="sm" onClick={() => setPage((value) => value + 1)} disabled={last >= count || loading} aria-label="Next page">
            Next <ChevronRight size={16} aria-hidden="true" />
          </Button>
        </div>
      </footer>
    </section>
  );
}

function labelStatus(value: string) {
  return ({
    not_subscribed: "download only",
    pending_confirmation: "awaiting confirmation",
    confirmation_failed: "confirmation failed",
    sync_error: "Brevo sync issue",
  } as Record<string, string>)[value] ?? value;
}

function formatDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(date);
}
