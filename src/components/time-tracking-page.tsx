import { useEffect, useState, type FormEvent } from "react";
import { useSearchParams } from "react-router-dom";
import { studioApi } from "@/lib/studio-api";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Field, Heading, Notice, useAction, useResource } from "./studio-pages-shared";

type Entry = { id: string; task_title: string; work_date: string; minutes: number | null; started_at: string | null; note: string; organization_id: string; user_id: string };
type Sheet = { id: string; organization_id: string; user_id: string; display_name: string; week: string; status: string; minutes: number; version: number; review_note: string | null; organization_name: string; entries: Pick<Entry, "id" | "task_title" | "work_date" | "minutes" | "note">[] };
type TimeData = { week: string; entries: Entry[]; running: Entry | null; sheets: Sheet[]; canReview: boolean; tasks: { id: string; organization_id: string; task_title: string; organization_name: string }[] };
const today = () => new Date().toISOString().slice(0, 10);
function monday(day: string) {
  const date = new Date(day + "T00:00:00Z");
  date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
  return date.toISOString().slice(0, 10);
}
function duration(minutes: number) {
  return Math.floor(minutes / 60) + "h " + minutes % 60 + "m";
}

function RunningTimer({ startedAt }: { startedAt: string }) {
  const start = new Date(startedAt).valueOf();
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [startedAt]);
  const seconds = Math.max(0, Math.floor((now - start) / 1000));
  return <span aria-label="Elapsed time">{duration(Math.floor(seconds / 60))} {seconds % 60}s</span>;
}

export function TimeTrackingPage({ userId, organizations }: { userId: string; organizations: { id: string; name: string }[] }) {
  const [params] = useSearchParams();
  const [week, setWeek] = useState(monday(today()));
  const [scope, setScope] = useState(params.get("organizationId") ?? "");
  const [editing, setEditing] = useState<string | null>(null);
  const query = new URLSearchParams({ week });
  if (scope) query.set("organizationId", scope);
  const r = useResource<TimeData>("/api/time?" + query, { week, entries: [], running: null, sheets: [], canReview: false, tasks: [] });
  const action = useAction(r.reload);
  const name = (id: string) => organizations.find((org) => org.id === id)?.name ?? r.data.tasks.find((task) => task.organization_id === id)?.organization_name ?? "Client";
  const ownEntries = r.data.entries.filter((entry) => entry.user_id === userId && entry.minutes !== null);
  const sheetOrganizations = [...new Set(ownEntries.map((entry) => entry.organization_id))];
  const run = (path: string, method: string, data?: unknown, success?: string) => void action.run(() => studioApi(path, method, data), success);
  const add = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const task = r.data.tasks.find((item) => item.id === fields.get("task"));
    if (!task) { event.currentTarget.querySelector("select")?.reportValidity(); return; }
    const timer = (event.nativeEvent as SubmitEvent).submitter?.getAttribute("value") === "timer";
    const payload = { organizationId: task.organization_id, taskId: task.id, note: String(fields.get("note") ?? "") };
    if (timer) run("/api/time/start", "POST", payload, "Timer started");
    else if (fields.get("date") && Number(fields.get("minutes")) > 0) run("/api/time/entries", "POST", {
      ...payload, workDate: fields.get("date"), minutes: Number(fields.get("minutes")),
    }, "Time added");
  };
  return (
    <div className="time-page">
      <Heading title="Hours and timesheets" copy="Log time against assigned work and submit your hours for weekly review." />
      <div className="time-filters">
        <Field label="Week of (UTC)"><Input type="date" value={week} onChange={(event) => { if (event.target.value) setWeek(monday(event.target.value)); }} /></Field>
        <Field label="Client"><select value={scope} onChange={(event) => setScope(event.target.value)}><option value="">All accessible clients</option>{organizations.map((org) => <option key={org.id} value={org.id}>{org.name}</option>)}</select></Field>
      </div>
      {r.loading && <Notice>Loading hours…</Notice>}
      {r.error && <div role="alert"><p>{r.error}</p><Button variant="outline" onClick={() => void r.reload()}>Retry</Button></div>}
      {action.message && <p role={action.error ? "alert" : "status"}>{action.message}</p>}
      {!r.loading && !r.error && <>
        {r.data.running && <div className="notice-banner"><div><strong>Timer running</strong><p>{r.data.running.task_title} · {r.data.running.started_at && <RunningTimer key={r.data.running.started_at} startedAt={r.data.running.started_at} />}</p></div><Button disabled={action.busy} onClick={() => run("/api/time/stop", "POST", { entryId: r.data.running?.id }, "Timer stopped")}>Stop timer</Button></div>}
        <section className="settings-panel surface-card">
          <h2>Log time</h2>
          {r.data.tasks.length ? <form className="form-grid" onSubmit={add} key={scope}>
            <Field label="Task"><select name="task" required defaultValue={params.get("taskId") ?? ""}><option value="">Choose a task</option>{r.data.tasks.map((task) => <option key={task.id} value={task.id}>{task.task_title} · {task.organization_name}</option>)}</select></Field>
            <div className="form-two-columns">
              <Field label="Work date (UTC)"><Input name="date" type="date" defaultValue={week === monday(today()) ? today() : week} max={today()} required /></Field>
              <Field label="Minutes"><Input name="minutes" type="number" min={1} max={1440} required /></Field>
            </div>
            <Field label="Note (optional)"><Input name="note" maxLength={1000} /></Field>
            <div className="form-action-row"><Button name="mode" value="manual" disabled={action.busy}>Add time</Button><Button name="mode" value="timer" formNoValidate variant="outline" disabled={action.busy || !!r.data.running}>Start timer</Button></div>
          </form> : <p>No eligible tasks. Open an assigned task to log work.</p>}
        </section>
        <section className="settings-panel surface-card">
          <h2>Your entries</h2>
          {!ownEntries.length && <p>No completed entries for this week.</p>}
          {ownEntries.map((entry) => {
            const locked = r.data.sheets.some((sheet) => sheet.user_id === userId && sheet.organization_id === entry.organization_id && ["submitted","approved"].includes(sheet.status));
            return <div className="time-entry" key={entry.id}>
              <div><strong>{entry.task_title}</strong><p>{entry.work_date} · {duration(entry.minutes ?? 0)}{entry.note ? " · " + entry.note : ""}</p></div>
              {!locked && (editing === entry.id ? <form className="form-grid" onSubmit={(event) => {
                event.preventDefault();
                const data = new FormData(event.currentTarget);
                void action.run(async () => {
                  await studioApi("/api/time/entries/" + entry.id, "PATCH", { workDate: data.get("date"), minutes: Number(data.get("minutes")), note: data.get("note") });
                  setEditing(null);
                }, "Entry updated");
              }}>
                <Field label="Date (UTC)"><Input name="date" type="date" defaultValue={entry.work_date} max={today()} required /></Field>
                <Field label="Minutes"><Input name="minutes" type="number" min={1} max={1440} defaultValue={entry.minutes ?? ""} required /></Field>
                <Field label="Note"><Input name="note" defaultValue={entry.note} maxLength={1000} /></Field>
                <div className="form-action-row"><Button disabled={action.busy}>Save entry</Button><Button type="button" variant="outline" onClick={() => setEditing(null)}>Cancel</Button></div>
              </form> : <div className="form-action-row"><Button size="sm" variant="outline" onClick={() => setEditing(entry.id)}>Edit</Button><Button size="sm" variant="ghost" disabled={action.busy} onClick={() => { if (window.confirm("Remove this time entry?")) run("/api/time/entries/" + entry.id, "DELETE", undefined, "Entry removed"); }}>Remove</Button></div>)}
            </div>;
          })}
        </section>
        <section className="settings-panel surface-card">
          <h2>Weekly timesheets</h2>
          {sheetOrganizations.map((id) => {
            const existing = r.data.sheets.find((sheet) => sheet.user_id === userId && sheet.organization_id === id);
            if (existing && existing.status !== "returned") return null;
            return <Button key={id} variant="outline" disabled={action.busy} onClick={() => run("/api/time/sheets", "POST", { organizationId: id, week }, "Timesheet sent for review")}>{existing ? "Resubmit" : "Submit"} hours · {name(id)}</Button>;
          })}
          {!sheetOrganizations.length && !r.data.sheets.length && <p>Logged hours appear here for submission.</p>}
          {r.data.sheets.map((sheet) => <div className="time-entry" key={sheet.id}>
            <div><strong>{sheet.display_name} · {name(sheet.organization_id)}</strong><p>{duration(sheet.minutes)} · {sheet.status}{sheet.review_note ? " · " + sheet.review_note : ""}</p>
              {sheet.user_id !== userId && <ul>{sheet.entries.map((entry) => <li key={entry.id}>{entry.work_date} · {entry.task_title} · {duration(entry.minutes ?? 0)}{entry.note ? " · " + entry.note : ""}</li>)}</ul>}
            </div>
            {r.data.canReview && sheet.user_id !== userId && sheet.status === "submitted" && <form className="form-grid" onSubmit={(event) => {
              event.preventDefault();
              const decision = (event.nativeEvent as SubmitEvent).submitter?.getAttribute("value");
              if (decision !== "approved" && decision !== "returned") return;
              run("/api/time/sheets/" + sheet.id, "PATCH", { decision, expectedVersion: sheet.version, note: String(new FormData(event.currentTarget).get("note") ?? "") }, decision === "approved" ? "Timesheet approved" : "Timesheet returned");
            }}>
              <Field label="Review note"><Input name="note" maxLength={1000} placeholder="Explain changes when returning a sheet" /></Field>
              <div className="form-action-row"><Button disabled={action.busy} value="approved">Approve</Button><Button disabled={action.busy} variant="outline" value="returned">Return</Button></div>
            </form>}
          </div>)}
        </section>
      </>}
    </div>
  );
}
