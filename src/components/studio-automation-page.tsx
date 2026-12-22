import { RefreshCw } from "lucide-react";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Textarea } from "./ui/textarea";
import { Card } from "./ui/card";
import { studioApi } from "@/lib/studio-api";
import { Field, Notice, Heading, useResource, useAction, type DeletionRequest } from "./studio-pages-shared";

const reviewSystems = { app: "Workspace account data and files", backups: "Backups", external: "External services such as Figma and Slack" } as const;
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
