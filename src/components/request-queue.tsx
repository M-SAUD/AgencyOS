import { useState } from "react";
import { ChevronDown, ChevronUp, GripVertical } from "lucide-react";
import { Button } from "./ui/button";
import { statusLabel } from "./app-utils";
import type { Request } from "../app-types";

export function RequestQueue({ requests, onOpen, onReorder, boardColumn = false }: {
  requests: Request[];
  onOpen: (request: Request) => void;
  onReorder?: (requestId: string, targetIndex: number, organizationId: string) => void;
  boardColumn?: boolean;
}) {
  const [dragId, setDragId] = useState<string | null>(null);
  const [targetId, setTargetId] = useState<string | null>(null);
  const queue = requests.filter((request) => request.status === "queued")
    .sort((left, right) => left.queuePosition - right.queuePosition);
  const active = boardColumn ? [] : requests.filter((request) => [
    "in_progress", "internal_review", "client_review", "revision_requested", "approved", "waiting_on_client", "on_hold",
  ].includes(request.status) && request.laneNumber !== null);
  const move = (request: Request, offset: number) => {
    const peers = queue.filter((item) => item.organizationId === request.organizationId);
    const index = peers.findIndex((item) => item.id === request.id) + offset;
    if (index >= 0 && index < peers.length) onReorder?.(request.id, index, request.organizationId);
  };
  return <div className="grid min-w-0 gap-2" aria-label={boardColumn ? "Queued requests" : "Request queue"}>
    {active.map((request) => (
      <button key={request.id} type="button" className="flex min-w-0 items-center justify-between gap-3 rounded-lg border bg-white px-3 py-2.5 text-left focus-visible:outline-ring" onClick={() => onOpen(request)}>
        <span className="min-w-0 break-words font-medium">{request.title}</span>
        <span className="status-chip shrink-0">{statusLabel(request.status)}</span>
      </button>
    ))}
    {queue.map((request) => {
      const peers = queue.filter((item) => item.organizationId === request.organizationId);
      const position = peers.indexOf(request);
      const canMove = Boolean(onReorder && peers.length > 1);
      return <div key={request.id} className={`flex min-w-0 items-center gap-2 rounded-lg border bg-white px-2 py-1 ${targetId === request.id ? "border-primary" : ""}`}
        onDragOver={(event) => {
          const source = queue.find((item) => item.id === dragId);
          if (source?.organizationId === request.organizationId && dragId !== request.id) {
            event.preventDefault();
            setTargetId(request.id);
          }
        }}
        onDrop={(event) => {
          event.preventDefault();
          const source = peers.find((item) => item.id === dragId);
          if (source && source.id !== request.id) onReorder?.(source.id, position, request.organizationId);
          setDragId(null);
          setTargetId(null);
        }}>
        {canMove && <span className="cursor-grab p-1 text-muted-foreground active:cursor-grabbing" draggable aria-hidden="true"
          onDragStart={(event) => { event.dataTransfer.setData("text/plain", request.id); event.dataTransfer.effectAllowed = "move"; setDragId(request.id); }}
          onDragEnd={() => { setDragId(null); setTargetId(null); }}><GripVertical size={15} /></span>}
        <button type="button" className="min-w-0 flex-1 py-2 text-left focus-visible:outline-ring" onClick={() => onOpen(request)}>
          <span className="block break-words text-sm font-medium">{request.title}</span>
          <small className="block text-muted-foreground">#{position + 1} · {request.projectName}</small>
        </button>
        {canMove && <div className="flex shrink-0 items-center">
          <Button size="icon-sm" variant="ghost" disabled={position === 0} onClick={() => move(request, -1)} aria-label={`Move ${request.title} up`}><ChevronUp /></Button>
          <Button size="icon-sm" variant="ghost" disabled={position === peers.length - 1} onClick={() => move(request, 1)} aria-label={`Move ${request.title} down`}><ChevronDown /></Button>
        </div>}
      </div>;
    })}
    {queue.length === 0 && <p className="board-empty">No requests waiting in the queue.</p>}
  </div>;
}
