import { describe, expect, it, vi } from "vitest";

vi.mock("../src/components/app-utils", () => ({
  api: vi.fn(),
  json: (method: string, data: unknown) => ({ method, body: JSON.stringify(data) }),
  ApiError: class extends Error {},
}));
vi.mock("../src/lib/analytics", () => ({ trackStudioEvent: vi.fn() }));

import { api } from "../src/components/app-utils";
import { createOnboardingActions } from "../src/components/onboarding-actions";

describe("onboarding save", () => {
  it.each(["organization", "session"])("reports %s refresh failure separately after the server accepts a submission", async (failedRefresh) => {
    vi.mocked(api).mockResolvedValueOnce({});
    const refreshOrganization = failedRefresh === "organization" ? vi.fn().mockRejectedValue(new Error("network")) : vi.fn().mockResolvedValue(undefined);
    const refreshSession = failedRefresh === "session" ? vi.fn().mockRejectedValue(new Error("network")) : vi.fn().mockResolvedValue(undefined);
    const onRefreshFailure = vi.fn();
    const actions = createOnboardingActions({
      selectedOrgId: "client-1", actor: undefined, refreshOrganization, refreshAfterSave: refreshOrganization, refreshSession,
      onRefreshFailure, closeModal: vi.fn(), withBusy: async (action) => action(),
    });
    await expect(actions.saveOnboarding({ companyName: "Example" }, true)).resolves.toBeUndefined();
    expect(refreshSession).toHaveBeenCalledOnce();
    expect(onRefreshFailure).toHaveBeenCalledOnce();
  });

  it("reports a failed write and does not attempt refreshes", async () => {
    vi.mocked(api).mockRejectedValueOnce(new Error("write failed"));
    const refreshOrganization = vi.fn();
    const refreshSession = vi.fn();
    const onRefreshFailure = vi.fn();
    const actions = createOnboardingActions({
      selectedOrgId: "client-1", actor: undefined, refreshOrganization, refreshAfterSave: refreshOrganization, refreshSession,
      onRefreshFailure, closeModal: vi.fn(), withBusy: async (action) => action(),
    });
    await expect(actions.saveOnboarding({ companyName: "Example" }, true)).rejects.toThrow("write failed");
    expect(refreshOrganization).not.toHaveBeenCalled();
    expect(refreshSession).not.toHaveBeenCalled();
    expect(onRefreshFailure).not.toHaveBeenCalled();
  });
});
