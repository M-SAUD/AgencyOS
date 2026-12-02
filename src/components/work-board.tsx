import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import { CSS } from "@dnd-kit/utilities";
import { Button } from "./ui/button";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "./ui/dialog";
import { Textarea } from "./ui/textarea";
import { Input } from "./ui/input";
import { studioApi } from "@/lib/studio-api";
import { TaskAssignees, TaskProgressCard, type TaskMember } from "./ui/task-progress-card";
import { StaffQuickStart } from "./staff-quick-start";
type Work = {
  id: string;
  title: string;
  status: string;
  organization_id: string;
  request_id: string;
  organization_name?: string;
  request_title?: string;
  internal_scope?: string;
  block_reason?: string | null;
  version?: number;
  review_url?: string | null;
  assignees?: TaskMember[];
  request_priority?: string;
};
const columns = [
  ["assigned", "Assigned"],
  ["in_progress", "In progress"],
  ["blocked", "Blocked"],
  ["internal_review", "PM review"],
  ["done", "Done"],
];
const label = (s: string) => s.replaceAll("_", " ");
const canSeeTaskProgress = (role: string) => ["pm", "admin", "super_admin"].includes(role);
function TaskCard({
  task,
  role,
  onMove,
  onOpen,
}: {
  task: Work;
  role: string;
  onMove: (task: Work, status: string) => void;
  onOpen: () => void;
}) {
  const drag = useDraggable({ id: task.id, disabled: task.status === "done" });
  const allowed: Record<string, string[]> = {
    assigned: ["in_progress", "blocked"],
    in_progress: ["internal_review", "blocked"],
    blocked: ["in_progress"],
    internal_review:
      role === "specialist" ? ["in_progress"] : ["in_progress", "done"],
    done: [],
  };
  return (
    <article
      className="kanban-card"
      ref={drag.setNodeRef}
      style={{
        transform: CSS.Translate.toString(drag.transform),
        opacity: drag.isDragging ? 0.5 : 1,
      }}
    >
      <div className="board-card-top">
        <span className="status-chip">{label(task.status)}</span>
        <button
          type="button"
          className="drag-handle"
          aria-label={`Move ${task.title}`}
          {...drag.listeners}
          {...drag.attributes}
        >
          Move
        </button>
      </div>
      <small>
        {task.organization_name} · {task.request_title}
      </small>
      <h3>{task.title}</h3>
      {canSeeTaskProgress(role) && <TaskAssignees members={task.assignees} />}
      {task.internal_scope && <p>{task.internal_scope}</p>}
      {task.block_reason && <p className="block-reason">{task.block_reason}</p>}
      <button className="text-button" onClick={onOpen}>
        Open request files and details
      </button>
      {task.review_url && <a href={task.review_url} target="_blank" rel="noreferrer">Open submitted Figma link</a>}
      {role === "specialist" && ["assigned", "in_progress"].includes(task.status) && (
        <Button type="button" onClick={() => onMove(task, "internal_review")}>Submit for PM review</Button>
      )}
      <select
        aria-label={`Change status of ${task.title}`}
        value=""
        onChange={(e) => onMove(task, e.target.value)}
      >
        <option value="">Change status…</option>
        {(allowed[task.status] ?? []).map((s) => (
          <option key={s} value={s}>{s === "internal_review" ? "Submit for PM review" : label(s)}</option>
        ))}
      </select>
    </article>
  );
}
function Column({
  id,
  title,
  children,
  count,
}: {
  id: string;
  title: string;
  children: React.ReactNode;
  count: number;
}) {
  const drop = useDroppable({ id });
  return (
    <section
      className={`kanban-column ${drop.isOver ? "board-drop-active" : ""}`}
      ref={drop.setNodeRef}
      data-empty={count === 0}
    >
      <header>
        <h2>{title}</h2>
        <span>{count}</span>
      </header>
      <div className="kanban-column-body">
        {children}
        {count === 0 && <p className="board-empty">No work in this stage</p>}
      </div>
    </section>
  );
}
export function TaskBoard({
  tasks,
  role,
  userId,
  onRefresh,
  onOpen,
}: {
  tasks: Work[];
  role: string;
  userId: string;
  onRefresh: () => Promise<void>;
  onOpen: (id: string, org: string) => void;
}) {
  const [params, setParams] = useSearchParams();
  const showProgress = canSeeTaskProgress(role) && params.get("view") === "progress";
  const changeView = (progress: boolean) => {
    const next = new URLSearchParams(params);
    if (progress) next.set("view", "progress");
    else next.delete("view");
    setParams(next);
  };
  const [error, setError] = useState(""),
    [pending, setPending] = useState<{ task: Work; status: string } | null>(
      null,
    ),
    [reason, setReason] = useState(""),
    [busy, setBusy] = useState(false);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(KeyboardSensor),
  );
  const save = async (task: Work, status: string, why?: string, reviewUrl?: string) => {
    setBusy(true);
    try {
      await studioApi(
        `/api/orgs/${task.organization_id}/tasks/${task.id}`,
        "PATCH",
        {
          status:
            status === "internal_review"
              ? "submitted"
              : status === "done"
                ? "complete"
                : status,
          expectedVersion: task.version,
          reason: why,
          blockReason: status === "blocked" ? why : undefined,
          reviewUrl,
        },
      );
      await onRefresh();
      setPending(null);
      setError("");
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };
  const move = (task: Work, status: string) => {
    if (busy || !status || status === task.status) return;
    setError("");
    if (status === "blocked" || status === "internal_review" || ["admin", "super_admin"].includes(role)) {
      setPending({ task, status });
      setReason("");
    } else void save(task, status);
  };
  const drop = (e: DragEndEvent) => {
    const t = tasks.find((t) => t.id === e.active.id);
    if (t && e.over && columns.some((c) => c[0] === e.over!.id))
      move(t, String(e.over.id));
  };
  return (
    <>
      {role === "specialist" && <StaffQuickStart userId={userId} role="specialist" />}
      <div className="page-heading">
        <div>
          <h1>{role === "specialist" ? "My assignments" : "Task board"}</h1>
          <p>
            {tasks.length} tasks ·{" "}
            {role === "specialist"
              ? "Your assigned work and next actions."
              : "Work across your accessible clients."}
          </p>
        </div>
        {canSeeTaskProgress(role) && <div className="flex flex-wrap gap-2" role="group" aria-label="Task view">
          <Button variant={showProgress ? "outline" : "default"} aria-pressed={!showProgress} onClick={() => changeView(false)}>Kanban</Button>
          <Button variant={showProgress ? "default" : "outline"} aria-pressed={showProgress} onClick={() => changeView(true)}>Progress</Button>
        </div>}
      </div>
      {error && (
        <div className="studio-notice" role="alert">
          {error}
        </div>
      )}
      {showProgress ? <TaskProgressView tasks={tasks} onOpen={onOpen} /> : <DndContext sensors={sensors} onDragEnd={drop}>
        <div className="kanban-board task-kanban">
          {columns.map(([id, title]) => (
            <Column
              id={id}
              title={title}
              key={id}
              count={tasks.filter((t) => t.status === id).length}
            >
              {tasks
                .filter((t) => t.status === id)
                .map((t) => (
                  <TaskCard
                    key={t.id}
                    task={t}
                    role={role}
                    onMove={move}
                    onOpen={() => onOpen(t.request_id, t.organization_id)}
                  />
                ))}
            </Column>
          ))}
        </div>
      </DndContext>}
      <Dialog
        open={Boolean(pending)}
        onOpenChange={(v) => {
          if (!v) setPending(null);
        }}
      >
        <DialogContent className="studio-dialog">
          <DialogTitle>
            {pending?.status === "internal_review" ? "Submit for PM review" : pending?.status === "blocked"
              ? "Why is this task blocked?"
              : "Record override reason"}
          </DialogTitle>
          <DialogDescription>
            {pending?.status === "internal_review"
              ? "Add a Figma link if the PM needs it to review your work."
              : "The reason is saved with the status change."}
          </DialogDescription>
          {error && pending && <p role="alert">{error}</p>}
          {pending?.status === "internal_review" ? (
            <form className="form-grid" onSubmit={(event) => {
              event.preventDefault();
              const data = new FormData(event.currentTarget);
              void save(pending.task, pending.status, String(data.get("reason") ?? "") || undefined, String(data.get("figma") ?? "").trim() || undefined);
            }}>
              <label className="form-field">Figma link (optional)
                <Input type="url" name="figma" maxLength={2048} />
              </label>
              {["admin", "super_admin"].includes(role) && (
                <label className="form-field">Override reason
                  <Textarea name="reason" required minLength={3} />
                </label>
              )}
              <Button disabled={busy}>Submit for PM review</Button>
            </form>
          ) : <>
          <Textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            autoFocus
          />
          <Button
            disabled={busy || reason.trim().length < 3}
            onClick={() => {
              if (pending) void save(pending.task, pending.status, reason);
            }}
          >
            Confirm status change
          </Button>
          </>}
        </DialogContent>
      </Dialog>
    </>
  );
}

function TaskProgressView({ tasks, onOpen }: { tasks: Work[]; onOpen: (id: string, org: string) => void }) {
  if (!tasks.length) return <p className="board-empty">No tasks to track yet.</p>;
  const groups = new Map<string, Work[]>();
  for (const task of tasks) {
    const group = groups.get(task.request_id);
    if (group) group.push(task);
    else groups.set(task.request_id, [task]);
  }
  return (
    <section className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,20rem),1fr))] items-start gap-4" aria-label="Task progress by request">
      {Array.from(groups, ([requestId, group]) => {
        const first = group[0]!;
        return <TaskProgressCard key={requestId} title={first.request_title ?? "Request"} organization={first.organization_name ?? ""}
          priority={first.request_priority} tasks={group} onOpen={() => onOpen(requestId, first.organization_id)} />;
      })}
    </section>
  );
}

export function RequestBoard({
  requests,
  onOpen,
}: {
  requests: {
    id: string;
    title: string;
    status: string;
    projectName: string;
    priority: string;
    laneNumber: number | null;
  }[];
  onOpen: (request: (typeof requests)[number]) => void;
}) {
  const groups = [
    {
      id: "intake",
      title: "Needs review",
      statuses: [
        "draft",
        "submitted",
        "pm_review",
        "needs_client_info",
        "brief_ready",
      ],
    },
    { id: "queued", title: "Queued", statuses: ["queued"] },
    {
      id: "progress",
      title: "In progress",
      statuses: [
        "in_progress",
        "internal_review",
        "on_hold",
        "waiting_on_client",
      ],
    },
    {
      id: "review",
      title: "Client review",
      statuses: ["client_review", "revision_requested"],
    },
    {
      id: "done",
      title: "Reviewed and closed",
      statuses: ["approved", "delivered", "cancelled"],
    },
  ];
  return (
    <div className="kanban-board request-kanban">
      {groups.map((g) => {
        const items = requests.filter((r) => g.statuses.includes(r.status));
        return (
          <section className="kanban-column" key={g.id}>
            <header>
              <h2>{g.title}</h2>
              <span>{items.length}</span>
            </header>
            <div className="kanban-column-body">
              {items.map((r) => (
                <button
                  className="kanban-card request-board-card"
                  key={r.id}
                  onClick={() => onOpen(r)}
                >
                  <span className="status-chip">{label(r.status)}</span>
                  <small>{r.projectName}</small>
                  <h3>{r.title}</h3>
                  <div className="board-card-top">
                    <span>{r.priority} priority</span>
                    <span>
                      {r.laneNumber ? `Lane ${r.laneNumber}` : "No lane"}
                    </span>
                  </div>
                </button>
              ))}
              {!items.length && (
                <p className="board-empty">No requests in this stage</p>
              )}
            </div>
          </section>
        );
      })}
    </div>
  );
}
