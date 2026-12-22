import { ArrowRight, BriefcaseBusiness, ChevronRight, ClipboardCheck, Clock3, FileText, Layers3, MessageCircle, Plus, Sparkles, Users } from "lucide-react";
import type { Organization, Request, Task, Onboarding } from "../app-types";
import { PageHeading, StatCard, CompactEmpty, initials } from "./app-utils";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { OnboardingFiles } from "./onboarding-review";
import { RequestRow } from "./request-table";
import { RequestTable } from "./request-table";
import { ClientChecklistSettings } from "./client-checklist-settings";
import { StaffQuickStart } from "./staff-quick-start";

export function pmNeedsReview(status: string, nextOwner?: string) {
  return ["submitted", "pm_review", "internal_review", "revision_requested", "approved"].includes(status) ||
    (status === "brief_ready" && nextOwner === "studio");
}

export function PmView({
  userId,
  organizations,
  requests,
  tasks,
  onboarding,
  onReviewOnboarding,

  onDownloadOnboardingFile,
  onUploadOnboardingFile,
  onSelect,
  onOpen,
  onCreateProject,
  onCreateRequest,
  onTransition,
}: {
  userId: string;
  organizations: Organization[];
  requests: Request[];
  tasks: Task[];
  onboarding: Onboarding | null;
  onReviewOnboarding: () => void;

  onDownloadOnboardingFile: (fileId: string, name: string) => void;
  onUploadOnboardingFile: (file: File) => Promise<void>;
  onSelect: (id: string) => void;
  onOpen: (request: Request) => void;
  onCreateProject: () => void;
  onCreateRequest: () => void;
  onTransition: (
    request: Request,
    status: string,
    reason?: string,
  ) => Promise<void>;
}) {
  const waiting = requests.filter((request) => pmNeedsReview(request.status, request.nextAction.owner));
  const active = requests.filter((request) =>
    ["in_progress", "internal_review", "client_review", "revision_requested"].includes(
      request.status,
    ),
  );
  const paused = organizations.filter(
    (org) => org.subscription_state === "paused",
  );
  return (
    <>
      <StaffQuickStart userId={userId} role="pm" />
      <PageHeading

        title="PM overview"
        copy="Review requests, assign work and manage delivery."
        action={
          <Button onClick={onCreateRequest}>
            <Plus size={16} /> Prepare a request
          </Button>
        }
      />
      {onboarding && onboarding.status !== "complete" && (
        <div className="notice-banner onboarding-review-banner">
          <span className="notice-icon">
            <ClipboardCheck size={17} />
          </span>
          <div>
            <strong>Onboarding needs your review</strong>
            <p>
              Check the client context, update the checklist and finish setup
              when it is ready.
            </p>
          </div>
          <Button variant="outline" size="sm" onClick={onReviewOnboarding}>
            Review onboarding <ArrowRight size={13} />
          </Button>
        </div>
      )}
      <div className="stat-grid">
        <StatCard
          label="Requests to review"
          value={waiting.length}
          caption="Submissions, revisions and delivery"
          icon={<FileText size={18} />}
          tone="violet"
        />
        <StatCard
          label="Active work"
          value={active.length}
          caption="Across your client organizations"
          icon={<Layers3 size={18} />}
          tone="mint"
        />
        <StatCard
          label="Waiting on clients"
          value={
            requests.filter((request) => request.status === "waiting_on_client")
              .length
          }
          caption="Feedback or materials needed"
          icon={<MessageCircle size={18} />}
          tone="peach"
        />
        <StatCard
          label="Assigned clients"
          value={organizations.length}
          caption="Primary or backup assignment"
          icon={<BriefcaseBusiness size={18} />}
          tone="blue"
        />
      </div>
      {paused.length > 0 && (
        <div className="notice-banner pause-banner">
          <span className="notice-icon">
            <Clock3 size={17} />
          </span>
          <div>
            <strong>
              {paused.length} plan{paused.length > 1 ? "s are" : " is"} paused
            </strong>
            <p>
              Existing requests can finish and release their lanes. New client
              work and lane starts are blocked.
            </p>
          </div>
        </div>
      )}
      {onboarding?.status === "complete" && (
        <OnboardingFiles
          files={onboarding.files}
          onDownloadFile={onDownloadOnboardingFile}
          onUploadFile={onUploadOnboardingFile}
          canUpload
        />
      )}
      <div className="pm-two-column">
        <Card className="surface-card review-queue">
          <div className="card-heading-row">
            <div>
              
              <h3>Needs your review</h3>
            </div>
            <span className="count-pill">{waiting.length}</span>
          </div>
          {waiting.length ? (
            waiting.map((request) => (
              <div key={request.id} className="pm-request-row">
                <RequestRow request={request} onClick={() => onOpen(request)} />
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => request.status === "submitted" ? void onTransition(request, "pm_review") : onOpen(request)}
                >
                  {request.status === "submitted" ? "Review" : "Open"} <ArrowRight size={13} />
                </Button>
              </div>
            ))
          ) : (
            <CompactEmpty
              title="Nothing to review"
              copy="Submissions, revisions and completed reviews will appear here."
            />
          )}
        </Card>
        <div className="pm-side-stack">
          <Card className="surface-card">
            <div className="card-heading-row">
              <div>
                
                <h3>Client roster</h3>
              </div>
              <Users size={17} />
            </div>
            {organizations.slice(0, 5).map((org) => (
              <button
                className="client-roster-row"
                key={org.id}
                onClick={() => onSelect(org.id)}
              >
                <span className="avatar small-avatar">
                  {initials(org.name)}
                </span>
                <span>
                  <strong>{org.name}</strong>
                  <small>{org.industry ?? "Client organization"}</small>
                </span>
                <ChevronRight size={16} />
              </button>
            ))}
            {organizations.length === 0 && (
              <CompactEmpty
                title="No assigned clients yet"
                copy="An admin can assign a client organization to you."
              />
            )}
          </Card>
          {organizations.length > 0 && <Card className="surface-card pm-client-checklists">
            <div className="card-heading-row"><div><h3>Client checklists</h3></div><ClipboardCheck size={17} /></div>
            <p>Complete studio-owned setup items. Clients see their own assigned items in their workspace.</p>
            {organizations.map((org) => <details className="pm-checklist-disclosure" key={`checklist-${org.id}`}>
              <summary>{org.name}<ChevronRight size={15} aria-hidden="true" /></summary>
              <ClientChecklistSettings org={org.id} canManageItems={false} />
            </details>)}
          </Card>}
          <Card className="focus-note">
            <span className="focus-note-icon">
              <Sparkles size={19} />
            </span>
            
            <h3>Projects</h3>
            <p>
              Group related requests for the selected client.
            </p>
            <button className="quiet-link" onClick={onCreateProject}>
              Create a project <ArrowRight size={14} />
            </button>
          </Card>
        </div>
      </div>
      <div className="section-heading">
        <div>
          
          <h2>Active work</h2>
        </div>
        <span className="muted-label">
          {tasks.length} specialist task{tasks.length === 1 ? "" : "s"}
        </span>
      </div>
      <Card className="surface-card table-card">
        {active.length ? (
          <RequestTable requests={active} onOpen={onOpen} />
        ) : (
          <CompactEmpty
            title="No active work yet"
            copy="Once a request has a clear brief and an available lane, it will show here."
          />
        )}
      </Card>
    </>
  );
}

