import { motion, useReducedMotion } from "motion/react";
import { ArrowUpRight, Check, Flag, Hexagon } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "./button";

export type TaskMember = { id: string; name: string; avatarUrl?: string | null };
type TaskItem = { id: string; title: string; status: string; assignees?: TaskMember[] };

const statuses: Record<string, [string, string]> = {
  unassigned: ["Unassigned", "bg-zinc-100 text-zinc-700"],
  assigned: ["Assigned", "bg-sky-50 text-sky-800"],
  in_progress: ["In progress", "bg-amber-50 text-amber-800"],
  blocked: ["Blocked", "bg-rose-50 text-rose-800"],
  internal_review: ["PM review", "bg-violet-100 text-violet-800"],
  done: ["Done", "bg-emerald-50 text-emerald-800"],
};

export function TaskAssignees({ members = [] }: { members?: TaskMember[] }) {
  if (!members.length) return <span className="text-xs text-zinc-600">No assignee</span>;
  return (
    <ul className="flex flex-wrap gap-1.5" aria-label="Assigned to">
      {members.map(({ id, name, avatarUrl }) => (
        <li key={id} className="inline-flex min-w-0 max-w-full items-center gap-1.5 rounded-full border border-current/15 py-0.5 pl-0.5 pr-2 text-xs text-zinc-700">
          <span aria-hidden="true" className="relative grid size-6 shrink-0 place-items-center overflow-hidden rounded-full bg-violet-100 text-[10px] font-semibold text-violet-800">
            {name.trim().split(/\s+/).slice(0, 2).map((word) => Array.from(word)[0] ?? "").join("").toUpperCase()}
            {avatarUrl && <img src={avatarUrl} alt="" loading="lazy" className="absolute inset-0 size-full object-cover" onError={(event) => { event.currentTarget.hidden = true; }} />}
          </span>
          <span className="min-w-0 break-words">{name}</span>
        </li>
      ))}
    </ul>
  );
}

export function TaskProgressCard({ title, organization, priority, tasks, onOpen, onTaskOpen }: {
  title: string;
  organization: string;
  priority?: string;
  tasks: TaskItem[];
  onOpen: () => void;
  onTaskOpen?: (id: string) => void;
}) {
  const reduceMotion = useReducedMotion();
  const done = tasks.filter((task) => task.status === "done").length;
  const percent = tasks.length ? Math.round(done / tasks.length * 100) : 0;
  return (
    <article className="min-w-0 rounded-2xl border border-zinc-200 bg-white p-4 text-zinc-900 shadow-sm sm:p-5">
      <header className="flex items-start gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-violet-50 text-violet-800"><Hexagon size={18} aria-hidden="true" /></span>
        <div className="min-w-0 grow">
          <p className="break-words text-xs text-zinc-600">{organization}</p>
          <h3 className="break-words text-base font-semibold">{title}</h3>
        </div>
        <Button type="button" size="icon" variant="ghost" aria-label={`Open request ${title}`} onClick={onOpen}><ArrowUpRight aria-hidden="true" /></Button>
      </header>
      <div className="mt-4 rounded-xl border border-zinc-200 px-3 py-2">
        <div className="flex items-center justify-between gap-2 text-xs font-medium">
          <span>{done} of {tasks.length} tasks done</span><span>{percent}%</span>
        </div>
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-zinc-100" role="progressbar" aria-label={`${title} tasks completed`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
          <motion.div className="h-full origin-left rounded-full bg-violet-600" initial={false} animate={{ scaleX: percent / 100 }} transition={reduceMotion ? { duration: 0 } : { type: "spring", stiffness: 120, damping: 20 }} />
        </div>
      </div>
      <ul className="mt-3 divide-y divide-zinc-100">
        {tasks.map((task) => {
          const [label, style] = statuses[task.status] ?? [task.status, "bg-zinc-100 text-zinc-700"];
          return (
            <li key={task.id} className="grid gap-2 py-2.5">
              <div className="flex flex-wrap items-start gap-2">
                <span aria-hidden="true" className={cn("mt-0.5 grid size-4 shrink-0 place-items-center rounded-full border", task.status === "done" ? "border-violet-700 bg-violet-700 text-white" : "border-zinc-300")}>
                  {task.status === "done" && <Check size={11} strokeWidth={3} />}
                </span>
                {onTaskOpen ? <button type="button" className="min-w-0 flex-1 break-words text-left text-sm font-medium hover:underline focus-visible:outline-ring" onClick={() => onTaskOpen(task.id)}>{task.title}</button>
                  : <span className="min-w-0 flex-1 break-words text-sm font-medium">{task.title}</span>}
                <span className={cn("shrink-0 rounded-md px-2 py-0.5 text-xs font-medium", style)}>{label}</span>
              </div>
              <div className="pl-6"><TaskAssignees members={task.assignees} /></div>
            </li>
          );
        })}
      </ul>
      {priority && <p className="mt-2 flex items-center gap-1.5 text-xs text-zinc-600"><Flag size={13} aria-hidden="true" /> Request priority <span className="font-medium capitalize">{priority}</span></p>}
    </article>
  );
}
