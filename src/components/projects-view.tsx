import { FolderKanban, Plus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState, PageHeading, statusClass, statusLabel } from "./app-utils";
import type { Actor, Organization, Project, Request } from "../app-types";

export function ProjectsView({
  projects,
  requests,
  actor,
  organization,
  onCreate,
  onOpen,
}: {
  projects: Project[];
  requests: Request[];
  actor: Actor;
  organization: Organization | null;
  onCreate: () => void;
  onOpen: (request: Request) => void;
}) {
  const canCreate = Boolean(
    organization &&
      organization.status !== "paused" &&
      organization.status !== "closed" &&
      (actor.globalRole === "pm" || actor.globalRole === "admin" || actor.globalRole === "super_admin" ||
        (actor.globalRole === "client" &&
          (organization.client_role === "owner" || organization.can_submit === 1) &&
          organization.onboarding_status === "complete")),
  );
  return (
    <>
      <PageHeading

        title="Projects"
        copy="Group related requests around a campaign, launch or ongoing goal."
        action={
          canCreate && (
            <Button onClick={onCreate}>
              <Plus size={16} /> Create project
            </Button>
          )
        }
      />
      {projects.length ? (
        <div className="projects-page-grid">
          {projects.map((project, index) => {
            const projectRequests = requests.filter(
              (request) => request.projectId === project.id,
            );
            return (
              <Card key={project.id} className="surface-card project-card">
                <div className={`project-banner art-${(index % 3) + 1}`}>
                  <span>
                    <FolderKanban size={20} />
                  </span>
                  <span className={`project-state-tag ${project.state === "active" ? "project-state-active" : "project-state-neutral"}`}>
                    <i aria-hidden="true" />
                    {project.state.replaceAll("_", " ")}
                  </span>
                </div>
                <div className="project-card-copy">
                  <span className="eyebrow">
                    {projectRequests.length} REQUEST
                    {projectRequests.length === 1 ? "" : "S"}
                  </span>
                  <h3>{project.name}</h3>
                  <p>
                    {project.summary ||
                      "This project keeps related work and decisions together."}
                  </p>
                  {projectRequests.slice(0, 3).map((request) => (
                    <button
                      className="project-request-row"
                      key={request.id}
                      onClick={() => onOpen(request)}
                    >
                      <span className="status-dot" />
                      <span>{request.title}</span>
                      <Badge className={statusClass(request.status)}>
                        {statusLabel(request.status)}
                      </Badge>
                    </button>
                  ))}
                </div>
              </Card>
            );
          })}
        </div>
      ) : (
        <EmptyState
          title="No projects yet"
          copy="Create a project to group related requests."
          action={
            canCreate ? (
              <Button onClick={onCreate}>
                <Plus size={15} /> Create project
              </Button>
            ) : undefined
          }
        />
      )}
    </>
  );
}

