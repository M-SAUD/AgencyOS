import { ArrowRight, ArrowUpRight, ChevronRight, ClipboardCheck, Clock3, FolderKanban, Plus } from "lucide-react";
import type { Organization, Project, Request, Onboarding } from "../app-types";
import { PageHeading, CompactEmpty, EmptyState, initials } from "./app-utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { OnboardingCard } from "./onboarding-card";
import { OnboardingFiles } from "./onboarding-review";
import { RequestRow } from "./request-table";
import { ClientWorkspaceLogo } from "./client-logo-settings";
import { ClientOnboardingChecklist } from "./client-dashboard";
import { ClientOverviewPanel } from "./client-dashboard";
import type { ClientChecklistItem } from "./client-dashboard";
import type { ClientOverviewData } from "./client-dashboard";

export function clientNeedsAction(request: Request) {
  return request.nextAction.canAct;
}

export function ClientView({
  loadState,
  onRetry,
  organization,
  projects,
  requests,
  onboarding,
  overview,
  onSaveOnboarding,
  onToggleChecklistItem,

  onDownloadOnboardingFile,
  onUploadOnboardingFile,
  onCreateRequest,
  onOpen,
  onSelectView,
  onOpenActivity,
}: {
  loadState: "loading" | "error" | "ready";
  onRetry: () => void;
  organization: Organization | null;
  projects: Project[];
  requests: Request[];
  onboarding: Onboarding | null;
  overview: ClientOverviewData | null;
  onSaveOnboarding: (answers: Record<string, unknown>, submit: boolean, expectedAnswers: Record<string, unknown>) => Promise<void>;
  onToggleChecklistItem: (item: ClientChecklistItem, complete: boolean) => void;

  onDownloadOnboardingFile: (fileId: string, name: string) => void;
  onUploadOnboardingFile: (file: File) => Promise<void>;
  onCreateRequest: () => void;
  onOpen: (request: Request) => void;
  onSelectView: (view: string, filter?: string) => void;
  onOpenActivity: (requestId: string) => void;
}) {
  if (loadState === "loading") return <p className="workspace-state" role="status">Loading overview...</p>;
  if (loadState === "error") return <div className="workspace-state" role="alert"><p>Could not load this workspace.</p><Button variant="outline" onClick={onRetry}>Retry</Button></div>;
  if (!organization)
    return (
      <EmptyState
        title="No client workspace assigned"
        copy="A studio admin will set up your account and introduce your project manager."
      />
    );
  const attention = requests.filter((request) =>
    clientNeedsAction(request),
  );
  const active = requests.filter((request) =>
    ["in_progress", "internal_review", "client_review"].includes(
      request.status,
    ),
  );
  const queued = requests.filter((request) => request.status === "queued");
  const capacity =
    (organization.included_lanes ?? 0) + (organization.extra_lanes ?? 0);
  const onboardingPending = !onboarding || onboarding.status !== "complete";
  const canSubmitRequest = organization.client_role === "owner" || organization.can_submit === 1;
  return (
    <>
      <ClientWorkspaceLogo org={organization.id} name={organization.name} />
      <PageHeading
        title="Overview"
        copy=""
        action={
          <Button
            onClick={onCreateRequest}
            disabled={
              organization.subscription_state === "paused" || onboardingPending || !canSubmitRequest
            }
          >
            <Plus size={16} /> New request
          </Button>
        }
      />
      {organization.subscription_state === "paused" && (
        <div className="notice-banner pause-banner">
          <span className="notice-icon">
            <Clock3 size={17} />
          </span>
          <div>
            <strong>Your plan is paused</strong>
            <p>
              You can follow current work and share feedback. New requests and
              lane starts are paused until your plan is active again.
            </p>
          </div>
        </div>
      )}
      {overview ? <ClientOverviewPanel overview={overview} onOpenRequest={onOpenActivity} /> :
        <div className="workspace-state" role="alert"><p>Could not load activity and checklist.</p><Button variant="outline" onClick={onRetry}>Retry</Button></div>}
      {onboardingPending && onboarding && (
        <details id="client-onboarding" className="client-onboarding-details" open={onboarding.status === "not_started" || onboarding.status === "in_progress"}>
          <summary>{["submitted", "pm_review"].includes(onboarding.status) ? "Details sent to your project manager" : "Set up your company details"}</summary>
          <OnboardingCard key={onboarding.id} onboarding={onboarding} onSave={onSaveOnboarding} canEdit={canSubmitRequest} />
        </details>
      )}
      {onboardingPending && !onboarding && (
        <div className="notice-banner" id="client-onboarding">
          <span className="notice-icon">
            <ClipboardCheck size={17} />
          </span>
          <div>
            <strong>Could not load onboarding</strong>
            <p>
              Try loading the setup details again. If this continues, contact your project manager.
            </p>
          </div>
          <Button variant="outline" onClick={onRetry}>Retry</Button>
        </div>
      )}
      {onboarding && (
        <OnboardingFiles
          files={onboarding.files}
          onDownloadFile={onDownloadOnboardingFile}
          onUploadFile={onUploadOnboardingFile}
          canUpload={canSubmitRequest}
        />
      )}
      {overview && <ClientOnboardingChecklist
        items={overview?.checklist ?? []}
        canContinueSetup={canSubmitRequest}
        onContinueSetup={() => {
          const section = document.getElementById("client-onboarding");
          if (section instanceof HTMLDetailsElement) section.open = true;
          section?.scrollIntoView({ behavior: "smooth", block: "center" });
        }}
        onToggle={onToggleChecklistItem}
      />}
      <div className="client-work-context">
        <span>{organization.active_lanes ?? active.length} active lanes{capacity > 0 ? ` of ${capacity}` : ""}</span>
        <span aria-hidden="true">·</span>
        <span>{queued.length} queued</span>
        {organization.primary_pm && <><span aria-hidden="true">·</span><span>PM: {organization.primary_pm}</span></>}
      </div>
      <div className="section-heading">
        <div>
          
          <h2>Requests</h2>
        </div>
        <button className="quiet-link" onClick={() => onSelectView("requests")}>
          See all requests <ArrowRight size={15} />
        </button>
      </div>
      <div className="work-grid">
        <Card className="surface-card work-card">
          <div className="card-heading-row">
            <div>
              
              <h3>In production</h3>
            </div>
            <span className="count-pill">{active.length}</span>
          </div>
          {active.length ? (
            <div className="work-list">
              {active.slice(0, 4).map((request) => (
                <RequestRow
                  key={request.id}
                  request={request}
                  onClick={() => onOpen(request)}
                />
              ))}
            </div>
          ) : (
            <CompactEmpty
              title="No requests in production"
              copy="When work is underway, you’ll see its next step here."
            />
          )}
        </Card>
        <Card className="surface-card work-card review-card">
          <div className="card-heading-row">
            <div>
              
              <h3>Needs your action</h3>
            </div>
            <span className="count-pill warm">{attention.length}</span>
          </div>
          {attention.length ? (
            <div className="work-list">
              {attention.slice(0, 4).map((request) => (
                <RequestRow
                  key={request.id}
                  request={request}
                  onClick={() => onOpen(request)}
                  emphasize
                />
              ))}
            </div>
          ) : (
            <CompactEmpty
              title="You’re all caught up"
              copy=""
            />
          )}
        </Card>
      </div>
      <div className="lower-grid">
        <Card className="surface-card queue-card">
          <div className="card-heading-row">
            <div>
              
              <h3>Queue</h3>
            </div>
            <button
              className="icon-button"
              onClick={() => onSelectView("requests")}
              aria-label="View request queue"
            >
              <ArrowUpRight size={16} />
            </button>
          </div>
          {queued.length ? (
            queued.slice(0, 4).map((request, index) => (
              <div className="queue-row" key={request.id}>
                <span className="queue-number">
                  {String(index + 1).padStart(2, "0")}
                </span>
                <button className="queue-title" onClick={() => onOpen(request)}>
                  {request.title}
                  <small>{request.serviceType || request.projectName}</small>
                </button>
                <Badge variant="outline">Queued</Badge>
              </div>
            ))
          ) : (
            <CompactEmpty
              title="No queued requests"
              copy=""
            />
          )}
        </Card>
        <Card className="surface-card pm-card">
          <div className="pm-orbit">
            <span>{initials(organization.primary_pm ?? "Studio")}</span>
          </div>
          <div className="pm-card-content">
            
            <h3>{organization.primary_pm ?? "No project manager assigned"}</h3>
            <p>
              {organization.primary_pm
                ? "Your project manager keeps the brief, priorities and next steps connected."
                : "A studio admin will introduce your primary PM soon."}
            </p>
            {organization.primary_pm_email && (
              <a
                href={`mailto:${organization.primary_pm_email}`}
                className="quiet-link"
              >
                Contact {organization.primary_pm?.split(" ")[0]}{" "}
                <ArrowUpRight size={14} />
              </a>
            )}
          </div>
        </Card>
      </div>
      <div className="section-heading project-section-heading">
        <div>
          
          <h2>Your projects</h2>
        </div>
        <button className="quiet-link" onClick={() => onSelectView("projects")}>
          Browse projects <ArrowRight size={15} />
        </button>
      </div>
      <div className="project-grid">
        {projects.slice(0, 3).map((project, index) => (
          <button
            className="project-tile"
            key={project.id}
            onClick={() => onSelectView("projects")}
          >
            <span className={`project-art art-${index + 1}`}>
              <FolderKanban size={20} />
            </span>
            <span>
              <strong>{project.name}</strong>
              <small>
                {project.request_count ?? 0} requests · {project.state}
              </small>
            </span>
            <ChevronRight size={17} />
          </button>
        ))}
        {projects.length === 0 && (
          <CompactEmpty
            title="No projects yet"
            copy=""
          />
        )}
      </div>
    </>
  );
}

