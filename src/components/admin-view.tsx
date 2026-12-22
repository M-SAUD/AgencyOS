import { useState, useEffect } from "react";
import { ArrowRight, BriefcaseBusiness, Check, ChevronRight, Clock3, Layers3, Plus, ShieldCheck } from "lucide-react";
import type { Organization, Dashboard, Integration } from "../app-types";
import { api, PageHeading, StatCard, CompactEmpty, initials, statusLabel, formatDate, capitalize } from "./app-utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Link } from "react-router-dom";
import { ClientChecklistSettings } from "./client-checklist-settings";
import { ClientLogoSettings } from "./client-logo-settings";
import { FormField } from "./app-shared";

export function AdminView({
  scope,
  dashboard,
  organizations,
  organization,
  integrations,
  onCreate,
  onSelect,
  onUpdateEntitlement,
  onChangeStatus,
  onAssignPrimaryPm,
  onAssignBackupPm,
  onEndBackupPm,
}: {
  scope: "studio" | "directory" | "client";
  dashboard: Dashboard | null;
  organizations: Organization[];
  organization: Organization | null;
  integrations: Integration[];
  onCreate: () => void;
  onSelect: (id: string) => void;
  onUpdateEntitlement: (organizationId: string, payload: unknown) => void;
  onChangeStatus: (organizationId: string, payload: unknown) => void;
  onAssignPrimaryPm: (
    organizationId: string,
    payload: Record<string, unknown>,
  ) => void;
  onAssignBackupPm: (
    organizationId: string,
    payload: Record<string, unknown>,
  ) => void;
  onEndBackupPm: (
    organizationId: string,
    payload: Record<string, unknown>,
  ) => void;
}) {
  const counts = dashboard?.organizations as
    | { total?: number; active?: number; onboarding?: number; paused?: number }
    | undefined;
  const [pmUsers, setPmUsers] = useState<
    { id: string; display_name: string; disabled_at: string | null }[]
  >([]);
  const [history, setHistory] = useState<{
    planChanges: {
      id: string;
      old_plan_name: string | null;
      new_plan_name: string | null;
      old_extra_lanes: number;
      new_extra_lanes: number;
      billing_period: string | null;
      effective_at: string;
      reason: string;
      payment_note: string | null;
      recorded_by_name: string;
    }[];
    pmAssignments: {
      id: string;
      assignment_role: string;
      pm_user_id: string;
      pm_name: string;
      reason: string;
      assigned_at: string;
      ends_at: string | null;
    }[];
    auditEvents: {
      action: string;
      reason: string | null;
      created_at: string;
      actor_name: string | null;
    }[];
  } | null>(null);
  const currentBackup = history?.pmAssignments.find(
    (item) => item.assignment_role === "backup" && !item.ends_at,
  );
  useEffect(() => {
    void api<{
      users: { id: string; display_name: string; disabled_at: string | null }[];
    }>("/api/admin/users?role=pm")
      .then((result) =>
        setPmUsers(result.users.filter((user) => !user.disabled_at)),
      )
      .catch(() => setPmUsers([]));
  }, []);
  useEffect(() => {
    if (!organization) {
      setHistory(null);
      return;
    }
    setHistory(null);
    void api<typeof history>(`/api/admin/orgs/${organization.id}/history`)
      .then((result) => setHistory(result))
      .catch(() => setHistory(null));
  }, [organization?.id]);

  return (
    <>
      <PageHeading

        title={scope === "client" ? organization?.name ?? "Client overview" : scope === "directory" ? "Clients" : "Studio overview"}
        copy={scope === "client" ? "Manage billing, workspace access and PM assignments." : scope === "directory" ? "Find and manage client workspaces." : "Monitor client accounts, capacity and request activity."}
        action={scope !== "client" && (
          <Button onClick={onCreate}>
            <Plus size={16} /> Add a client
          </Button>
        )}
      />
      {scope === "studio" && <div className="stat-grid">
        <StatCard
          label="Client organizations"
          value={counts?.total ?? organizations.length}
          caption="Retained studio relationships"
          icon={<BriefcaseBusiness size={18} />}
          tone="violet"
        />
        <StatCard
          label="Active"
          value={counts?.active ?? 0}
          caption="Available in the studio"
          icon={<Check size={18} />}
          tone="mint"
        />
        <StatCard
          label="Onboarding"
          value={counts?.onboarding ?? 0}
          caption="Waiting for setup to finish"
          icon={<Clock3 size={18} />}
          tone="peach"
        />
        <StatCard
          label="Paused plans"
          value={counts?.paused ?? 0}
          caption="No new work or lane starts"
          icon={<Layers3 size={18} />}
          tone="blue"
        />
      </div>
      }
      {scope !== "client" && <div className={scope === "directory" ? "client-directory-view" : "admin-grid"}>
        <Card className="surface-card admin-organizations">
          <div className="card-heading-row">
            <div>
              
              <h3>Client organizations</h3>
            </div>
            <Button variant="outline" size="sm" onClick={onCreate}>
              Add organization <Plus size={14} />
            </Button>
          </div>
          {organizations.length ? (
            <div className="directory-list">
              {organizations.map((org) => (
                <button
                  key={org.id}
                  className={`directory-row ${organization?.id === org.id ? "selected-organization-row" : ""}`}
                  aria-pressed={organization?.id === org.id}
                  onClick={() => onSelect(org.id)}
                >
                  <span className="avatar small-avatar">
                    {initials(org.name)}
                  </span>
                  <span className="directory-main">
                    <strong>{org.name}</strong>
                    <small>
                      {org.primary_pm
                        ? `PM · ${org.primary_pm}`
                        : "No PM assigned"}
                    </small>
                  </span>
                  <span className="directory-meta">
                    <span
                      className={`status-dot ${org.subscription_state === "active" ? "ready" : org.subscription_state === "paused" ? "paused" : "pending"}`}
                    />
                    {org.subscription_state ?? org.status}
                  </span>
                  <ChevronRight size={16} />
                </button>
              ))}
            </div>
          ) : (
            <CompactEmpty
              title="No organizations yet"
              copy="Add a client and assign their primary PM to get started."
            />
          )}
        </Card>
        {scope === "studio" && <div className="admin-side-stack">
          <Card className="surface-card">
            <div className="card-heading-row">
              <div>
                
                <h3>Connection status</h3>
              </div>
              <ShieldCheck size={17} />
            </div>
            {integrations.map((integration) => (
              <div key={integration.provider_key} className="integration-row">
                <span>
                  <strong>{capitalize(integration.provider_key)}</strong>
                  <small>
                    {integration.status_detail ||
                      (integration.configured
                        ? "Configured"
                        : "Not configured")}
                  </small>
                </span>
                <Badge
                  variant="outline"
                  className={
                    integration.configured ? "badge-ready" : "badge-muted"
                  }
                >
                  {integration.configured ? "Connected" : "Off"}
                </Badge>
              </div>
            ))}
          </Card>
          <Card className="focus-note admin-retention">
            <span className="focus-note-icon">
              <ShieldCheck size={19} />
            </span>
            
            <h3>Client records</h3>
            <p>
              Closed client records remain permanently stored. Export and
              deletion controls are not part of this release.
            </p>
          </Card>
        </div>}
      </div>
      }
      {scope === "client" && organization && (
        <section className="admin-detail-section">
          <div className="section-heading">
            <div>
              
              <h2>{organization.name}</h2>
            </div>
            <span className="muted-label">
              {organization.active_lanes ?? 0} active lanes ·{" "}
              {organization.queued_requests ?? 0} queued
            </span>
          </div>
          <div className="admin-control-grid">
            <Card className="surface-card admin-control-card">
              <h3>Products & agreements</h3>
              <p>
                Manage accepted pricing, request lanes, add-ons and standalone
                projects from client agreements.
              </p>
              <Button asChild>
                <Link to={`/app/clients/${organization.id}/agreements`}>
                  Manage agreements <ArrowRight size={15} />
                </Link>
              </Button>
              <span hidden>{String(Boolean(onUpdateEntitlement))}</span>
            </Card>
            <Card className="surface-card admin-control-card">
              
              <h3>Primary project manager</h3>
              <p>Assignment changes are recorded in organization history.</p>
              <form
                className="form-grid"
                key={`${organization.id}:${organization.primary_pm_user_id ?? "none"}`}
                onSubmit={(event) => {
                  event.preventDefault();
                  const form = new FormData(event.currentTarget);
                  onAssignPrimaryPm(organization.id, {
                    pmUserId: form.get("pmUserId"),
                    reason: form.get("reason"),
                  });
                }}
              >
                <FormField label="Assign a PM">
                  <select
                    name="pmUserId"
                    defaultValue={organization.primary_pm_user_id ?? ""}
                    required
                  >
                    <option value="" disabled>
                      Choose a project manager
                    </option>
                    {pmUsers.map((user) => (
                      <option value={user.id} key={user.id}>
                        {user.display_name}
                      </option>
                    ))}
                  </select>
                </FormField>
                <FormField label="Reason for assignment">
                  <Input
                    name="reason"
                    required
                    minLength={3}
                    maxLength={500}
                    placeholder="Primary coverage or handoff reason"
                  />
                </FormField>
                <Button type="submit" disabled={pmUsers.length === 0}>
                  Assign primary PM
                </Button>
              </form>
              <hr />
              <h3>Temporary backup project manager</h3>
              <p>
                {currentBackup
                  ? `${currentBackup.pm_name} is currently assigned as backup.`
                  : "No temporary backup is assigned."}
              </p>
              <form
                className="form-grid"
                key={`${organization.id}:${currentBackup?.pm_user_id ?? "none"}`}
                onSubmit={(event) => {
                  event.preventDefault();
                  const form = new FormData(event.currentTarget);
                  const reason = String(form.get("reason") ?? "");
                  if (form.get("action") === "end")
                    onEndBackupPm(organization.id, { reason });
                  else
                    onAssignBackupPm(organization.id, {
                      pmUserId: String(form.get("pmUserId") ?? ""),
                      reason,
                    });
                }}
              >
                <FormField label="Backup PM">
                  <select
                    name="pmUserId"
                    defaultValue={currentBackup?.pm_user_id ?? ""}
                    required
                  >
                    <option value="" disabled>
                      Choose a project manager
                    </option>
                    {pmUsers.map((user) => (
                      <option value={user.id} key={user.id}>
                        {user.display_name}
                      </option>
                    ))}
                  </select>
                </FormField>
                <FormField label="Reason for coverage">
                  <Input
                    name="reason"
                    required
                    minLength={3}
                    maxLength={500}
                    placeholder="Temporary cover while the primary PM is away"
                  />
                </FormField>
                <div className="button-row">
                  <Button
                    type="submit"
                    name="action"
                    value="assign"
                    variant="outline"
                    disabled={pmUsers.length === 0}
                  >
                    Assign backup
                  </Button>
                  {currentBackup && (
                    <Button
                      type="submit"
                      name="action"
                      value="end"
                      variant="outline"
                      formNoValidate
                    >
                      End backup assignment
                    </Button>
                  )}
                </div>
              </form>
              <hr />
              <h3>Organization access</h3>
              <p>
                Closed records remain stored permanently. They can be restored
                by changing the status.
              </p>
              <form
                className="form-grid"
                key={`${organization.id}:${organization.status}`}
                onSubmit={(event) => {
                  event.preventDefault();
                  const form = new FormData(event.currentTarget);
                  onChangeStatus(organization.id, {
                    status: form.get("status"),
                    reason: form.get("reason"),
                  });
                }}
              >
                <FormField label="Organization status">
                  <select name="status" defaultValue={organization.status}>
                    <option value="onboarding">Onboarding</option>
                    <option value="active">Active</option>
                    <option value="paused">Paused</option>
                    <option value="closed">Closed</option>
                  </select>
                </FormField>
                <FormField label="Reason for status change">
                  <Input
                    name="reason"
                    required
                    minLength={3}
                    maxLength={500}
                    placeholder="Why is access changing?"
                  />
                </FormField>
                <Button type="submit" variant="outline">
                  Update organization status
                </Button>
              </form>
            </Card>
            <Card className="surface-card admin-control-card admin-history-card">
              
              <h3>Plan changes</h3>
              {history?.planChanges.length ? (
                <div className="admin-history-list">
                  {history.planChanges.slice(0, 8).map((item) => (
                    <div className="admin-history-row" key={item.id}>
                      <strong>
                        {item.new_plan_name ?? "Unassigned"} ·{" "}
                        {item.new_extra_lanes} extra lanes
                      </strong>
                      <small>
                        {item.reason} · {item.recorded_by_name} ·{" "}
                        {formatDate(item.effective_at)}
                      </small>
                      {item.payment_note && (
                        <p>Manual note: {item.payment_note}</p>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <CompactEmpty
                  title={
                    history ? "No plan history yet" : "Loading plan history"
                  }
                  copy={
                    history ? "Recorded plan changes will appear here." : ""
                  }
                />
              )}
              <h3 className="history-subheading">PM assignment history</h3>
              {history?.pmAssignments.length ? (
                <div className="admin-history-list">
                  {history.pmAssignments.slice(0, 8).map((item) => (
                    <div className="admin-history-row" key={item.id}>
                      <strong>
                        {item.pm_name} · {item.assignment_role}
                        {item.ends_at ? " · ended" : " · current"}
                      </strong>
                      <small>
                        {item.reason} · {formatDate(item.assigned_at)}
                      </small>
                    </div>
                  ))}
                </div>
              ) : (
                <CompactEmpty
                  title={
                    history
                      ? "No assignments yet"
                      : "Loading assignment history"
                  }
                  copy=""
                />
              )}
              <h3 className="history-subheading">
                Recent administrative changes
              </h3>
              {history?.auditEvents.slice(0, 8).map((item, index) => (
                <div
                  className="admin-history-row"
                  key={`${item.action}-${item.created_at}-${index}`}
                >
                  <strong>{item.action.replaceAll("_", " ")}</strong>
                  <small>
                    {item.reason || "Change recorded"} ·{" "}
                    {item.actor_name || "System"} ·{" "}
                    {formatDate(item.created_at)}
                  </small>
                </div>
              ))}
              {history && history.auditEvents.length === 0 && (
                <CompactEmpty
                  title="No administrative changes yet"
                  copy="Status, access and plan updates will appear here."
                />
              )}
            </Card>
          </div>
        </section>
      )}
      {scope === "client" && organization && <>
        <ClientLogoSettings key={`logo-${organization.id}`} org={organization.id} name={organization.name} />
        <ClientChecklistSettings key={`checklist-${organization.id}`} org={organization.id} />
      </>}
      {scope === "studio" && <>
      <div className="section-heading">
        <div>
          
          <h2>Request status overview</h2>
        </div>
      </div>
      <Card className="surface-card status-summary">
        {(dashboard?.requestStatuses ?? []).length ? (
          (dashboard?.requestStatuses ?? []).map((item) => (
            <div key={item.status} className="status-summary-row">
              <span>{statusLabel(item.status)}</span>
              <div className="status-track">
                <i
                  style={{
                    width: `${Math.min(100, Number(item.count) * 12)}%`,
                  }}
                />
              </div>
              <strong>{item.count}</strong>
            </div>
          ))
        ) : (
          <CompactEmpty
            title="No request activity"
            copy="Request volume and status changes will be visible here."
          />
        )}
      </Card>
      </>}
    </>
  );
}

