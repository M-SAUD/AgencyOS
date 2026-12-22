import { Plus, ShieldCheck, Users } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { CompactEmpty, PageHeading, initials, roleLabel } from "./app-utils";
import type { Actor, GlobalRole, Organization, PasswordResetTarget, StaffMember, TeamMember } from "../app-types";

export function TeamView({
  actor,
  organization,
  members,
  staff,
  onAddMember,
  onCreateStaff,
  onToggleStaff,
  onResetPassword,
}: {
  actor: Actor;
  organization: Organization | null;
  members: TeamMember[];
  staff: StaffMember[];
  onAddMember: () => void;
  onCreateStaff: () => void;
  onToggleStaff: (member: StaffMember) => void;
  onResetPassword: (member: PasswordResetTarget) => void;
}) {
  if (actor.globalRole === "admin" || actor.globalRole === "super_admin")
    return (
      <>
        <PageHeading

          title="Staff accounts"
          copy="Manage staff accounts and access."
          action={
            <Button onClick={onCreateStaff}>
              <Plus size={16} /> Add a team member
            </Button>
          }
        />
        <div className="notice-banner">
          <span className="notice-icon">
            <ShieldCheck size={17} />
          </span>
          <div>
            <strong>Manual account provisioning</strong>
            <p>
              New team members receive a one-time password that must be changed
              at first sign-in. Share it through an agreed channel.
            </p>
          </div>
        </div>
        <Card className="surface-card team-directory">
          {staff.length ? (
            staff.map((member) => {
              const privileged =
                member.global_role === "admin" ||
                member.global_role === "super_admin";
              const canManage =
                member.id !== actor.id &&
                (!privileged || actor.globalRole === "super_admin");
              return (
                <div className="directory-row" key={member.id}>
                  <span className="avatar small-avatar">
                    {initials(member.display_name)}
                  </span>
                  <span className="directory-main">
                    <strong>{member.display_name}</strong>
                    <small>
                      {member.email}
                      {member.disabled_at
                        ? " · Access suspended"
                        : " · Access active"}
                    </small>
                  </span>
                  <Badge
                    variant="outline"
                    className={
                      member.disabled_at ? "badge-muted" : "badge-violet"
                    }
                  >
                    {roleLabel(member.global_role as GlobalRole)}
                  </Badge>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={!canManage}
                    onClick={() => onResetPassword(member)}
                  >
                    Reset password
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={!canManage}
                    onClick={() => onToggleStaff(member)}
                  >
                    {member.disabled_at ? "Restore access" : "Suspend access"}
                  </Button>
                </div>
              );
            })
          ) : (
            <CompactEmpty
              title="No staff accounts"
              copy="Add a team member to get started."
            />
          )}
        </Card>
        <section className="client-member-admin">
          <div className="card-heading-row">
            <div>
              
              <h3>
                {organization
                  ? `Members at ${organization.name}`
                  : "Select a client organization"}
              </h3>
            </div>
            {organization && (
              <Button onClick={onAddMember}>
                <Plus size={15} /> Add a client member
              </Button>
            )}
          </div>
          <Card className="surface-card team-directory">
            {organization ? (
              members.map((member) => (
                <div className="directory-row" key={member.id}>
                  <span className="avatar small-avatar">
                    {initials(member.display_name)}
                  </span>
                  <span className="directory-main">
                    <strong>{member.display_name}</strong>
                    <small>
                      {member.email} ·{" "}
                      {member.can_approve
                        ? "Can approve"
                        : member.can_submit
                          ? "Can submit requests"
                          : "View access"}
                    </small>
                  </span>
                  <Badge variant="outline">
                    {member.client_role === "owner" ? "Owner" : "Member"}
                  </Badge>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={member.id === actor.id}
                    onClick={() => onResetPassword(member)}
                  >
                    Reset password
                  </Button>
                </div>
              ))
            ) : (
              <CompactEmpty
                title="Choose a client"
                copy="Select a client organization to review its members and provision another account."
              />
            )}
            {organization && members.length === 0 && (
              <CompactEmpty
                title="No client members found"
                copy="Add the first member to this organization."
              />
            )}
          </Card>
        </section>
      </>
    );
  const canManageMembers =
    organization?.client_role === "owner" &&
    organization.can_manage_members === 1;
  return (
    <>
      <PageHeading

        title="Client team"
        copy="Your owner can add colleagues and choose what they can do."
        action={
          canManageMembers && (
            <Button onClick={onAddMember}>
              <Plus size={16} /> Add a member
            </Button>
          )
        }
      />
      <div className="notice-banner">
        <span className="notice-icon">
          <Users size={17} />
        </span>
        <div>
          <strong>Unlimited client members</strong>
          <p>
            There is no product cap on people in your organization. The owner
            controls member access.
          </p>
        </div>
      </div>
      <Card className="surface-card team-access">
        {members.map((member) => (
          <div className="team-person" key={member.id}>
            <span className="avatar">{initials(member.display_name)}</span>
            <span>
              <strong>{member.display_name}</strong>
              <small>
                {member.email} ·{" "}
                {member.can_approve
                  ? "Can approve"
                  : member.can_submit
                    ? "Can submit requests"
                    : "View access"}
              </small>
            </span>
            <Badge variant="outline">
              {member.client_role === "owner" ? "Owner" : "Member"}
            </Badge>
          </div>
        ))}
        {members.length === 0 && (
          <CompactEmpty
            title="No team members found"
            copy="Ask the organization owner to add members."
          />
        )}
      </Card>
    </>
  );
}

