import { motion } from "motion/react";
import { ArrowRight, Check, Circle, Clock3, ListChecks } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";

export type ClientOverviewData = {
  summary: {
    requestsThisMonth: number;
    pendingRequests: number;
    completedRequests: number;
  };
  activity: {
    id: string;
    request_id: string;
    request_title: string;
    event_type: string;
    to_status: string | null;
    created_at: string;
    actor_name: string | null;
  }[];
  checklist: ClientChecklistItem[];
  timezone: string;
};

export type ClientChecklistItem = {
  id: string;
  title: string;
  description: string;
  completion_owner: "client" | "studio";
  completed_by_me: number;
  studio_completed_at: string | null;
  client_completed_count: number;
  total_client_members: number;
  created_at: string;
  state: string;
  builtin: boolean;
};

export function ClientOnboardingChecklist({
  items,
  onContinueSetup,
  onToggle,
  canContinueSetup,
}: {
  items: ClientChecklistItem[];
  onContinueSetup: () => void;
  onToggle: (item: ClientChecklistItem, complete: boolean) => void;
  canContinueSetup: boolean;
}) {
  const completeCount = items.filter((item) => item.state === "complete").length;
  const progress = items.length ? Math.round((completeCount / items.length) * 100) : 0;

  return (
    <motion.section
      className="client-checklist-shell"
      initial={{ opacity: 0, y: 5 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.18, ease: "easeOut" }}
      aria-labelledby="client-checklist-title"
    >
      <Card className="client-checklist">
        <div className="client-checklist-heading">
          <span className="checklist-icon"><ListChecks size={18} /></span>
          <div>
            <span className="eyebrow">GETTING STARTED</span>
            <h2 id="client-checklist-title">Setup checklist</h2>
          </div>
          <span className="checklist-progress">{completeCount} of {items.length} done</span>
        </div>
        <Progress
          className="client-checklist-progressbar"
          value={progress}
          aria-label={`Setup checklist: ${completeCount} of ${items.length} items complete`}
          aria-valuetext={`${progress}% complete`}
        />
        <div className="client-checklist-items">
          {items.map((item) => {
            const done = item.state === "complete";
            const waitingReview = item.builtin && ["submitted", "pm_review"].includes(item.state);
            return (
              <div className={`client-checklist-item ${done ? "is-done" : ""}`} key={item.id}>
                <span className="checklist-state" aria-label={done ? "Complete" : "To do"}>
                  {done ? <Check size={15} /> : <Circle size={15} />}
                </span>
                <ListChecks className="checklist-item-icon" size={16} aria-hidden="true" />
                <span className="checklist-item-copy">
                  <strong>{item.title}</strong>
                  <small>{item.description || (waitingReview ? "Sent to your PM for review" : item.completion_owner === "studio" ? done ? "Completed by Zellink" : "Zellink team is working on this" : done ? "Completed by you" : "Your checklist item")}</small>
                </span>
                {item.builtin && !done && !waitingReview && (canContinueSetup
                  ? <Button variant="ghost" size="sm" onClick={onContinueSetup}>Continue setup<ArrowRight size={14} /></Button>
                  : <small className="checklist-item-owner-note">Ask your workspace owner to complete setup</small>)}
                {!item.builtin && item.completion_owner === "client" && <Button variant={done ? "ghost" : "outline"} size="sm" onClick={() => onToggle(item, !done)}>{done ? "Undo" : "Mark done"}</Button>}
              </div>
            );
          })}
          {items.length === 0 && <p className="client-activity-empty">Your project manager will add any client-specific setup tasks here.</p>}
        </div>
      </Card>
    </motion.section>
  );
}

export function ClientOverviewPanel({
  overview,
  onOpenRequest,
}: {
  overview: ClientOverviewData | null;
  onOpenRequest: (requestId: string) => void;
}) {
  const summary = overview?.summary;
  const metrics = [
    { label: "Requests this month", value: summary?.requestsThisMonth ?? "—", note: "Created this month" },
    { label: "Pending requests", value: summary?.pendingRequests ?? "—", note: "Waiting for work or a next step" },
    { label: "Completed", value: summary?.completedRequests ?? "—", note: "Delivered requests" },
  ];
  return (
    <div className="client-overview-panel">
      <div className="client-summary-grid">
        {metrics.map((metric) => (
          <Card className="surface-card client-summary-card" key={metric.label}>
            <span className="eyebrow">{metric.label}</span>
            <strong>{metric.value}</strong>
            <small>{metric.note}</small>
          </Card>
        ))}
      </div>
      <Card className="surface-card client-activity-card">
        <div className="card-heading-row">
          <div><span className="eyebrow">WORK HISTORY</span><h3>Recent activity</h3></div>
          <Clock3 size={16} aria-hidden="true" />
        </div>
        {overview ? overview.activity.length ? (
          <ol className="client-activity-list">
            {overview.activity.map((item) => (
              <li key={item.id}>
                <span className="activity-dot" aria-hidden="true" />
                <button className="client-activity-link" onClick={() => onOpenRequest(item.request_id)}>
                  <strong>{statusCopy(item.to_status, item.event_type)}</strong>
                  <span>{item.request_title}</span>
                </button>
                <small>{item.actor_name ? `${item.actor_name} · ` : ""}{formatDateTime(item.created_at, overview.timezone)}</small>
              </li>
            ))}
          </ol>
        ) : <p className="client-activity-empty">Updates to your work will appear here.</p>
        : <p className="client-activity-empty" role="status">Loading activity…</p>}
      </Card>
    </div>
  );
}

function statusCopy(status: string | null, event: string): string {
  if (status) return `Request moved to ${status.replaceAll("_", " ")}`;
  return event.replaceAll("_", " ");
}

function formatDateTime(value: string, timezone: string): string {
  return new Intl.DateTimeFormat(undefined, { timeZone: timezone, month: "short", day: "numeric" }).format(new Date(value));
}
