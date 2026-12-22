export type GlobalRole = "client" | "pm" | "specialist" | "admin" | "super_admin";
export type Actor = {
  avatarUrl?: string | null;
  jobTitle?: string;
  id: string;
  email: string;
  displayName: string;
  globalRole: GlobalRole;
  mustChangePassword: boolean;
};
export type Organization = {
  id: string;
  name: string;
  status: string;
  industry?: string | null;
  website_url?: string | null;
  primary_pm?: string | null;
  primary_pm_email?: string | null;
  primary_pm_user_id?: string | null;
  plan_id?: string | null;
  plan_name?: string | null;
  included_lanes?: number | null;
  extra_lanes?: number | null;
  billing_period?: "monthly" | "annual" | null;
  subscription_state?: string | null;
  active_lanes?: number | null;
  queued_requests?: number | null;
  needs_review?: number | null;
  onboarding_status?: string | null;
  client_role?: string;
  can_submit?: number;
  can_approve?: number;
  can_manage_members?: number;
  can_manage_billing?: number;
  awaiting_review?: number;
  waiting_on_client?: number;
  active_work?: number;
  onboarding_review?: number;
};
export type Session = {
  authenticated: boolean;
  actor?: Actor;
  organizations?: Organization[];
};
export type Dashboard = Record<string, unknown> & {
  role?: string;
  organizations?: Organization[];
  tasks?: Task[];
  requestStatuses?: { status: string; count: number }[];
  integrations?: Integration[];
  onboarding?: { status: string; count: number }[];
};
export type Project = {
  id: string;
  name: string;
  summary: string;
  state: string;
  request_count?: number;
};
export type Request = {
  id: string;
  organizationId: string;
  projectId: string;
  projectName: string;
  title: string;
  summary: string;
  objective: string;
  serviceType: string | null;
  status: string;
  version: number;
  priority: string;
  targetAt?: string | null;
  clockPausedAt?: string | null;
  desiredTiming: string | null;
  references: string[];
  queuePosition: number;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
  laneNumber: number | null;
  activeTaskCount: number;
  nextAction: {
    owner: "client" | "studio" | "complete";
    label: string;
    kind: string | null;
    canAct: boolean;
    allowedDecisions: string[];
  };
};
export type Task = {
  version?: number;
  id: string;
  organization_id: string;
  organization_name: string;
  request_id: string;
  request_title: string;
  request_summary: string;
  objective: string;
  approved_brief: string | null;
  latest_feedback: string | null;
  title: string;
  internal_scope: string;
  status: string;
  block_reason?: string | null;
};
export type Comment = {
  id: string;
  body: string;
  visibility: "client" | "internal";
  author_name: string;
  created_at: string;
};
export type Brief = {
  id: string;
  version_number: number;
  content: string;
  is_first_brief: number;
  approval_id: string | null;
  approval_state: string | null;
  decision_note: string | null;
  created_by_name: string;
};
export type Approval = {
  id: string;
  approval_kind: "first_brief" | "deliverable" | "other";
  state: string;
  decision_note: string | null;
  submitted_version: number;
  deliverables?: { kind: "link"; url: string }[];
  feedback_loom_url?: string | null;
  status: string;
  version: number;
};
export type StoredFile = {
  id: string;
  original_name: string;
  media_type: string;
  byte_size: number;
  scan_state: string;
  malware_scan_skipped: number;
  client_visible: number;
  uploader_name: string;
  created_at: string;
};
export type Integration = {
  provider_key: string;
  configured: number;
  status: string;
  status_detail: string | null;
};
export type OnboardingFile = {
  id: string;
  original_name: string;
  media_type: string;
  byte_size: number;
  scan_state: string;
  malware_scan_skipped: number;
  created_at: string;
  uploader_name: string;
};
export type Onboarding = {
  id: string;
  status: string;
  answers: Record<string, unknown>;
  checklist: Record<string, boolean>;
  reviewedBy: string | null;
  files: OnboardingFile[];
};
export type StaffMember = {
  id: string;
  email: string;
  display_name: string;
  global_role: string;
  disabled_at: string | null;
};
export type PasswordResetTarget = Pick<StaffMember, "id" | "email" | "display_name">;
export type TeamMember = {
  id: string;
  email: string;
  display_name: string;
  client_role: "owner" | "member";
  can_submit: number;
  can_approve: number;
  can_manage_members: number;
  joined_at: string;
};
export type DetailData = {
  comments: Comment[];
  briefs: Brief[];
  approvals: Approval[];
  reviewLinks: { title: string; url: string }[];
  files: StoredFile[];
  events: {
    event_type: string;
    from_status: string | null;
    to_status: string | null;
    reason: string | null;
    created_at: string;
  }[];
};
export type ModalState = {
  kind?: "onboarding-review";
  title: string;
  description?: string;
  content: React.ReactNode;
  onClose?: () => void;
} | null;

