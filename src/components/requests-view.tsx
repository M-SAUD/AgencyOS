import { useLocation, useNavigate } from "react-router-dom";
import { ClipboardCheck, Clock3, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { RequestTable } from "./request-table";
import { RequestQueue } from "./request-queue";
import { RequestBoard } from "./work-board";
import { clientNeedsAction } from "./client-view";
import { PageHeading } from "./app-utils";
import type { Actor, Organization, Project, Request } from "../app-types";

export function RequestsView({
  loadState,
  onRetry,
  actor,
  organization,
  requests,
  projects,
  onCreate,
  onOpen,
  onReorder,
  onRefresh,
}: {
  loadState: "loading" | "error" | "ready";
  onRetry: () => void;
  actor: Actor;
  organization: Organization | null;
  requests: Request[];
  projects: Project[];
  onCreate: () => void;
  onOpen: (request: Request) => void;
  onRefresh: (organizationId: string) => Promise<void>;
  onTransition: (
    request: Request,
    status: string,
    reason?: string,
  ) => Promise<void>;
  onReorder: (
    requestId: string,
    targetIndex: number,
    organizationId: string,
  ) => void;
}) {
  const filterLocation = useLocation(),
    filterNavigate = useNavigate();
  const params = new URLSearchParams(filterLocation.search);
  const requestedView = params.get("view");
  const view = requestedView === "list" || requestedView === "queue" ? requestedView : "board";
  const client = actor.globalRole === "client";
  const setOption = (key: string, value: string, defaultValue: string) => {
    const next = new URLSearchParams(params);
    if (value === defaultValue) next.delete(key);
    else next.set(key, value);
    filterNavigate({ pathname: filterLocation.pathname, search: next.toString() });
  };
  const filterOptions = client
    ? [
        { id: "all", label: "All work" },
        { id: "needs_action", label: "Needs your action" },
        { id: "in_progress", label: "In progress" },
        { id: "queued", label: "Queued" },
      ]
    : [
        { id: "all", label: "All work" },
        { id: "submitted", label: "Needs review" },
        { id: "in_progress", label: "In progress" },
        { id: "queued", label: "Queued" },
        { id: "client_review", label: "Client review" },
      ];
  const requestedFilter = params.get("filter");
  const filter = filterOptions.some((option) => option.id === requestedFilter) ? requestedFilter : "all";
  const filtered = requests.filter((request) => {
    if (filter === "all") return true;
    if (client && filter === "needs_action")
      return clientNeedsAction(request);
    if (filter === "submitted") {
      return [
        "submitted",
        "pm_review",
        "needs_client_info",
        "internal_review",
        "brief_ready",
      ].includes(request.status);
    }
    if (client && filter === "in_progress")
      return request.status === "in_progress";
    return request.status === filter;
  });
  const canCreate =
    actor.globalRole === "pm" ||
    actor.globalRole === "admin" ||
    actor.globalRole === "super_admin" ||
    (actor.globalRole === "client" && (organization?.client_role === "owner" || organization?.can_submit === 1));
  const canReorder =
    actor.globalRole === "pm" ||
    actor.globalRole === "admin" ||
    actor.globalRole === "super_admin" ||
    (actor.globalRole === "client" && (organization?.client_role === "owner" || organization?.can_submit === 1));
  const paused =
    organization?.subscription_state === "paused" ||
    organization?.status === "paused";
  const clientNeedsOnboarding =
    actor.globalRole === "client" &&
    organization?.onboarding_status !== "complete";
  const createDisabled = !organization || paused || clientNeedsOnboarding || loadState !== "ready";
  return (
    <>
      <PageHeading

        title={actor.globalRole === "pm" ? "Studio queue" : "Requests"}
        copy={
          organization
            ? `Requests and updates for ${organization.name}.`
            : "Requests and updates in one place."
        }
        action={
          canCreate && (
            <Button onClick={onCreate} disabled={createDisabled}>
              <Plus size={16} /> New request
            </Button>
          )
        }
      />
      {loadState === "ready" && organization && clientNeedsOnboarding && (
        <div className="notice-banner">
          <span className="notice-icon">
            <ClipboardCheck size={17} />
          </span>
          <div>
            <strong>Finish onboarding first</strong>
            <p>
              Your project manager will help finish setup before you can send a request.
            </p>
          </div>
        </div>
      )}
      {paused && (
        <div className="notice-banner pause-banner">
          <span className="notice-icon">
            <Clock3 size={17} />
          </span>
          <div>
            <strong>Your plan is paused</strong>
            <p>
              You can update existing requests and follow current work. New
              requests and lane starts are paused.
            </p>
          </div>
        </div>
      )}
      <div className="filter-bar request-toolbar">
        {view === "queue" ? <p className="muted-label">Active lanes and requests waiting to start</p> : <div className="filter-tabs" role="group" aria-label="Filter requests">
          {filterOptions.map((item) => (
            <button
              key={item.id}
              className={filter === item.id ? "selected" : ""}
              aria-pressed={filter === item.id}
              onClick={() => setOption("filter", item.id, "all")}
            >
              {item.label}
            </button>
          ))}
        </div>}
        <div className="request-view-switch" role="group" aria-label="Request view">
          {(["board", "list", "queue"] as const).map((mode) => (
            <Button key={mode} size="sm" variant={view === mode ? "default" : "ghost"} aria-pressed={view === mode}
              className="capitalize" onClick={() => setOption("view", mode, "board")}>{mode}</Button>
          ))}
        </div>
      </div>
      {loadState === "loading" ? <p className="workspace-state" role="status">Loading requests...</p> :
      loadState === "error" ? <div className="workspace-state" role="alert"><p>Could not load requests.</p><Button variant="outline" onClick={onRetry}>Retry</Button></div> :
      view === "queue" ? (
        <RequestQueue requests={requests} onOpen={onOpen} onReorder={canReorder ? onReorder : undefined} />
      ) : filtered.length === 0 ? (
        <p className="board-empty" role="status">{requests.length ? "No requests match this filter." : "No requests yet."}</p>
      ) : view === "list" ? (
        <RequestTable requests={filtered} onOpen={onOpen} projects={projects} />
      ) : (
        <RequestBoard requests={filtered} onOpen={onOpen} onRefresh={onRefresh}
          canManage={actor.globalRole === "pm" || actor.globalRole === "admin" || actor.globalRole === "super_admin"}
          onReorder={filter === "all" && canReorder ? onReorder : undefined} />
      )}
    </>
  );
}

