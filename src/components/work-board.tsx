import { useState } from "react";
import { ArrowUpRight, Clock3, GripVertical } from "lucide-react";
import type { Request } from "../app-types";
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
import { Kanban, KanbanBoard, KanbanColumn, KanbanColumnContent, KanbanItem, KanbanItemHandle } from "./ui/kanban";
import { ApiError, api, humanError, json } from "./app-utils";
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
  request_summary?: string;
  objective?: string;
  approved_brief?: string | null;
  latest_feedback?: string | null;
  internal_scope?: string;
  block_reason?: string | null;
  version?: number;
  review_url?: string | null;
  assignees?: TaskMember[];
  request_priority?: string;
};
const columns = [
  ["unassigned", "Unassigned"],
  ["assigned", "Assigned"],
  ["in_progress", "In progress"],
  ["blocked", "Blocked"],
  ["internal_review", "PM review"],
  ["done", "Done"],
];
const label = (s: string) => s.replaceAll("_", " ");
const canSeeTaskProgress = (role: string) => ["pm", "admin", "super_admin"].includes(role);
function taskOptions(task: Work, role: string) {
  const allowed: Record<string, string[]> = {
    assigned: ["in_progress", "internal_review", "blocked"],
    in_progress: ["internal_review", "blocked"],
    blocked: ["in_progress"],
    internal_review: role === "specialist" ? ["in_progress"] : ["in_progress", "done"],
  };
  return allowed[task.status] ?? [];
}

function TaskCard({ task, role, onOpen }: { task: Work; role: string; onOpen: () => void }) {
  const canMove = taskOptions(task, role).length > 0;
  const drag = useDraggable({ id: task.id, disabled: !canMove });
  return (
    <article
      className="kanban-card !flex-row !items-start !gap-1 !p-2"
      ref={drag.setNodeRef}
      style={{ transform: CSS.Translate.toString(drag.transform), opacity: drag.isDragging ? 0.6 : 1 }}
    >
      <button type="button" className="grid min-w-0 flex-1 gap-1 rounded-md p-2 text-left hover:bg-muted/70 focus-visible:outline-ring" onClick={onOpen}>
        <span className="break-words text-sm font-semibold">{task.title}</span>
        <small className="break-words">{[task.organization_name, task.request_title].filter(Boolean).join(" · ")}</small>
      </button>
      {canMove && <button type="button" className="drag-handle touch-none" aria-label={`Move ${task.title}`}
        {...drag.listeners} {...drag.attributes}><GripVertical size={15} /></button>}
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
  onTrackTime,
}: {
  tasks: Work[];
  role: string;
  userId: string;
  onRefresh: () => Promise<void>;
  onOpen: (id: string, org: string) => void;
  onTrackTime?: (taskId: string, organizationId: string) => void;
}) {
  const [params, setParams] = useSearchParams();
  const showProgress = canSeeTaskProgress(role) && params.get("view") === "progress";
  const changeView = (progress: boolean) => {
    const next = new URLSearchParams(params);
    if (progress) next.set("view", "progress");
    else next.delete("view");
    setParams(next);
  };
  const [openTaskId, setOpenTaskId] = useState<string | null>(null);
  const openTask = tasks.find((task) => task.id === openTaskId);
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
    if (busy || !taskOptions(task, role).includes(status)) return;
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
      {showProgress ? <TaskProgressView tasks={tasks} onOpen={onOpen} onTaskOpen={setOpenTaskId} /> : <DndContext sensors={sensors} onDragEnd={drop}>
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
                    onOpen={() => setOpenTaskId(t.id)}
                  />
                ))}
            </Column>
          ))}
        </div>
      </DndContext>}
      <Dialog open={Boolean(openTask)} onOpenChange={(open) => { if (!open) setOpenTaskId(null); }}>
        {openTask && <DialogContent className="studio-dialog max-h-[90dvh] overflow-y-auto">
          <DialogTitle className="break-words">{openTask.title}</DialogTitle>
          <DialogDescription>{[openTask.organization_name, openTask.request_title].filter(Boolean).join(" · ") || "Task details"}</DialogDescription>
          <div className="flex flex-wrap items-center gap-2">
            <span className="status-chip">{columns.find(([key]) => key === openTask.status)?.[1] ?? label(openTask.status)}</span>
            {canSeeTaskProgress(role) && <TaskAssignees members={openTask.assignees} />}
          </div>
          <dl className="grid gap-3 rounded-lg border p-3">
            {([
              ["Production instructions", openTask.internal_scope],
              ["Request summary", openTask.request_summary],
              ["Objective", openTask.objective],
              ["Approved brief", openTask.approved_brief],
              ["Latest client feedback", openTask.latest_feedback],
              ["Block reason", openTask.block_reason],
            ] as const).filter(([, value]) => value).map(([title, value]) => <div key={title}>
              <dt className="text-sm font-semibold">{title}</dt>
              <dd className="mt-1 whitespace-pre-wrap break-words text-sm text-muted-foreground">{value}</dd>
            </div>)}
            {openTask.review_url && <div><dt className="text-sm font-semibold">Submitted work</dt><dd><a className="text-sm underline" href={openTask.review_url} target="_blank" rel="noreferrer">Open Figma link</a></dd></div>}
            {!openTask.internal_scope && !openTask.request_summary && !openTask.objective && !openTask.approved_brief && !openTask.latest_feedback && !openTask.block_reason && !openTask.review_url &&
              <div className="text-sm text-muted-foreground">Open the parent request for files and history.</div>}
          </dl>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => {
              setOpenTaskId(null);
              onOpen(openTask.request_id, openTask.organization_id);
            }}>Open request <ArrowUpRight size={14} /></Button>
            {onTrackTime && <Button variant="outline" onClick={() => {
              setOpenTaskId(null);
              onTrackTime(openTask.id, openTask.organization_id);
            }}>Log time <Clock3 size={14} /></Button>}
            {taskOptions(openTask, role).map((status) => <Button key={status} variant={status === "internal_review" ? "default" : "outline"}
              disabled={busy} onClick={() => {
                setOpenTaskId(null);
                move(openTask, status);
              }}>{status === "internal_review" ? "Submit for PM review" : status === "done" ? "Mark done" : status === "blocked" ? "Mark blocked" : "Move to in progress"}</Button>)}
          </div>
        </DialogContent>}
      </Dialog>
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

function TaskProgressView({ tasks, onOpen, onTaskOpen }: { tasks: Work[]; onOpen: (id: string, org: string) => void; onTaskOpen: (id: string) => void }) {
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
          priority={first.request_priority} tasks={group} onOpen={() => onOpen(requestId, first.organization_id)} onTaskOpen={onTaskOpen} />;
      })}
    </section>
  );
}

export function RequestBoard({
  requests,
  onOpen,
  onReorder,
  onRefresh,
  canManage,
}: {
  requests: Request[];
  onOpen: (request: Request) => void;
  onReorder?: (requestId: string, targetIndex: number, organizationId: string) => void;
  onRefresh: (organizationId: string) => Promise<void>;
  canManage: boolean;
}) {
  const [pending, setPending] = useState<{request: Request; action: "queue" | "start" | "share" | "revise" | "deliver"; links: string[]} | null>(null);
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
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
      id: "approved",
      title: "Approved",
      statuses: ["approved"],
    },
    { id: "done", title: "Closed", statuses: ["delivered", "cancelled"] },
  ];
  const columns = Object.fromEntries(groups.map((group) => [
    group.id,
    requests.filter((request) => group.statuses.includes(request.status)).sort((a, b) =>
      group.id === "queued" ? a.queuePosition - b.queuePosition : 0),
  ]));
  const move = async ({ event, activeContainer, overContainer, overIndex }: import("./ui/kanban").KanbanMoveEvent) => {
    const request = requests.find((item) => item.id === String(event.active.id));
    if (!request || busy) return;
    setError("");
    if (activeContainer === overContainer) {
      if (activeContainer === "queued" && onReorder) {
        const peers = columns.queued.filter((item) => item.organizationId === request.organizationId);
        const target = columns.queued[overIndex];
        if (!target) onReorder(request.id, peers.length - 1, request.organizationId);
        else if (target.organizationId === request.organizationId) onReorder(request.id, peers.findIndex((item) => item.id === target.id), request.organizationId);
      }
      return;
    }
    if (!canManage) return;
    const action =
      request.status === "brief_ready" && overContainer === "queued" ? "queue" :
      request.status === "queued" && overContainer === "progress" ? "start" :
      request.status === "internal_review" && overContainer === "review" ? "share" :
      request.status === "revision_requested" && overContainer === "progress" ? "revise" :
      request.status === "approved" && overContainer === "done" ? "deliver" : null;
    if (!action) {
      setError("This move needs another workflow step. Open the request to see its available actions.");
      return;
    }
    setBusy(true);
    try {
      let links: string[] = [];
      if (action === "share") {
        const base = `/api/orgs/${request.organizationId}/requests/${request.id}`;
        const [latest, review] = await Promise.all([
          api<{request: Request}>(base),
          api<{reviewLinks: {url: string}[]}>(base + "/approvals"),
        ]);
        if (latest.request.version !== request.version) throw new ApiError(409, "request_changed_or_stale");
        links = (review.reviewLinks ?? []).map((item) => item.url);
      }
      setReason("");
      setPending({ request, action, links });
    } catch (cause) {
      setError(humanError(cause instanceof ApiError ? cause.code : "unexpected_error"));
    } finally {
      setBusy(false);
    }
  };
  const confirmMove = async () => {
    if (!pending || busy) return;
    setBusy(true);
    setError("");
    const { request, action, links } = pending;
    const base = `/api/orgs/${request.organizationId}/requests/${request.id}`;
    try {
      if (action === "start") await api(base + "/allocate", json("POST", { expectedVersion: request.version }));
      else if (action === "share") {
        const latest = await api<{request: Request}>(base);
        if (latest.request.version !== request.version) throw new ApiError(409, "request_changed_or_stale");
        await api(base + "/submit-deliverable", json("POST", { links, expectedVersion: request.version }));
      } else await api(base + "/transition", json("POST", {
        expectedVersion: request.version,
        toStatus: action === "queue" ? "queued" : action === "revise" ? "in_progress" : "delivered",
        reason: action === "revise" ? reason.trim() : "",
      }));
      setPending(null);
      await onRefresh(request.organizationId);
    } catch (cause) {
      setError(humanError(cause instanceof ApiError ? cause.code : "unexpected_error"));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
    {error && <div role="alert" className="studio-notice">{error}</div>}
    <Kanban value={columns} onValueChange={() => {}} getItemValue={(item) => item.id} onMove={(event) => void move(event)}>
    <KanbanBoard className="kanban-board request-kanban auto-rows-auto">
      {groups.map((g) => {
        const items = columns[g.id];
        return (
          <KanbanColumn value={g.id} className="kanban-column" key={g.id}>
            <header>
              <h2>{g.title}</h2>
              <span>{items.length}</span>
            </header>
            <KanbanColumnContent value={g.id} className="kanban-column-body">
              {items.map((r) => (
                <KanbanItem value={r.id} key={r.id} role="group" tabIndex={-1} aria-label={r.title} className="kanban-card request-board-card">
                <Button variant="ghost" className="h-auto min-w-0 flex-col items-stretch justify-start whitespace-normal p-0 text-left" onClick={() => onOpen(r)}>
                  <span className="status-chip">{label(r.status)}</span>
                  <small>{r.projectName}</small>
                  <h3>{r.title}</h3>
                  <div className="board-card-top">
                    <span>{r.priority} priority</span>
                    <span>
                      {r.laneNumber ? `Lane ${r.laneNumber}` : "No lane"}
                    </span>
                  </div>
                </Button>
                {(canManage || (r.status === "queued" && onReorder)) && <KanbanItemHandle asChild>
                  <Button variant="outline" size="icon-sm" aria-label={`Move ${r.title}`} disabled={busy}><GripVertical /></Button>
                </KanbanItemHandle>}
                </KanbanItem>
              ))}
              {!items.length && (
                <p className="board-empty">No requests in this stage</p>
              )}
            </KanbanColumnContent>
          </KanbanColumn>
        );
      })}
    </KanbanBoard>
    </Kanban>
    <Dialog open={Boolean(pending)} onOpenChange={(open) => { if (!open && !busy) setPending(null); }}>
      <DialogContent>
        <DialogTitle>{pending?.action === "queue" ? "Add to queue" : pending?.action === "start" ? "Start work" : pending?.action === "share" ? "Share for client review" : pending?.action === "revise" ? "Return for revision" : "Close request"}</DialogTitle>
        <DialogDescription>{pending?.request.title}</DialogDescription>
        {pending?.action === "share" && <div><p>Confirm the delivery links before sharing:</p>{pending.links.length ? <ul>{pending.links.map((link) => <li key={link}><a href={link} target="_blank" rel="noreferrer">{link}</a></li>)}</ul> : <p>No links were submitted.</p>}</div>}
        {pending?.action === "revise" && <label>Revision instructions<Textarea value={reason} onChange={(event) => setReason(event.target.value)} maxLength={1000} /></label>}
        {error && <p role="alert">{error}</p>}
        <Button disabled={busy || (pending?.action === "revise" && !reason.trim())} onClick={() => void confirmMove()}>{busy ? "Saving…" : "Confirm move"}</Button>
      </DialogContent>
    </Dialog>
    </>
  );
}
