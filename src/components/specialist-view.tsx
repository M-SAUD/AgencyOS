import { useState } from "react";
import { ArrowRight, BriefcaseBusiness, Clock3, FileText, Layers3 } from "lucide-react";
import type { Request, Task } from "../app-types";
import { PageHeading, StatCard, EmptyState, statusLabel, statusClass } from "./app-utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

export function SpecialistView({
  tasks,
  requests,
  onOpen,
  onChange,
}: {
  tasks: Task[];
  requests: Request[];
  onOpen: (request: Request) => void;
  onChange: (task: Task, status: string, reason?: string) => void;
}) {
  return (
    <>
      <PageHeading

        title="My assignments"
        copy="The approved brief, production notes and client feedback for your assignments."
      />
      <div className="stat-grid specialist-stats">
        <StatCard
          label="My assignments"
          value={tasks.length}
          caption="Current work from your PMs"
          icon={<BriefcaseBusiness size={18} />}
          tone="violet"
        />
        <StatCard
          label="In progress"
          value={tasks.filter((task) => task.status === "in_progress").length}
          caption="Tasks you’re moving forward"
          icon={<Layers3 size={18} />}
          tone="mint"
        />
        <StatCard
          label="Blocked"
          value={tasks.filter((task) => task.status === "blocked").length}
          caption="Share what would unblock you"
          icon={<Clock3 size={18} />}
          tone="peach"
        />
      </div>
      <div className="section-heading">
        <div>
          <span className="eyebrow">ASSIGNED TO YOU</span>
          <h2>My assignments</h2>
        </div>
        <span className="muted-label">{tasks.length} tasks</span>
      </div>
      {tasks.length ? (
        <div className="task-grid">
          {tasks.map((task) => {
            const request = requests.find(
              (item) =>
                item.id === task.request_id &&
                item.organizationId === task.organization_id,
            );
            return (
              <Card key={task.id} className="surface-card task-card">
                <div className="task-card-top">
                  <span className="task-icon">
                    <FileText size={17} />
                  </span>
                  <Badge className={statusClass(task.status)}>
                    {statusLabel(task.status)}
                  </Badge>
                </div>
                <span className="eyebrow">
                  {task.organization_name} · {task.request_title}
                </span>
                <h3>{task.title}</h3>
                {task.internal_scope && (
                  <div className="task-context">
                    <strong>Production notes</strong>
                    <p>{task.internal_scope}</p>
                  </div>
                )}
                {task.objective && (
                  <div className="task-context">
                    <strong>Request objective</strong>
                    <p>{task.objective}</p>
                  </div>
                )}
                {task.approved_brief && (
                  <details className="task-brief">
                    <summary>Approved brief</summary>
                    <p>{task.approved_brief}</p>
                  </details>
                )}
                {task.latest_feedback && (
                  <div className="block-reason">
                    <strong>Latest client feedback</strong>
                    <span>{task.latest_feedback}</span>
                  </div>
                )}
                {task.block_reason && (
                  <div className="block-reason">
                    <strong>Blocked by</strong>
                    <span>{task.block_reason}</span>
                  </div>
                )}
                {request && (
                  <button
                    className="quiet-link task-context-link"
                    onClick={() => onOpen(request)}
                  >
                    Open request files and discussion <ArrowRight size={14} />
                  </button>
                )}
                <div className="task-actions">
                  {task.status === "assigned" && (
                    <Button
                      size="sm"
                      onClick={() => onChange(task, "in_progress")}
                    >
                      Start task
                    </Button>
                  )}
                  {task.status === "in_progress" && (
                    <Button
                      size="sm"
                      onClick={() => onChange(task, "submitted")}
                    >
                      Submit for PM review
                    </Button>
                  )}
                  <TaskStateMenu task={task} onChange={onChange} />
                </div>
              </Card>
            );
          })}
        </div>
      ) : (
        <EmptyState
          title="No tasks assigned"
          copy="When a PM assigns work to you, the brief and key context will show here."
        />
      )}
    </>
  );
}


function TaskStateMenu({
  task,
  onChange,
}: {
  task: Task;
  onChange: (task: Task, status: string, reason?: string) => void;
}) {
  const [reason, setReason] = useState("");
  if (task.status === "blocked")
    return (
      <div className="unblock-form">
        <Input
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          placeholder="What changed?"
          aria-label="What changed to unblock this task"
        />
        <Button
          size="sm"
          variant="outline"
          onClick={() => onChange(task, "in_progress")}
        >
          Resume
        </Button>
      </div>
    );
  if (task.status === "in_progress")
    return (
      <div className="unblock-form">
        <Input
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          placeholder="Why is it blocked?"
          aria-label="Why is this task blocked"
        />
        <Button
          size="sm"
          variant="outline"
          disabled={!reason.trim()}
          onClick={() => onChange(task, "blocked", reason)}
        >
          Mark blocked
        </Button>
      </div>
    );
  return null;
}

