import { useEffect, useState } from "react";
import { studioApi } from "@/lib/studio-api";
import { Button } from "./ui/button";
export function TaskSuggestions({
  org,
  requestId,
  service,
  onDraftChange,
  onCreated,
}: {
  org: string;
  requestId: string;
  service: string | null;
  onDraftChange: (dirty: boolean) => void;
  onCreated: () => Promise<void>;
}) {
  const [templates, setTemplates] = useState<
      { id: string; name: string; service: string; tasks_json: string }[]
    >([]),
    [team, setTeam] = useState<
      { id: string; display_name: string; active_tasks: number }[]
    >([]),
    [template, setTemplate] = useState(""),
    [person, setPerson] = useState(""),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState(""),
    [loading, setLoading] = useState(true);
  useEffect(() => {
    let current = true;
    setLoading(true);
    setMessage("");
    setTemplates([]);
    setTeam([]);
    setTemplate("");
    setPerson("");
    onDraftChange(false);
    void Promise.all([
      studioApi<{ templates: typeof templates }>("/api/templates"),
      studioApi<{ specialists: typeof team }>(`/api/orgs/${org}/specialists`),
    ])
      .then(([t, s]) => {
        if (!current) return;
        setTemplates(
          t.templates.filter((t) => !service || t.service === service),
        );
        setTeam(s.specialists);
        setPerson(s.specialists[0]?.id ?? "");
      })
      .catch((e) => { if (current) setMessage(String(e)); })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [org, requestId, service]);
  const selected = templates.find((t) => t.id === template);
  return (
    <section className="task-suggestions">
      <h3>Suggested task drafts</h3>
      <p>
        Choose a service template and review its tasks. The suggested specialist
        has the lowest active workload.
      </p>
      <label className="form-field">
        Template
        <select value={template} disabled={loading || !templates.length} onChange={(e) => {
          setTemplate(e.target.value);
          onDraftChange(Boolean(e.target.value));
        }}>
          <option value="">Choose a template</option>
          {templates.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
      </label>
      {loading && <p className="muted">Loading the current team roster and templates…</p>}
      {!loading && !message && !team.length && <p className="form-error">No active specialists are on this PM team. Ask an admin to update the studio team roster.</p>}
      {!loading && !message && team.length > 0 && !templates.length && <p className="muted">No task templates match this service yet.</p>}
      {selected && team.length > 0 && (
        <form
          className="form-grid"
          onSubmit={async (e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            setBusy(true);
            try {
              await studioApi(
                `/api/orgs/${org}/requests/${requestId}/template-tasks`,
                "POST",
                {
                  templateId: template,
                  specialistId: person,
                  titles: f.getAll("task"),
                },
              );
              setTemplate("");
              onDraftChange(false);
              await onCreated();
              setMessage("Selected tasks assigned");
            } catch (e) {
              setMessage(String(e));
            } finally {
              setBusy(false);
            }
          }}
        >
          {(JSON.parse(selected.tasks_json) as string[]).map((title, i) => (
            <label className="check-field" key={i}>
              <input type="checkbox" name="task" value={title} defaultChecked />
              {title}
            </label>
          ))}
          <label className="form-field">
            Confirm specialist
            <select
              value={person}
              onChange={(e) => setPerson(e.target.value)}
              required
              disabled={busy || !team.length}
            >
              {team.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.display_name} · {p.active_tasks ?? 0} active tasks
                </option>
              ))}
            </select>
          </label>
          <Button type="submit" disabled={busy || !person}>
            Confirm assignments
          </Button>
        </form>
      )}
      {message && <p role="status">{message}</p>}
    </section>
  );
}
