import { useState, type FormEvent, type ReactNode } from "react";
import { Button } from "./ui/button";
export function WizardForm({
  steps,
  onSubmit,
  submitLabel = "Save",
  busy = false,
}: {
  steps: { title: string; content: ReactNode }[];
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  submitLabel?: string;
  busy?: boolean;
}) {
  const [step, setStep] = useState(0);
  return (
    <form
      className="form-grid"
      onSubmit={(e) => {
        if (step !== steps.length - 1) {
          e.preventDefault();
          return;
        }
        onSubmit(e);
      }}
    >
      <ol className="wizard-progress">
        {steps.map((s, i) => (
          <li
            key={s.title}
            className={step === i ? "current" : ""}
            aria-current={step === i ? "step" : undefined}
          >
            {i + 1}
            <span>{s.title}</span>
          </li>
        ))}
      </ol>
      {steps.map((s, i) => (
        <fieldset
          className="wizard-fieldset form-grid"
          hidden={step !== i}
          key={s.title}
          data-step={i}
        >
          <legend className="sr-only">{s.title}</legend>
          {s.content}
        </fieldset>
      ))}
      <div className="wizard-footer">
        <Button
          type="button"
          variant="outline"
          disabled={step === 0 || busy}
          onClick={() => setStep((s) => s - 1)}
        >
          Back
        </Button>
        {step === steps.length - 1 ? (
          <Button type="submit" disabled={busy}>
            {submitLabel}
          </Button>
        ) : (
          <Button
            type="button"
            onClick={(e) => {
              const group = e.currentTarget.form?.querySelector(
                `[data-step="${step}"]`,
              );
              const fields = Array.from(
                group?.querySelectorAll<HTMLInputElement>(
                  "input,select,textarea",
                ) ?? [],
              );
              if (fields.every((f) => f.reportValidity()))
                setStep((s) => s + 1);
            }}
          >
            Continue
          </Button>
        )}
      </div>
    </form>
  );
}
