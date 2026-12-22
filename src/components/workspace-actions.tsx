import type { FormEvent } from "react";
import type { GlobalRole, ModalState, PasswordResetTarget, StaffMember } from "../app-types";
import { AccountAccessForm, OneTimeSecret, ResetPasswordForm } from "./app-forms";
import { api, json, roleLabel } from "./app-utils";

export function createWorkspaceActions({ selectedOrgId, withBusy, setModal, setStaff, refreshOrganization, refreshSession }: {
  selectedOrgId: string;
  withBusy: (action: () => Promise<void>, success?: string) => Promise<void>;
  setModal: (modal: ModalState | null) => void;
  setStaff: (staff: StaffMember[]) => void;
  refreshOrganization: (organizationId?: string) => Promise<void>;
  refreshSession: (organizationId?: string) => Promise<void>;
}) {
  const createProject = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selectedOrgId) return;
    const form = new FormData(event.currentTarget);
    void withBusy(async () => {
      await api(
        `/api/orgs/${selectedOrgId}/projects`,
        json("POST", { name: form.get("name"), summary: form.get("summary") }),
      );
      setModal(null);
      await refreshOrganization();
    }, "Project created");
  };

  const createOrganization = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    await withBusy(async () => {
      const result = await api<{
        organization: { id: string };
        temporaryPassword?: string;
        owner: { email: string };
      }>(
        "/api/admin/organizations",
        json("POST", {
          name: form.get("name"),
          ownerEmail: form.get("ownerEmail"),
          ownerDisplayName: form.get("ownerDisplayName"),
          industry: form.get("industry"),
          websiteUrl: form.get("websiteUrl"),
          timezone: form.get("timezone"),
          primaryPmUserId: form.get("primaryPmUserId"),
          planId: form.get("planId") || null,
          extraLanes: Number(form.get("extraLanes") || 0),
          billingPeriod: form.get("billingPeriod") || null,
          subscriptionState: form.get("subscriptionState"),
          reason: form.get("reason"),
          paymentNote: form.get("paymentNote"),
        }),
      );
      setModal({
        title: "Client organization created",
        description: `The account for ${result.owner.email} is ready.`,
        content: result.temporaryPassword ? (
          <OneTimeSecret
            password={result.temporaryPassword}
            label="Temporary password"
            onDone={() => setModal(null)}
          />
        ) : (
          <div className="modal-note">
            This owner already has an account. No password was created.
          </div>
        ),
      });
      await refreshSession(result.organization.id);
    }, "Client organization created");
  };

  const addMember = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selectedOrgId) return;
    const form = new FormData(event.currentTarget);
    void withBusy(async () => {
      const result = await api<{
        member: { email: string };
        temporaryPassword?: string;
      }>(
        `/api/orgs/${selectedOrgId}/members`,
        json("POST", {
          email: form.get("email"),
          displayName: form.get("displayName"),
          canSubmit: form.get("canSubmit") === "on",
          canApprove: form.get("canApprove") === "on",
          canManageMembers: false,
        }),
      );
      setModal({
        title: "Member added",
        description: result.member.email,
        content: result.temporaryPassword ? (
          <OneTimeSecret
            password={result.temporaryPassword}
            label="Temporary password"
            onDone={() => setModal(null)}
          />
        ) : (
          <div className="modal-note">
            This person already had an account. They can use their current
            password.
          </div>
        ),
      });
      await refreshOrganization();
    }, "Member added");
  };

  const createStaff = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void withBusy(async () => {
      const result = await api<{
        user: { email: string; role: string };
        temporaryPassword: string;
      }>(
        "/api/admin/users",
        json("POST", {
          email: form.get("email"),
          displayName: form.get("displayName"),
          role: form.get("role"),
        }),
      );
      setModal({
        title: "Staff account created",
        description: `${result.user.email} · ${roleLabel(result.user.role as GlobalRole)}`,
        content: (
          <OneTimeSecret
            password={result.temporaryPassword}
            label="Temporary password"
            onDone={() => setModal(null)}
          />
        ),
      });
      const users = await api<{ users: StaffMember[] }>("/api/admin/users");
      setStaff(users.users.filter((user) => user.global_role !== "client"));
    }, "Staff account created");
  };

  const manageStaffAccess = (member: StaffMember) => {
    const disabled = !member.disabled_at;
    setModal({
      title: disabled ? "Suspend account access" : "Restore account access",
      description: `${member.display_name} · ${member.email}`,
      content: (
        <AccountAccessForm
          disabled={disabled}
          onSubmit={(reason) => {
            void withBusy(
              async () => {
                await api(
                  `/api/admin/users/${member.id}/access`,
                  json("PATCH", { disabled, reason }),
                );
                const result = await api<{ users: StaffMember[] }>(
                  "/api/admin/users",
                );
                setStaff(
                  result.users.filter((user) => user.global_role !== "client"),
                );
                setModal(null);
                await refreshSession();
              },
              disabled ? "Account access suspended" : "Account access restored",
            );
          }}
        />
      ),
    });
  };

  const resetStaffPassword = (member: PasswordResetTarget) => {
    setModal({
      title: "Reset password",
      description: `${member.display_name} · ${member.email}`,
      content: (
        <ResetPasswordForm
          onSubmit={(reason) => {
            void withBusy(async () => {
              const result = await api<{ temporaryPassword: string }>(
                `/api/admin/users/${member.id}/reset-password`,
                json("POST", { reason }),
              );
              setModal({
                title: "Password reset",
                description: `${member.display_name} must choose a new password at sign-in.`,
                content: (
                  <OneTimeSecret
                    password={result.temporaryPassword}
                    label="Temporary password"
                    onDone={() => setModal(null)}
                  />
                ),
              });
            }, "Password reset");
          }}
        />
      ),
    });
  };

  return { createProject, createOrganization, addMember, createStaff, manageStaffAccess, resetStaffPassword };
}
