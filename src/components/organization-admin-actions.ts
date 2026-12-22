import { api, json } from "./app-utils";

export function createOrganizationAdminActions({ withBusy, refreshSession }: {
  withBusy: (action: () => Promise<void>, success?: string) => Promise<void>;
  refreshSession: (organizationId?: string) => Promise<void>;
}) {
  const updateEntitlement = async (
    organizationId: string,
    payload: unknown,
  ) => {
    await withBusy(async () => {
      await api(
        `/api/admin/orgs/${organizationId}/entitlement`,
        json("PATCH", payload),
      );
      await refreshSession(organizationId);
    }, "Plan records updated");
  };

  const updateOrganizationStatus = async (
    organizationId: string,
    payload: unknown,
  ) => {
    await withBusy(async () => {
      await api(
        `/api/admin/orgs/${organizationId}/status`,
        json("PATCH", payload),
      );
      await refreshSession(organizationId);
    }, "Organization status updated");
  };

  const assignPrimaryPm = async (organizationId: string, payload: unknown) => {
    await withBusy(async () => {
      await api(
        `/api/admin/orgs/${organizationId}/pm-assignments`,
        json("POST", { ...(payload as object), assignmentRole: "primary" }),
      );
      await refreshSession(organizationId);
    }, "Primary project manager assigned");
  };

  const assignBackupPm = async (organizationId: string, payload: unknown) => {
    await withBusy(async () => {
      await api(
        `/api/admin/orgs/${organizationId}/pm-assignments`,
        json("POST", { ...(payload as object), assignmentRole: "backup" }),
      );
      await refreshSession(organizationId);
    }, "Temporary backup PM assigned");
  };

  const endBackupPm = async (organizationId: string, payload: unknown) => {
    await withBusy(async () => {
      await api(
        `/api/admin/orgs/${organizationId}/pm-assignments/backup/end`,
        json("POST", payload),
      );
      await refreshSession(organizationId);
    }, "Backup PM assignment ended");
  };

  return { updateEntitlement, updateOrganizationStatus, assignPrimaryPm, assignBackupPm, endBackupPm };
}
