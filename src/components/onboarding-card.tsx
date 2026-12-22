import { useState, type FormEvent } from "react";
import { ArrowRight, ShieldCheck, Sparkles } from "lucide-react";
import { useRef } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { Onboarding } from "../app-types";
import { FormField, answerValue } from "./app-shared";
import { ApiError } from "./app-utils";

export function OnboardingCard({
  onboarding,
  onSave,
  canEdit,
}: {
  onboarding: Onboarding;
  onSave: (answers: Record<string, unknown>, submit: boolean, expectedAnswers: Record<string, unknown>) => Promise<void>;
  canEdit: boolean;
}) {
  const initialStep = Number(onboarding.answers.setupStep);
  const [step, setStep] = useState(Number.isInteger(initialStep) && initialStep >= 0 && initialStep <= 2 ? initialStep : 0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const savedAnswers = useRef(onboarding.answers);
  const steps = ["Company and contact", "Goals and priorities", "Brand assets and tools"];
  const submitted = onboarding.status === "submitted" || onboarding.status === "pm_review";
  const editable = canEdit && !submitted;
  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!editable) return;
    const submitter = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    const action = submitter?.value ?? "draft";
    const nextStep = action === "next" ? Math.min(step + 1, 2) : action === "back" ? Math.max(step - 1, 0) : step;
    const form = new FormData(event.currentTarget);
    const answers: Record<string, unknown> = { ...onboarding.answers, ...Object.fromEntries(form.entries()), setupStep: nextStep };
    delete answers.action;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await onSave(answers, action === "submit", savedAnswers.current);
      savedAnswers.current = answers;
      setStep(nextStep);
      setMessage(action === "submit" ? "Your details were sent to your project manager." : action === "draft" ? "Your draft is saved. You can return to this step later." : "");
    } catch (error) {
      setError(error instanceof ApiError && ["onboarding_changed_or_stale", "onboarding_already_submitted"].includes(error.code)
        ? "These details changed in another session. Copy your unsaved changes, then reload to see the latest version."
        : "We couldn't save your details. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="onboarding-panel">
      <div className="onboarding-banner">
        <div className="onboarding-icon"><Sparkles size={19} aria-hidden="true" /></div>
        <div className="onboarding-copy">
          <strong>{submitted ? "Your details are with your project manager" : "Welcome! Let's get your team set up."}</strong>
          <span>{submitted ? "Your project manager will review them and follow up with you." : "Share a little about your company so your project manager can get started. You can save and return at any time."}</span>
        </div>
      </div>
      <form className="onboarding-form" onSubmit={save}>
        <ol className="wizard-progress" aria-label="Company setup steps">
          {steps.map((title, index) => <li key={title} className={step === index ? "current" : index < step ? "completed" : ""} aria-current={step === index ? "step" : undefined}>{index + 1}<span>{title}</span></li>)}
        </ol>
        <fieldset className="wizard-fieldset form-grid" hidden={step !== 0}>
          <legend>{steps[0]}</legend>
        <div className="field-row">
          <FormField label="Company name">
            <Input
              name="companyName"
              readOnly={!editable}
              defaultValue={answerValue(onboarding.answers.companyName)}
              placeholder="Your company"
            />
          </FormField>
          <FormField label="Main contact">
            <Input
              name="mainContact"
              readOnly={!editable}
              defaultValue={answerValue(onboarding.answers.mainContact)}
              placeholder="Name and role"
            />
          </FormField>
        </div>
        <FormField label="Website and relevant links">
          <Input
            name="website"
            readOnly={!editable}
            defaultValue={answerValue(onboarding.answers.website)}
            placeholder="https:// and any helpful links"
          />
        </FormField>
        </fieldset>
        <fieldset className="wizard-fieldset form-grid" hidden={step !== 1}>
          <legend>{steps[1]}</legend>
        <div className="field-row">
          <FormField label="Business goals">
            <Textarea
              name="businessGoals"
              readOnly={!editable}
              defaultValue={answerValue(onboarding.answers.businessGoals)}
              placeholder="What are you working toward?"
            />
          </FormField>
          <FormField label="Current priorities">
            <Textarea
              name="priorities"
              readOnly={!editable}
              defaultValue={answerValue(onboarding.answers.priorities)}
              placeholder="What matters most right now?"
            />
          </FormField>
        </div>
        </fieldset>
        <fieldset className="wizard-fieldset form-grid" hidden={step !== 2}>
          <legend>{steps[2]}</legend>
        <div className="field-row">
          <FormField label="Brand assets and guidelines">
            <Textarea
              name="brandAssets"
              readOnly={!editable}
              defaultValue={answerValue(onboarding.answers.brandAssets)}
              placeholder="Describe available material or add links. Never paste passwords or access tokens."
            />
          </FormField>
          <FormField label="Communication preferences">
            <Textarea
              name="communicationPreferences"
              readOnly={!editable}
              defaultValue={answerValue(
                onboarding.answers.communicationPreferences,
              )}
              placeholder="How should your team work together?"
            />
          </FormField>
        </div>
        <FormField label="Existing tools and workspaces">
          <Input
            name="existingTools"
            readOnly={!editable}
            defaultValue={answerValue(onboarding.answers.existingTools)}
            placeholder="Tool names and non-sensitive workspace links"
          />
        </FormField>
        </fieldset>
        <div className="onboarding-actions">
          <span><ShieldCheck size={14} /> Don't enter passwords or private credentials in these fields.</span>
          <div>
            {submitted && <span>Contact your project manager if you need to change these details.</span>}
            {!submitted && !canEdit && <span>Ask your client workspace owner to update these details.</span>}
            {!editable && <>
              {step > 0 && <Button type="button" variant="outline" onClick={() => setStep(step - 1)}>Back</Button>}
              {step < 2 && <Button type="button" variant="outline" onClick={() => setStep(step + 1)}>Next</Button>}
            </>}
            {editable && <>
              {step > 0 && <Button type="submit" name="action" value="back" variant="outline" disabled={busy}>Back</Button>}
              <Button type="submit" name="action" value="draft" variant="outline" disabled={busy}>Save for later</Button>
              {step < 2
                ? <Button type="submit" name="action" value="next" disabled={busy}>Save and continue <ArrowRight size={14} /></Button>
                : <Button type="submit" name="action" value="submit" disabled={busy}>{busy ? "Sending…" : "Send to my PM"} <ArrowRight size={14} /></Button>}
            </>}
          </div>
        </div>
        {message && <p role="status">{message}</p>}
        {error && <p role="alert">{error}</p>}
      </form>
    </section>
  );
}

