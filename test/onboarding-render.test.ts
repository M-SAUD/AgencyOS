import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Onboarding } from "../src/app-types";
import { OnboardingCard } from "../src/components/onboarding-card";

const record = (status: string, step: number): Onboarding => ({
  id: "onboarding-1", status, answers: { setupStep: step, companyName: "Example" },
  checklist: {}, reviewedBy: null, files: [],
});
const render = (status: string, step: number, canEdit = true) => renderToStaticMarkup(
  createElement(OnboardingCard, { onboarding: record(status, step), canEdit, onSave: async () => {} }),
);

describe("client onboarding states", () => {
  it("resumes an editable draft at its saved step", () => {
    const html = render("in_progress", 1);
    expect(html).toContain('aria-current="step">2');
    expect(html).toContain("Goals and priorities");
    expect(html).toContain("Save for later");
    expect(html).toContain("Save and continue");
  });
  it("shows the submitted handoff without editable fields or a submit button", () => {
    const html = render("submitted", 2);
    expect(html).toContain("Your details are with your project manager");
    expect(html).toContain("Contact your project manager if you need to change these details.");
    expect(html).toContain("readOnly");
    expect(html).not.toContain("Send to my PM");
    expect(html).not.toContain("Save for later");
    expect(html).toContain(">Back</button>");
  });
});
