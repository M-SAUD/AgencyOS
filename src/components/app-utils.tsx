import { ArrowUpRight, Sparkles } from "lucide-react";
import { Card } from "@/components/ui/card";
import type { GlobalRole } from "../app-types";

export class ApiError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(path, { credentials: "same-origin", ...init });
  const body = (await response.json().catch(() => ({}))) as Record<
    string,
    unknown
  >;
  if (!response.ok)
    throw new ApiError(
      response.status,
      typeof body.error === "string"
        ? body.error
        : `request_failed_${response.status}`,
    );
  return body as T;
}

export function json(method: string, data?: unknown): RequestInit {
  return {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data ?? {}),
  };
}

export function PageHeading({
  title,
  copy,
  action,
}: {
  title: string;
  copy: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="page-heading">
      <div>
        <h1>{title}</h1>
        {copy && <p>{copy}</p>}
      </div>
      {action && <div className="page-heading-action">{action}</div>}
    </div>
  );
}
export function StatCard({
  label,
  value,
  caption,
  icon,
  tone,
  onClick,
}: {
  label: string;
  value: string | number;
  caption: string;
  icon: React.ReactNode;
  tone: string;
  onClick?: () => void;
}) {
  const inner = (
    <>
      <span className={`stat-icon ${tone}`}>{icon}</span>
      <span className="stat-copy">
        <small>{label}</small>
        <strong>{value}</strong>
        <span>{caption}</span>
      </span>
      {onClick && <ArrowUpRight className="stat-arrow" size={16} />}
    </>
  );
  return onClick ? (
    <button className="stat-card stat-card-clickable" onClick={onClick}>
      {inner}
    </button>
  ) : (
    <div className="stat-card">{inner}</div>
  );
}
export function CompactEmpty({ title, copy }: { title: string; copy: string }) {
  return (
    <div className="compact-empty">
      <span className="empty-spark">
        <Sparkles size={15} />
      </span>
      <strong>{title}</strong>
      {copy && <p>{copy}</p>}
    </div>
  );
}
export function EmptyState({
  title,
  copy,
  action,
}: {
  title: string;
  copy: string;
  action?: React.ReactNode;
}) {
  return (
    <Card className="empty-state surface-card">
      <span className="empty-state-icon">
        <Sparkles size={21} />
      </span>
      <h2>{title}</h2>
      <p>{copy}</p>
      {action}
    </Card>
  );
}
export function PriorityPill({ priority }: { priority: string }) {
  return (
    <span className={`priority-pill priority-${priority}`}>
      <i />
      {capitalize(priority)}
    </span>
  );
}

export function initials(value: string) {
  return (
    value
      .split(/[\s@._-]+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase())
      .join("") || "Z"
  );
}
export function roleLabel(role: GlobalRole) {
  return {
    client: "Client workspace",
    pm: "Project manager",
    specialist: "Creative specialist",
    admin: "Studio admin",
    super_admin: "Super admin",
  }[role];
}
export function statusLabel(status: string | null) {
  if (!status) return "Draft";
  return status
    .replaceAll("_", " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}
export function statusClass(status: string) {
  if (["approved", "delivered", "done", "complete", "clean"].includes(status))
    return "badge-ready";
  if (
    [
      "client_review",
      "brief_ready",
      "revision_requested",
      "blocked",
      "paused",
    ].includes(status)
  )
    return "badge-warm";
  if (["in_progress", "internal_review"].includes(status))
    return "badge-active";
  if (["queued", "submitted", "pm_review"].includes(status))
    return "badge-violet";
  if (["cancelled", "failed", "infected"].includes(status))
    return "badge-muted";
  return "badge-neutral";
}
export function formatDate(date: string) {
  const parsed = new Date(date);
  return Number.isNaN(parsed.valueOf())
    ? "Recently"
    : new Intl.DateTimeFormat("en", { month: "short", day: "numeric" }).format(
        parsed,
      );
}
export function formatBytes(bytes: number) {
  return bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
export function timeOfDay() {
  const hour = new Date().getHours();
  return hour < 12 ? "MORNING" : hour < 17 ? "AFTERNOON" : "EVENING";
}
export function capitalize(value: string) {
  return value ? value[0]!.toUpperCase() + value.slice(1) : value;
}
export function errorMessage(cause: unknown) {
  return cause instanceof ApiError
    ? cause.code
    : cause instanceof Error
      ? cause.message
      : "unexpected_error";
}
export function humanError(code: string) {
  return (
    (
      {
        unexpected_error: "Couldn’t save that change. Check your connection and try again.",
        internal_server_error: "Couldn’t save that change. Try again shortly.",
        unauthorized: "Your session has ended. Please sign in again.",
        forbidden: "You do not have access to this action.",
        organization_paused:
          "This plan is paused. Existing work can continue, but new work and lane starts are blocked.",
        onboarding_incomplete:
          "Finish onboarding with your project manager before submitting new work.",
        approval_required_for_transition:
          "The client must approve the current brief before this request can enter the queue.",
        no_lane_available:
          "All active lanes are in use. This request will remain in the queue.",
        confirm_reviewed_figma_links: "Review the Figma links before sharing this delivery.",
        agreement_services_unconfigured: "No services are configured for this agreement. Ask a studio admin to update its service scope.",
        delivery_links_or_tasks_changed: "The links or tasks changed. Reopen the request and review the latest delivery.",
        delivery_requires_completed_tasks: "Mark the internal tasks done before delivering this request.",
        delivery_requires_client_approval: "Get client approval on the latest delivery before closing the request.",
        request_access_changed: "Access to this request changed. Select a workspace you can access.",
        revision_reason_required: "Add feedback before requesting a revision.",
        transition_not_configured:
          "This status change has not been configured for this organization.",
        approval_version_stale:
          "This approval belongs to an older version. Refresh and review the latest work.",
        request_changed_or_stale:
          "This request changed while you were viewing it. Refresh and try again.",
        upload_storage_unavailable:
          "The file store could not accept the upload. Try again in a moment.",
        file_uploads_disabled:
          "File uploads are temporarily disabled by the studio administrator.",
        file_count_limit_reached:
          "This request or onboarding record has reached its file limit.",
        file_type_not_allowed: "That file type is not supported.",
        file_extension_not_allowed: "The file name extension does not match a supported file type.",
        file_signature_mismatch:
          "The file contents don’t match the selected file type.",
        file_not_clean: "This file is not available yet.",
        onboarding_checklist_incomplete:
          "Your project manager needs to finish every checklist item first.",
        current_password_invalid: "The current password did not match.",
        invalid_credentials: "The email or password is not correct.",
        mfa_required: "Enter a code from your authenticator or a one-time recovery code.",
        invalid_mfa_code: "Use a fresh authenticator code or an unused recovery code.",
        mfa_rate_limited: "Too many code attempts. Try again in 15 minutes.",
        sign_in_state_changed: "Your sign-in settings changed. Sign in again.",
        turnstile_rejected: "Complete the security check and try again.",
        turnstile_unavailable: "Sign-in protection is temporarily unavailable. Try again shortly.",
      } as Record<string, string>
    )[code] ?? code.replaceAll("_", " ")
  );
}

