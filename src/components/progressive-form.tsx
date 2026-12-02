import {
  Children,
  Fragment,
  isValidElement,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { Button } from "./ui/button";
// Keep every step mounted so browser inputs survive forward/back navigation.
export function ProgressiveForm({
  children,
  onSubmit,
  busy,
}: {
  children: ReactNode;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  busy?: boolean;
}) {
  const flatten = (nodes: ReactNode): ReactNode[] =>
    Children.toArray(nodes).flatMap((node) =>
      isValidElement<{ children?: ReactNode; className?: string }>(node) &&
      (node.type === Fragment || node.props.className === "form-two-columns")
        ? flatten(node.props.children)
        : [node],
    );
  const all = flatten(children),
    actions = all.filter((n) => isValidElement(n) && n.type === Button),
    fields = all.filter((n) => !(isValidElement(n) && n.type === Button));
  const [step, setStep] = useState(0),
    count = Math.max(1, Math.ceil(fields.length / 3));
  const stepCaption = useRef<HTMLDivElement>(null);
  const pendingFocus = useRef<HTMLElement | null>(null);
  useEffect(() => {
    setStep((s) => Math.min(s, count - 1));
  }, [count]);
  useLayoutEffect(() => {
    const focus = pendingFocus.current;
    pendingFocus.current = null;
    focus?.focus();
    if (focus?.matches(":invalid") && "reportValidity" in focus)
      (focus as HTMLInputElement).reportValidity();
  }, [step]);
  const move = (next: number) => {
    pendingFocus.current = stepCaption.current;
    setStep(next);
  };
  return (
    <form
      className="form-grid progressive-form"
      aria-busy={busy || undefined}
      noValidate
      onSubmit={(e) => {
        const last = step === count - 1;
        const group = last ? e.currentTarget : e.currentTarget.querySelector(`[data-step="${step}"]`);
        const invalid = group?.querySelector<HTMLInputElement>("input:invalid,select:invalid,textarea:invalid");
        if (busy || invalid || !last) {
          e.preventDefault();
          if (busy) return;
          if (invalid) {
            const invalidStep = Number(invalid.closest("[data-step]")?.getAttribute("data-step") ?? step);
            if (invalidStep !== step) {
              pendingFocus.current = invalid;
              setStep(invalidStep);
            } else invalid.reportValidity();
          } else move(step + 1);
          return;
        }
        onSubmit(e);
      }}
    >
      <div className="step-caption" tabIndex={-1} ref={stepCaption}>
        Step {step + 1} of {count}
      </div>
      {Array.from({ length: count }, (_, i) => (
        <fieldset
          className="wizard-fieldset form-grid"
          hidden={i !== step}
          key={i}
          data-step={i}
        >
          {fields.slice(i * 3, i * 3 + 3)}
        </fieldset>
      ))}
      <div className="wizard-footer">
        <Button
          type="button"
          variant="outline"
          disabled={step === 0 || busy}
          onClick={() => move(step - 1)}
        >
          Back
        </Button>
        {step === count - 1 ? (
          actions
        ) : (
          <Button type="submit" disabled={busy}>
            Continue
          </Button>
        )}
      </div>
    </form>
  );
}
