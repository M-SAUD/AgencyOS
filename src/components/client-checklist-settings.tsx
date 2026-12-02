import { useEffect, useState, type FormEvent } from "react";
import { Check, Circle, Pencil, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { studioApi } from "@/lib/studio-api";

type ChecklistItem = {
  id: string;
  title: string;
  description: string;
  completion_owner: "client" | "studio";
  studio_completed_at: string | null;
  client_completed_count: number;
  total_client_members: number;
  state?: string;
  builtin?: boolean;
};

export function ClientChecklistSettings({ org, canManageItems = true }: { org: string; canManageItems?: boolean }) {
  const [items, setItems] = useState<ChecklistItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<ChecklistItem | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const reload = async () => {
    setLoading(true);
    try {
      const result = await studioApi<{ checklist: ChecklistItem[] }>(`/api/orgs/${org}/checklist`);
      setItems(result.checklist);
      setError("");
    } catch {
      setError("The checklist could not load. Try again.");
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => { void reload(); }, [org]);

  const saveItem = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const payload = {
      title: String(form.get("title") ?? "").trim(),
      description: String(form.get("description") ?? "").trim(),
      completionOwner: String(form.get("completionOwner") ?? "client"),
    };
    setBusy(true);
    setError("");
    void studioApi<{ checklist: ChecklistItem[] }>(
      editing ? `/api/orgs/${org}/checklist/${editing.id}` : `/api/orgs/${org}/checklist`,
      editing ? "PATCH" : "POST",
      payload,
    ).then((result) => {
      setItems(result.checklist);
      setEditing(null);
      setMessage(editing ? "Checklist item updated." : "Checklist item added.");
    }).catch((cause: unknown) => {
      setError(cause instanceof Error ? cause.message : "Checklist item could not be saved.");
    }).finally(() => setBusy(false));
  };

  const updateStudioCompletion = (item: ChecklistItem, complete: boolean) => {
    setBusy(true);
    void studioApi<{ checklist: ChecklistItem[] }>(`/api/orgs/${org}/checklist/${item.id}/completion`, "PUT", { complete })
      .then((result) => setItems(result.checklist))
      .catch(() => setError("The checklist status could not be updated."))
      .finally(() => setBusy(false));
  };

  const archiveItem = (item: ChecklistItem) => {
    if (deleting !== item.id) {
      setDeleting(item.id);
      return;
    }
    setBusy(true);
    void studioApi<{ checklist: ChecklistItem[] }>(`/api/orgs/${org}/checklist/${item.id}`, "DELETE")
      .then((result) => {
        setItems(result.checklist);
        setDeleting(null);
        setMessage("Checklist item removed.");
      })
      .catch(() => setError("The checklist item could not be removed."))
      .finally(() => setBusy(false));
  };

  return (
    <Card className="surface-card client-checklist-admin">
      <div className="card-heading-row">
        <div><span className="eyebrow">CLIENT SETUP</span><h3>Client setup checklist</h3></div>
        <span className="count-pill">{items.length}</span>
      </div>
      {canManageItems && <p>Add client-specific tasks such as a deposit or enabling browser alerts. Choose whether the client or Zellink completes each item.</p>}
      {!canManageItems && <p>Review studio-owned setup tasks. Client-owned steps are completed in the client workspace.</p>}
      {canManageItems && <form className="client-checklist-admin-form" onSubmit={saveItem} key={editing?.id ?? "new"}>
        <Input name="title" required minLength={2} maxLength={120} placeholder="Checklist item, e.g. Confirm 50% deposit" defaultValue={editing?.title ?? ""} />
        <Textarea name="description" maxLength={500} placeholder="Optional note or next step" defaultValue={editing?.description ?? ""} />
        <div className="client-checklist-admin-actions">
          <label>Completed by
            <select name="completionOwner" defaultValue={editing?.completion_owner ?? "client"}>
              <option value="client">Client</option>
              <option value="studio">Zellink team</option>
            </select>
          </label>
          <Button disabled={busy}>{editing ? "Save changes" : <><Plus size={14} /> Add item</>}</Button>
          {editing && <Button type="button" variant="ghost" disabled={busy} onClick={() => setEditing(null)}>Cancel</Button>}
        </div>
      </form>}
      {loading ? <p role="status">Loading checklist…</p> : error ? <p className="client-checklist-error" role="alert">{error}<Button variant="ghost" size="sm" onClick={() => void reload()}>Try again</Button></p> : (
        <div className="client-checklist-admin-list">
          {items.map((item) => {
            const done = item.builtin ? item.state === "complete" : item.completion_owner === "studio" ? Boolean(item.studio_completed_at) : false;
            return (
              <div className="client-checklist-admin-row" key={item.id}>
                <span className="checklist-state">{done ? <Check size={15} /> : <Circle size={15} />}</span>
                <span className="client-checklist-item-copy"><strong>{item.title}</strong><small>{item.builtin ? done ? "Reviewed by your PM" : item.state === "submitted" || item.state === "pm_review" ? "Waiting for PM review" : "Client onboarding shared with your PM" : item.completion_owner === "client" ? `${item.client_completed_count} of ${item.total_client_members} client members marked complete` : done ? "Completed by Zellink" : "Assigned to Zellink"}</small></span>
                {!item.builtin && item.completion_owner === "studio" && <Button size="sm" variant={done ? "ghost" : "outline"} disabled={busy} onClick={() => updateStudioCompletion(item, !done)}>{done ? "Reopen" : "Mark done"}</Button>}
                {canManageItems && !item.builtin && <Button size="icon" variant="ghost" disabled={busy} aria-label={`Edit ${item.title}`} onClick={() => { setEditing(item); setDeleting(null); setMessage(""); }}><Pencil size={15} /></Button>}
                {canManageItems && !item.builtin && (deleting === item.id ? <Button size="sm" variant="destructive" disabled={busy} onClick={() => archiveItem(item)}>Confirm remove</Button> : <Button size="icon" variant="ghost" disabled={busy} aria-label={`Remove ${item.title}`} onClick={() => archiveItem(item)}><Trash2 size={15} /></Button>)}
              </div>
            );
          })}
        </div>
      )}
      {message && <p className="client-checklist-success" role="status">{message}</p>}
    </Card>
  );
}
