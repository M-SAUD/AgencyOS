import type { Actor } from "../app-types";
import type { ClientChecklistItem } from "./client-dashboard";
import { trackStudioEvent } from "../lib/analytics";
import { ApiError, api, json } from "./app-utils";

export function createOnboardingActions({
  selectedOrgId, actor, withBusy, refreshOrganization, refreshAfterSave, refreshSession, closeModal, onRefreshFailure,
}: {
  selectedOrgId: string;
  actor: Actor | undefined;
  withBusy: (action: () => Promise<void>, success?: string) => Promise<void>;
  refreshOrganization: (organizationId?: string) => Promise<void>;
  refreshAfterSave: () => Promise<void>;
  refreshSession: (organizationId?: string) => Promise<void>;
  closeModal: () => void;
  onRefreshFailure: () => void;
}) {
  const saveOnboarding = async (answers: Record<string, unknown>, submit: boolean, expectedAnswers?: Record<string, unknown>) => {
    if (!selectedOrgId) throw new Error("onboarding_not_available");
    await api(`/api/orgs/${selectedOrgId}/onboarding`, json("PUT", { answers, submit, expectedAnswers }));
    if (submit && actor) trackStudioEvent(actor.id, "client_onboarding_submitted", { role: actor.globalRole, section: "overview" });
    // The write has succeeded. A later refresh failure must not report it as a failed save.
    let refreshFailed = false;
    try { await refreshAfterSave(); } catch { refreshFailed = true; }
    try { await refreshSession(); } catch { refreshFailed = true; }
    if (refreshFailed) onRefreshFailure();
  };

  const toggleClientChecklistItem = (item: ClientChecklistItem, complete: boolean) => {
    if (!selectedOrgId) return;
    void withBusy(async () => {
      await api(`/api/orgs/${selectedOrgId}/checklist/${item.id}/completion`, json("PUT", { complete }));
      await refreshOrganization();
    }, complete ? "Checklist item completed" : "Checklist item reopened");
  };


  const downloadOnboardingFile = (fileId: string, name: string) => {
    if (!selectedOrgId) return;
    void withBusy(async () => {
      const response = await fetch(
        `/api/orgs/${selectedOrgId}/onboarding/files/${fileId}/download`,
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
  };

  const uploadOnboardingFile = async (file: File) => {
    if (!selectedOrgId) throw new Error("onboarding_not_available");
    const form = new FormData();
    form.set("file", file);
    await api(`/api/orgs/${selectedOrgId}/onboarding/files`, { method: "POST", body: form });
    await refreshOrganization();
  };

  const saveOnboardingChecklist = async (
    checklist: Record<string, boolean>,
  ) => {
    if (!selectedOrgId) return;
    await withBusy(async () => {
      await api(
        `/api/orgs/${selectedOrgId}/onboarding`,
        json("PUT", { checklist }),
      );
      await refreshOrganization();
      await refreshSession();
    }, "Checklist saved for review");
  };

  const completeOnboarding = async () => {
    if (!selectedOrgId) return;
    await withBusy(async () => {
      await api(`/api/orgs/${selectedOrgId}/onboarding/complete`, json("POST"));
      await refreshOrganization();
      await refreshSession();
      closeModal();
    }, "Onboarding completed");
  };

  return {
    saveOnboarding, toggleClientChecklistItem, downloadOnboardingFile,
    uploadOnboardingFile, saveOnboardingChecklist, completeOnboarding,
  };
}
