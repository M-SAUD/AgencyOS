import { ArrowUpRight, ChevronDown, ChevronUp, FileText, MessageCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PriorityPill, formatDate, statusClass, statusLabel } from "./app-utils";
import type { GlobalRole, Project, Request } from "../app-types";

export function RequestTable({
  requests,
  onOpen,
  onTransition,
  onReorder,
  role,
  projects,
}: {
  requests: Request[];
  onOpen: (request: Request) => void;
  onTransition?: (
    request: Request,
    status: string,
    reason?: string,
  ) => Promise<void>;
  onReorder?: (
    requestId: string,
    targetIndex: number,
    organizationId: string,
  ) => void;
  role?: GlobalRole;
  projects?: Project[];
}) {
  const queued = requests
    .filter((request) => request.status === "queued")
    .sort((left, right) => left.queuePosition - right.queuePosition);
  const queueIndex = new Map(
    queued.map((request, index) => [request.id, index]),
  );
  return (
    <div className="table-scroll">
      <table className="request-table">
        <thead>
          <tr>
            <th>Request</th>
            <th>Project</th>
            <th>Priority</th>
            <th>Status</th>
            <th>Lane</th>
            <th>Updated</th>
            <th>
              <span className="sr-only">Actions and queue order</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {requests.map((request) => {
            const position = queueIndex.get(request.id);
            const canMove = position !== undefined && onReorder !== undefined;
            const drop = (event: React.DragEvent<HTMLTableRowElement>) => {
              event.preventDefault();
              const movedId = event.dataTransfer.getData("text/plain");
              const moved = queued.find((item) => item.id === movedId);
              if (moved && position !== undefined && moved.id !== request.id)
                onReorder?.(moved.id, position, request.organizationId);
            };
            return (
              <tr
                key={request.id}
                className={canMove ? "queue-draggable-row" : undefined}
                draggable={canMove}
                onDragStart={
                  canMove
                    ? (event) =>
                        event.dataTransfer.setData("text/plain", request.id)
                    : undefined
                }
                onDragOver={
                  canMove ? (event) => event.preventDefault() : undefined
                }
                onDrop={canMove ? drop : undefined}
              >
                <td>
                  <button
                    className="table-title"
                    onClick={() => onOpen(request)}
                  >
                    {request.title}
                    <small>{request.serviceType || "Creative request"}</small>
                  </button>
                </td>
                <td>{request.projectName}</td>
                <td>
                  <PriorityPill priority={request.priority} />
                </td>
                <td>
                  <Badge className={statusClass(request.status)}>
                    {statusLabel(request.status)}
                  </Badge>
                </td>
                <td>
                  {request.laneNumber ? (
                    <span className="lane-label">
                      Lane {request.laneNumber}
                    </span>
                  ) : (
                    <span className="muted-label">—</span>
                  )}
                </td>
                <td>{formatDate(request.updatedAt)}</td>
                <td className="table-action">
                  <button
                    className="icon-button"
                    onClick={() => onOpen(request)}
                    aria-label={`Open ${request.title}`}
                  >
                    <ArrowUpRight size={15} />
                  </button>
                  {canMove && (
                    <div className="queue-move-controls">
                      <button
                        className="icon-button queue-move-button"
                        onClick={() =>
                          onReorder?.(
                            request.id,
                            position - 1,
                            request.organizationId,
                          )
                        }
                        disabled={position === 0}
                        aria-label={`Move ${request.title} up in the queue`}
                        title="Move up"
                      >
                        <ChevronUp size={14} />
                      </button>
                      <button
                        className="icon-button queue-move-button"
                        onClick={() =>
                          onReorder?.(
                            request.id,
                            position + 1,
                            request.organizationId,
                          )
                        }
                        disabled={position === queued.length - 1}
                        aria-label={`Move ${request.title} down in the queue`}
                        title="Move down"
                      >
                        <ChevronDown size={14} />
                      </button>
                    </div>
                  )}
                  {role === "pm" &&
                    request.status === "brief_ready" &&
                    onTransition && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => void onTransition(request, "queued")}
                      >
                        Queue
                      </Button>
                    )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {projects && projects.length === 0 && (
        <span className="table-footnote">
          Create a project first to group requests.
        </span>
      )}
    </div>
  );
}

export function RequestRow({
  request,
  onClick,
  emphasize,
}: {
  request: Request;
  onClick: () => void;
  emphasize?: boolean;
}) {
  return (
    <button
      className={`request-row ${emphasize ? "request-row-emphasize" : ""}`}
      onClick={onClick}
    >
      <span className={`request-type-icon ${emphasize ? "warm" : ""}`}>
        {emphasize ? <MessageCircle size={15} /> : <FileText size={15} />}
      </span>
      <span className="request-row-copy">
        <strong>{request.title}</strong>
        <small>
          {request.projectName} <span>·</span>{" "}
          {request.serviceType || statusLabel(request.status)}
        </small>
      </span>
      <Badge className={statusClass(request.status)}>
        {statusLabel(request.status)}
      </Badge>
      <ArrowUpRight className="request-arrow" size={15} />
    </button>
  );
}

