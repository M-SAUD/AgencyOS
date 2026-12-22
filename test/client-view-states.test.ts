import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ClientView } from "../src/components/client-view";
import { pmNeedsReview } from "../src/components/pm-view";
import { requestPayload } from "../src/components/request-actions";

const render = (loadState: "loading" | "error" | "ready") => renderToStaticMarkup(createElement(ClientView, {
  loadState, organization: null, projects: [], requests: [], onboarding: null, overview: null,
  onRetry: () => {}, onSaveOnboarding: async () => {}, onToggleChecklistItem: () => {},
  onDownloadOnboardingFile: () => {}, onUploadOnboardingFile: async () => {},
  onCreateRequest: () => {}, onOpen: () => {}, onSelectView: () => {}, onOpenActivity: () => {},
}));

describe("client workspace loading states", () => {
  it("distinguishes loading and failure from having no assigned workspace", () => {
    expect(render("loading")).toContain("Loading overview");
    expect(render("error")).toContain("Could not load this workspace");
    expect(render("error")).toContain("Retry");
    expect(render("ready")).toContain("No client workspace assigned");
    expect(render("loading")).not.toContain("No client workspace assigned");
    expect(render("error")).not.toContain("No client workspace assigned");
  });
});

it("keeps PM handoffs visible while excluding work waiting on others", () => {
  for (const status of ["submitted", "pm_review", "internal_review", "revision_requested", "approved"])
    expect(pmNeedsReview(status)).toBe(true);
  for (const status of ["queued", "in_progress", "client_review", "delivered"])
    expect(pmNeedsReview(status)).toBe(false);
  expect(pmNeedsReview("brief_ready", "studio")).toBe(true);
  expect(pmNeedsReview("brief_ready", "client")).toBe(false);
});

it("allows an intake request without optional timing or references", () => {
  const form = new FormData();
  form.set("projectId", "project-1");
  form.set("title", "Launch page");
  expect(requestPayload(form, true)).toMatchObject({
    projectId: "project-1", title: "Launch page", desiredTiming: "", references: [], submit: true,
  });
});
