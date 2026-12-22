import { useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { ArrowDownUp, ArrowRight, ArrowUpRight, Check, Paperclip, Send, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog as AccessibleDialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { PrivateFileUpload } from "./private-file-upload";
import { TaskSuggestions } from "./task-suggestions";
import { TaskComposer } from "./task-composer";
import { SlackLink } from "./studio-pages";
import { ApiError, api, json, humanError, CompactEmpty, PriorityPill, formatBytes, formatDate, initials, statusClass, statusLabel } from "./app-utils";
import type { Approval, DetailData, GlobalRole, Request } from "../app-types";

export function RequestDetail({
  request,
  data,
  role,
  saving,
  onClose,
  onRefresh,
  onAction,
  setToast,
  canSubmit,
  actionError,
  updateAvailable,
  onDraftChange,
  onLoadUpdate,
}: {
  canSubmit: boolean;
  actionError: string;
  updateAvailable: boolean;
  onDraftChange: (dirty: boolean) => void;
  onLoadUpdate: () => void;
  request: Request;
  data: DetailData;
  role: GlobalRole;
  saving: boolean;
  onClose: () => void;
  onRefresh: () => Promise<void>;
  onAction: (action: () => Promise<void>, success?: string) => void;
  setToast: (message: string) => void;
}) {
  const [comment, setComment] = useState("");
  const [revisionNote, setRevisionNote] = useState("");
  const [loomUrl, setLoomUrl] = useState("");
  const [revisionInstructions, setRevisionInstructions] = useState<string | null>(null);
  const [taskDraft, setTaskDraft] = useState(false);
  const [suggestionDraft, setSuggestionDraft] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);
  const detailFocus = useRef<HTMLElement | null>(null);
  const requestClose = () => {
    if (saving || confirmClose) return;
    if (!hasDraft) {
      onClose();
      return;
    }
    detailFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setConfirmClose(true);
  };
  const commentVisibility = "internal";
  const [briefText, setBriefText] = useState("");
  const clientRole = role === "client";
  const canManageFiles =
    role === "pm" || role === "admin" || role === "super_admin";
  const canUploadFiles = clientRole
    ? canSubmit
    : ["pm", "specialist", "admin", "super_admin"].includes(role);
  const pendingApproval = data.approvals.find(
    (approval) => approval.state === "pending" && approval.submitted_version === request.version,
  );
  const deliverableRevision = request.status === "revision_requested" && data.approvals.some(
    (item) => item.approval_kind === "deliverable" && item.state === "revision_requested" &&
      item.submitted_version === request.version - 1,
  );
  const showBrief = request.status === "pm_review" || (request.status === "revision_requested" && !deliverableRevision);
  const showRevisionInstructions = role === "pm" && (request.status === "internal_review" || deliverableRevision);
  const showTaskForms = ["in_progress", "internal_review", "queued"].includes(request.status);
  const suggestedInstructions = deliverableRevision
    ? data.approvals.find((item) => item.approval_kind === "deliverable" && item.state === "revision_requested" && item.submitted_version === request.version - 1)?.decision_note ?? ""
    : "";
  const hasDraft = Boolean(comment || (pendingApproval && (revisionNote || loomUrl)) || (showBrief && briefText) ||
    (showRevisionInstructions && revisionInstructions !== null && revisionInstructions !== suggestedInstructions) ||
    (showTaskForms && (taskDraft || suggestionDraft)));
  useLayoutEffect(() => { onDraftChange(hasDraft); }, [hasDraft, onDraftChange]);
  const canWrite = true;
  const postComment = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!comment.trim()) return;
    const visibility = clientRole
      ? "client"
      : role === "specialist"
        ? "internal"
        : commentVisibility;
    onAction(
      async () => {
        await api(
          `/api/orgs/${request.organizationId}/requests/${request.id}/comments`,
          json("POST", { body: comment, visibility }),
        );
        setComment("");
        await onRefresh();
      },
      visibility === "internal" ? "Internal note added" : "Comment added",
    );
  };
  const submitBrief = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    onAction(async () => {
      await api(
        `/api/orgs/${request.organizationId}/requests/${request.id}/briefs`,
        json("POST", { content: briefText }),
      );
      setBriefText("");
      await onRefresh();
    }, "Brief sent for client approval");
  };
  const decision = (
    approval: Approval,
    value: "approved" | "revision_requested",
  ) =>
    onAction(
      async () => {
        await api(
          `/api/orgs/${request.organizationId}/requests/${request.id}/approvals/${approval.id}/decision`,
          json("POST", {
            decision: value,
            note: revisionNote.trim() || undefined,
            loomUrl: pendingApproval?.approval_kind === "deliverable" ? loomUrl.trim() || undefined : undefined,
            expectedRequestVersion: approval.version,
          }),
        );
        setRevisionNote("");
        setLoomUrl("");
        await onRefresh();
        setToast(value === "approved" ? "Approved" : "Revision requested");
      },
      value === "approved" ? "Approved" : "Revision requested",
    );
  const taskUpdate = (path: string, payload: unknown, success: string, afterSave?: () => void) =>
    onAction(async () => {
      await api(path, json("POST", payload));
      afterSave?.();
      await onRefresh();
    }, success);
  const download = (fileId: string, name: string) =>
    void onAction(async () => {
      const response = await fetch(
        `/api/orgs/${request.organizationId}/files/${fileId}/download`,
        { credentials: "same-origin" },
      );
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as {
          error?: string;
        };
        throw new ApiError(response.status, body.error ?? "download_failed");
      }
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = name;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    }, "Download started");
  const uploadRequestFile = async (file: File) => {
    const form = new FormData();
    form.set("file", file);
    await api("/api/orgs/" + request.organizationId + "/requests/" + request.id + "/files", {
      method: "POST",
      body: form,
    });
    await onRefresh();
  };
  return (
    <AccessibleDialog
      open
      onOpenChange={(open) => {
        if (!open) requestClose();
      }}
    >
      <DialogContent
        className="request-detail-panel"
        showCloseButton={false}
        aria-labelledby="request-detail-title"
        onCloseAutoFocus={onClose}
      >
        <header className="detail-header">
          <div>
            <span className="eyebrow">
              {request.projectName} · {request.serviceType || "REQUEST"}
            </span>
            <DialogTitle id="request-detail-title">{request.title}</DialogTitle>
          </div>
          <button
            className="icon-button"
            onClick={requestClose}
            disabled={saving || confirmClose}
            aria-label="Close request details"
          >
            <X size={18} />
          </button>
        </header>
        {confirmClose && (
          <div className="detail-scroll form-grid">
            <h3>Discard your changes?</h3>
            <p>Closing this request will discard your unsent draft.</p>
            <div className="form-action-row">
              <Button autoFocus onClick={() => {
                setConfirmClose(false);
                requestAnimationFrame(() => detailFocus.current?.focus());
              }}>Keep editing</Button>
              <Button variant="outline" onClick={onClose}>Discard draft and close</Button>
            </div>
          </div>
        )}
        <div className="detail-scroll" hidden={confirmClose} style={confirmClose ? { display: "none" } : undefined}>
          {updateAvailable && (
            <div className="notice-banner" role="status">
              <p>This request changed while you were editing. Keep your draft or discard it to review the update.</p>
              <Button variant="outline" disabled={saving} onClick={onLoadUpdate}>Discard draft and load update</Button>
            </div>
          )}
          {actionError && (
            <div className="form-error" role="alert">
              {humanError(actionError)}
            </div>
          )}
          <div className="detail-meta-row">
            <Badge className={statusClass(request.status)}>
              {statusLabel(request.status)}
            </Badge>
            <PriorityPill priority={request.priority} />
            {request.laneNumber && (
              <span className="lane-label">Lane {request.laneNumber}</span>
            )}
            <span className="muted-label">
              Updated {formatDate(request.updatedAt)}
            </span>
          </div>
          {clientRole && (
            <section className="detail-section" aria-label="Next step">
              <h3>Who acts next</h3>
              <p>{request.nextAction.owner === "client" ? "Your team" : request.nextAction.owner === "studio" ? "Studio team" : "Complete"} · {request.nextAction.label}</p>
              {request.nextAction.owner === "client" && request.nextAction.kind && !request.nextAction.canAct && <p>Contact your project manager if you need access to take this step.</p>}
            </section>
          )}
          {request.summary && (
            <p className="detail-summary">{request.summary}</p>
          )}
          {request.objective && (
            <div className="detail-section">
              <span className="eyebrow">OBJECTIVE</span>
              <p>{request.objective}</p>
            </div>
          )}
          {request.references.length > 0 && (
            <div className="detail-section">
              <span className="eyebrow">REFERENCE LINKS</span>
              {request.references.map((url) => (
                <a key={url} href={url} target="_blank" rel="noreferrer">
                  {url}
                  <ArrowUpRight size={13} />
                </a>
              ))}
            </div>
          )}
          {request.targetAt && (
            <p className="studio-notice">
              Target: {request.targetAt} · Business-day estimate
              {request.clockPausedAt
                ? " · Clock paused while waiting for client"
                : ""}
            </p>
          )}
          {clientRole && request.nextAction.canAct && ["submit_request", "provide_information"].includes(request.nextAction.kind ?? "") && (
            <section className="detail-section client-resubmit">
              <span className="eyebrow">{request.status === "draft" ? "SAVED DRAFT" : "MORE INFORMATION NEEDED"}</span>
              <p>{request.status === "draft" ? "Your saved request is not in the PM review queue yet." : "Share the requested details with your project manager in Slack, then send the request back for review."}</p>
              <Button size="sm" disabled={saving} onClick={() => taskUpdate(
                `/api/orgs/${request.organizationId}/requests/${request.id}/transition`,
                { toStatus: "submitted", expectedVersion: request.version },
                request.status === "draft" ? "Draft submitted to your PM" : "Updated request sent to your PM",
              )}>
                {request.status === "draft" ? "Submit saved request" : "Send updated request"}
              </Button>
            </section>
          )}
          {data.approvals.filter((a) => a.approval_kind === "deliverable" || a.decision_note).map((approval) => (
            <section className="detail-section" key={approval.id}>
              <h3>{approval.approval_kind === "deliverable" ? "Design review" : "Brief feedback"} · {approval.state === "pending" && approval.submitted_version !== request.version ? "superseded" : approval.state.replaceAll("_", " ")}</h3>
              {!!approval.deliverables?.length && <ul>{approval.deliverables.map((item, i) => (
                <li key={i}><a href={item.url} target="_blank" rel="noreferrer">Open Figma deliverable {i + 1}</a></li>
              ))}</ul>}
              {approval.decision_note && <p>{approval.decision_note}</p>}
              {approval.feedback_loom_url && <a href={approval.feedback_loom_url} target="_blank" rel="noreferrer">Watch client feedback on Loom</a>}
            </section>
          ))}
          {pendingApproval && (
            <div
              className={`approval-card ${pendingApproval.approval_kind === "first_brief" ? "approval-brief" : "approval-deliverable"}`}
            >
              <div>
                <span className="eyebrow">
                  {pendingApproval.approval_kind === "first_brief"
                    ? "FIRST BRIEF"
                    : "DELIVERABLE REVIEW"}
                </span>
                <strong>
                  {pendingApproval.approval_kind === "first_brief"
                    ? "Does this brief feel right?"
                    : "Review the finished work."}
                </strong>
                <p>
                  {pendingApproval.approval_kind === "first_brief"
                    ? "A quick approval gives your PM a clear direction to start."
                    : "Approve this review or request changes with written feedback, a Loom recording, or both."}
                </p>
                <p>After you submit, your decision and feedback stay in request history and cannot be edited or deleted. Check your note and Loom link before sending.</p>
              </div>
              {clientRole && request.nextAction.canAct && ["review_brief", "review_deliverable"].includes(request.nextAction.kind ?? "") && (
                <>
                <label className="form-field">Written feedback
                  <Textarea value={revisionNote} maxLength={1000} onChange={(event) => setRevisionNote(event.target.value)}
                    placeholder="Add feedback or describe what should change." />
                </label>
                {pendingApproval.approval_kind === "deliverable" && <label className="form-field">Loom recording link (optional)
                  <Input type="url" value={loomUrl} maxLength={2048} placeholder="https://www.loom.com/share/…"
                    onChange={(event) => setLoomUrl(event.target.value)} />
                  <small>Record your Figma walkthrough in Loom, then paste the share link. Give the studio access to view it.</small>
                </label>}
                <div className="approval-actions">
                  {request.nextAction.allowedDecisions.includes("approved") && <Button
                    onClick={() => decision(pendingApproval, "approved")}
                    disabled={saving}
                  >
                    <Check size={14} /> Approve
                  </Button>}
                  {request.nextAction.allowedDecisions.includes("revision_requested") && <Button
                    variant="outline"
                    onClick={() =>
                      decision(pendingApproval, "revision_requested")
                    }
                    disabled={saving || (!revisionNote.trim() && !(pendingApproval.approval_kind === "deliverable" && loomUrl.trim()))}
                  >
                    Request a revision
                  </Button>}
                </div>
                </>
              )}
            </div>
          )}
          {data.briefs.length > 0 && (
            <div className="detail-section">
              <div className="detail-section-heading">
                <div>
                  <span className="eyebrow">BRIEF HISTORY</span>
                  <h3>Shared direction</h3>
                </div>
              </div>
              {data.briefs.map((brief) => (
                <div className="brief-card" key={brief.id}>
                  <div className="brief-top">
                    <strong>
                      Version {brief.version_number}
                      {brief.is_first_brief ? " · First brief" : ""}
                    </strong>
                    <Badge
                      variant="outline"
                      className={
                        brief.approval_state === "approved"
                          ? "badge-ready"
                          : "badge-muted"
                      }
                    >
                      {brief.approval_state ?? "Shared"}
                    </Badge>
                  </div>
                  <p>{brief.content}</p>
                  <small>{brief.created_by_name}</small>
                </div>
              ))}
            </div>
          )}
          {role === "pm" ? (
            <div className="detail-section">
              <span className="eyebrow">PM ACTIONS</span>
              <div className="pm-detail-actions">
                {["draft", "submitted"].includes(request.status) && (
                  <Button
                    size="sm"
                    onClick={() =>
                      taskUpdate(
                        `/api/orgs/${request.organizationId}/requests/${request.id}/transition`,
                        {
                          toStatus: "pm_review",
                          expectedVersion: request.version,
                        },
                        "Request moved into PM review",
                      )
                    }
                  >
                    Start PM review
                  </Button>
                )}
                {showBrief && (
                  <form className="brief-compose" onSubmit={submitBrief}>
                    <label htmlFor="brief-content">Prepare the brief</label>
                    <Textarea
                      id="brief-content"
                      value={briefText}
                      onChange={(event) => setBriefText(event.target.value)}
                      required
                      minLength={20}
                      maxLength={30000}
                      placeholder="Capture the goal, audience, deliverables, references and open questions."
                    />
                    <Button
                      size="sm"
                      type="submit"
                      disabled={saving || briefText.trim().length < 20}
                    >
                      Send for approval <ArrowRight size={14} />
                    </Button>
                  </form>
                )}
                {request.status === "brief_ready" &&
                  data.approvals.some(
                    (approval) =>
                      approval.approval_kind === "first_brief" &&
                      approval.state === "approved" &&
                      approval.submitted_version === request.version,
                  ) && (
                    <Button
                      size="sm"
                      onClick={() =>
                        taskUpdate(
                          `/api/orgs/${request.organizationId}/requests/${request.id}/transition`,
                          {
                            toStatus: "queued",
                            expectedVersion: request.version,
                          },
                          "Request added to the queue",
                        )
                      }
                    >
                      Add to queue
                    </Button>
                  )}
                {request.status === "queued" && (
                  <Button
                    size="sm"
                    onClick={() =>
                      onAction(async () => {
                        await api(
                          `/api/orgs/${request.organizationId}/requests/${request.id}/allocate`,
                          json("POST", { expectedVersion: request.version }),
                        );
                        await onRefresh();
                      }, "Lane allocated")
                    }
                  >
                    Start in an active lane
                  </Button>
                )}
                {data.reviewLinks.map((link, index) => (
                  <a key={index} href={link.url} target="_blank" rel="noreferrer">{link.title} <ArrowUpRight size={14} /></a>
                ))}
                {request.status === "internal_review" && (
                  <Button
                    size="sm"
                    onClick={() =>
                      taskUpdate(
                        `/api/orgs/${request.organizationId}/requests/${request.id}/submit-deliverable`,
                        { links: data.reviewLinks.map((item) => item.url), expectedVersion: request.version },
                        "Deliverable submitted for client review",
                      )
                    }
                    disabled={saving}
                  >
                    Share with client
                  </Button>
                )}
                {showRevisionInstructions && (
                  <form className="brief-compose" onSubmit={(event) => {
                    event.preventDefault();
                    void taskUpdate(
                      `/api/orgs/${request.organizationId}/requests/${request.id}/transition`,
                      { toStatus: "in_progress", expectedVersion: request.version, reason: (revisionInstructions ?? suggestedInstructions).trim() },
                      "Returned to production for changes",
                      () => setRevisionInstructions(null),
                    );
                  }}>
                    <label className="form-field">Revision instructions
                      <Textarea name="reason" required maxLength={1000}
                        value={revisionInstructions ?? suggestedInstructions}
                        onChange={(event) => setRevisionInstructions(event.target.value)} />
                    </label>
                    <Button type="submit" size="sm" variant="outline" disabled={saving}>Return to production</Button>
                  </form>
                )}
                {request.status === "approved" && role === "pm" && (
                  <Button size="sm" disabled={saving} onClick={() => taskUpdate(
                    `/api/orgs/${request.organizationId}/requests/${request.id}/transition`,
                    { toStatus: "delivered", expectedVersion: request.version },
                    "Request delivered and lane released",
                  )}>Mark delivered</Button>
                )}
                {showTaskForms && (
                  <>
                    <TaskComposer
                      request={request}
                      onDraftChange={setTaskDraft}
                      onCreated={onRefresh}
                      onAction={onAction}
                    />
                    <TaskSuggestions
                      org={request.organizationId}
                      requestId={request.id}
                      service={request.serviceType}
                      onDraftChange={setSuggestionDraft}
                      onCreated={onRefresh}
                    />
                  </>
                )}
              </div>
            </div>
          ) : null}
          <div className="detail-section">
            <div className="detail-section-heading">
              <div>
                <span className="eyebrow">FILES</span>
                <h3>Shared files</h3>
              </div>
              <span className="muted-label">{data.files.length} items</span>
            </div>
            {canUploadFiles && <PrivateFileUpload onUpload={uploadRequestFile} />}
            {data.files.length ? (
              <div className="file-list">
                {data.files.map((file) => (
                  <div className="file-row" key={file.id}>
                    <span className="file-icon">
                      <Paperclip size={15} />
                    </span>
                    <span className="file-copy">
                      <strong>{file.original_name}</strong>
                      <small>
                        {formatBytes(file.byte_size)} ·{" "}
                        File type and size checked
                      </small>
                    </span>
                    {canManageFiles && file.scan_state === "clean" && (
                      <button
                        className="text-button"
                        onClick={() =>
                          void onAction(
                            async () => {
                              await api(
                                `/api/orgs/${request.organizationId}/files/${file.id}/visibility`,
                                json("PATCH", {
                                  clientVisible: file.client_visible !== 1,
                                }),
                              );
                              await onRefresh();
                            },
                            file.client_visible
                              ? "File hidden from client"
                              : "File shared with client",
                          )
                        }
                      >
                        {file.client_visible ? "Hide from client" : "Share"}
                      </button>
                    )}
                    {file.scan_state === "clean" && (
                      <button
                        className="icon-button"
                        onClick={() => download(file.id, file.original_name)}
                        aria-label={`Download ${file.original_name}`}
                      >
                        <ArrowDownUp size={15} />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <CompactEmpty
                title="No shared files yet"
                copy="Figma deliverables appear in the review above."
              />
            )}
          </div>
          <div className="detail-section">
            <div className="detail-section-heading">
              <div>
                <h3>Work notes & history</h3>
                <SlackLink org={request.organizationId} />
              </div>
            </div>
            <div className="comment-list">
              {data.comments.map((item) => (
                <div className="comment-row" key={item.id}>
                  <span className="avatar mini-avatar">
                    {initials(item.author_name)}
                  </span>
                  <div>
                    <div className="comment-meta">
                      <strong>{item.author_name}</strong>
                      <small>{formatDate(item.created_at)}</small>
                      {item.visibility === "internal" && (
                        <Badge variant="outline">Internal</Badge>
                      )}
                    </div>
                    <p>{item.body}</p>
                  </div>
                </div>
              ))}
              {data.comments.length === 0 && (
                <CompactEmpty
                  title="No recorded notes"
                  copy="Use Slack for conversation. Approval decisions remain with the request."
                />
              )}
            </div>
            {canWrite && !clientRole && (
              <form className="comment-compose" onSubmit={postComment}>
                {role === "specialist" && (
                  <span className="internal-note-label">Internal note</span>
                )}
                <Textarea
                  value={comment}
                  onChange={(event) => setComment(event.target.value)}
                  placeholder={
                    role === "specialist"
                      ? "Write an internal note for your team…"
                      : "Write a comment…"
                  }
                  aria-label="Write a comment"
                  maxLength={10000}
                />
                <Button
                  type="submit"
                  size="sm"
                  disabled={saving || !comment.trim()}
                  aria-label="Send comment"
                >
                  <Send size={14} /> Send
                </Button>
              </form>
            )}
          </div>
          <div className="detail-section timeline-section">
            <span className="eyebrow">RECENT HISTORY</span>
            {data.events.slice(0, 6).map((event, index) => (
              <div
                className="timeline-row"
                key={`${event.created_at}-${index}`}
              >
                <span className="timeline-dot" />
                <div>
                  <strong>
                    {event.to_status
                      ? `${statusLabel(event.from_status ?? "draft")} → ${statusLabel(event.to_status)}`
                      : event.event_type.replaceAll("_", " ")}
                  </strong>
                  <small>
                    {event.reason || "Work updated"} ·{" "}
                    {formatDate(event.created_at)}
                  </small>
                </div>
              </div>
            ))}
          </div>
        </div>
        {!confirmClose && <footer className="detail-footer">
          <span>Visible to the people who can access this organization.</span>
          <button className="quiet-link" onClick={requestClose} disabled={saving}>
            Close details <Check size={14} />
          </button>
        </footer>}
      </DialogContent>
    </AccessibleDialog>
  );
}

