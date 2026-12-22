import type { FormEvent } from "react";
import type { Actor, Approval, Brief, Comment, DetailData, Request, StoredFile } from "../app-types";
import { trackStudioEvent } from "../lib/analytics";
import { api, json, statusLabel } from "./app-utils";

export function requestPayload(form: FormData, submit: boolean) {
  const references = String(form.get("references") ?? "").trim();
  return {
    capacityPoolId: form.get("capacityPoolId") || undefined,
    projectId: form.get("projectId"),
    title: form.get("title"),
    summary: form.get("summary") || "",
    objective: form.get("objective") || "",
    serviceType: form.get("serviceType") || "",
    priority: form.get("priority") || "normal",
    desiredTiming: form.get("desiredTiming") || "",
    references: references ? [references] : [],
    submit,
  };
}

export async function readRequestDetail(
  request: Pick<Request, "organizationId" | "id">,
  signal?: AbortSignal,
): Promise<{ request: Request; data: DetailData }> {
  const path = `/api/orgs/${request.organizationId}/requests/${request.id}`;
  const [comments, briefs, approvals, files, events, current] = await Promise.all([
    api<{ comments: Comment[] }>(path + "/comments", { signal }),
    api<{ briefs: Brief[] }>(path + "/briefs", { signal }),
    api<{ approvals: Approval[]; reviewLinks: DetailData["reviewLinks"] }>(path + "/approvals", { signal }),
    api<{ files: StoredFile[] }>(path + "/files", { signal }),
    api<{ events: DetailData["events"] }>(path + "/events", { signal }),
    api<{ request: Request }>(path, { signal }),
  ]);
  return {
    request: current.request,
    data: {
      comments: comments.comments,
      briefs: briefs.briefs,
      approvals: approvals.approvals,
      reviewLinks: approvals.reviewLinks ?? [],
      files: files.files,
      events: events.events,
    },
  };
}


export function createRequestActions({
  selectedOrgId, actor, requests, withBusy, setToast, closeModal, refreshOrganization, refreshSession,
}: {
  selectedOrgId: string;
  actor: Actor | undefined;
  requests: Request[];
  withBusy: (action: () => Promise<void>, success?: string) => Promise<void>;
  setToast: (message: string) => void;
  closeModal: () => void;
  refreshOrganization: (organizationId?: string) => Promise<void>;
  refreshSession: (organizationId?: string) => Promise<void>;
}) {
  const createRequest = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selectedOrgId) return;
    const form = new FormData(event.currentTarget);
    const submitButton = (event.nativeEvent as SubmitEvent)
      .submitter as HTMLButtonElement | null;
    const shouldSubmit = submitButton?.value !== "false";
    await withBusy(async () => {
      await api(
        `/api/orgs/${selectedOrgId}/requests`,
        json("POST", requestPayload(form, shouldSubmit)),
      );
      if (shouldSubmit && actor) trackStudioEvent(actor.id, "client_request_submitted", { role: actor.globalRole, section: "requests" });
      closeModal();
      await refreshOrganization();
      await refreshSession();
    }, shouldSubmit ? "Request submitted" : "Draft saved");
  };

  const transitionRequest = async (
    request: Request,
    toStatus: string,
    reason = "",
  ) => {
    await withBusy(async () => {
      await api(
        `/api/orgs/${request.organizationId}/requests/${request.id}/transition`,
        json("POST", { toStatus, expectedVersion: request.version, reason }),
      );
      await refreshOrganization(request.organizationId);
      await refreshSession(request.organizationId);
      setToast(`Moved to ${statusLabel(toStatus).toLowerCase()}`);
      if (actor?.globalRole === "client" && ["approved", "revision_requested"].includes(toStatus)) {
        trackStudioEvent(actor.id, "client_review_decided", {
          role: "client",
          section: "requests",
          outcome: toStatus === "approved" ? "approved" : "changes_requested",
        });
      }
    });
  };

  const reorderQueuedRequest = async (
    requestId: string,
    targetIndex: number,
    organizationId: string,
  ) => {
    const queue = requests
      .filter(
        (request) =>
          request.organizationId === organizationId &&
          request.status === "queued",
      )
      .sort((left, right) => left.queuePosition - right.queuePosition);
    const currentIndex = queue.findIndex((request) => request.id === requestId);
    if (
      currentIndex < 0 ||
      targetIndex < 0 ||
      targetIndex >= queue.length ||
      currentIndex === targetIndex
    )
      return;
    const requestIds = queue.map((request) => request.id);
    const [moved] = requestIds.splice(currentIndex, 1);
    requestIds.splice(targetIndex, 0, moved!);
    await withBusy(async () => {
      await api(
        `/api/orgs/${organizationId}/requests/reorder`,
        json("POST", { requestIds }),
      );
      await refreshOrganization(organizationId);
    }, "Queue updated");
  };

  return { createRequest, transitionRequest, reorderQueuedRequest };
}
