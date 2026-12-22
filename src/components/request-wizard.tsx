import { useState, useEffect, useRef, type FormEvent } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { studioApi } from "@/lib/studio-api";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Textarea } from "./ui/textarea";
const steps = [
  "Project & service",
  "Brief & objective",
  "Timing & references",
  "Review",
];
export function RequestWizard({
  projects,
  onSubmit,
  organizationId,
}: {
  organizationId?: string;
  projects: { id: string; name: string }[];
  onSubmit: (event: FormEvent<HTMLFormElement>) => Promise<void>;
}) {
  const [saving, setSaving] = useState(false);
  const submitting = useRef(false);
  const [step, setStep] = useState(0),
    [values, setValues] = useState<Record<string, string>>({
      priority: "normal",
    }),
    [error, setError] = useState("");
  const [pools, setPools] = useState<
    {
      id: string;
      name: string;
      lanes: number;
      projectId: string | null;
      state: string;
      occupied: number;
      services: string[];
    }[]
  >([]);
  const [poolLoad, setPoolLoad] = useState<"loading" | "ready" | "failed">("loading");
  const [poolScope, setPoolScope] = useState("");
  const [retry, setRetry] = useState(0);
  const projectId = values.projectId;
  const scope = organizationId && projectId ? `${organizationId}/${projectId}` : "";
  useEffect(() => {
    if (!organizationId || !projectId) return;
    let active = true;
    setPoolLoad("loading");
    setPoolScope(scope);
    setPools([]);
    void studioApi<{ pools: typeof pools }>(`/api/orgs/${organizationId}/pools?projectId=${encodeURIComponent(projectId)}`)
      .then((r) => {
        if (!active) return;
        setPools(r.pools);
        setPoolLoad("ready");
      })
      .catch(() => {
        if (!active) return;
        setPools([]);
        setPoolLoad("failed");
      });
    return () => { active = false; };
  }, [organizationId, projectId, scope, retry]);
  const reduced = useReducedMotion();
  const set = (key: string, v: string) =>
    setValues((old) => ({ ...old, [key]: v }));
  const eligible = (scope && poolScope === scope && poolLoad === "ready" ? pools : []).filter(
    (p) =>
      p.state === "active" &&
      (!p.projectId || p.projectId === values.projectId),
  );
  const selectedAgreement = eligible.find((p) => p.id === values.capacityPoolId);
  const services = selectedAgreement?.services ?? [];
  useEffect(() => {
    if (
      eligible.length === 1 &&
      !eligible.some((p) => p.id === values.capacityPoolId)
    )
      set("capacityPoolId", eligible[0].id);
    else if (
      values.capacityPoolId &&
      !eligible.some((p) => p.id === values.capacityPoolId)
    )
      set("capacityPoolId", "");
  }, [projectId, pools, poolScope, poolLoad]);
  const next = () => {
    if (step === 0 && !selectedAgreement) {
      setError("Choose an active client agreement for this request.");
      return;
    }
    if (step === 0 && !services.includes(values.serviceType)) {
      setError(services.length ? "Choose a service included in the agreement." : "No services are listed on this agreement. Ask a studio admin to update its service scope.");
      return;
    }
    if (
      step === 0 &&
      (!values.projectId || !values.title || values.title.trim().length < 3)
    ) {
      setError(
        "Choose a project and enter a title with at least 3 characters.",
      );
      return;
    }
    if (step === 2 && values.references) {
      try {
        const url = new URL(values.references);
        if (!["http:", "https:"].includes(url.protocol)) throw Error();
      } catch {
        setError("Enter a valid https:// reference URL.");
        return;
      }
    }
    setError("");
    setStep((s) => s + 1);
  };
  return (
    <form
      className="form-grid request-wizard"
      onSubmit={(e) => {
        if (step !== 3) {
          e.preventDefault();
          next();
        } else {
          e.preventDefault();
          if (submitting.current) return;
          submitting.current = true;
          setSaving(true);
          void onSubmit(e).finally(() => {
            submitting.current = false;
            setSaving(false);
          });
        }
      }}
    >
      <ol className="wizard-progress" aria-label="Request steps">
        {steps.map((s, i) => (
          <li
            className={i === step ? "current" : i < step ? "completed" : ""}
            key={s}
            aria-current={i === step ? "step" : undefined}
          >
            {i + 1}
            <span>{s}</span>
          </li>
        ))}
      </ol>
      {Object.entries(values).map(([k, v]) => (
        <input type="hidden" name={k} value={v} key={k} />
      ))}
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          className={step === 0 ? "wizard-panel request-intake-fields" : "wizard-panel"}
          key={step}
          initial={reduced ? false : { opacity: 0.6, x: 12 }}
          animate={{ opacity: 1, x: 0 }}
          exit={reduced ? undefined : { opacity: 0.6, x: -8 }}
          transition={{ duration: 0.15 }}
        >
          {step === 0 && (
            <>
              <label className="form-field">
                Project
                <select
                  value={values.projectId ?? ""}
                  onChange={(e) => {
                    setError("");
                    setValues((old) => ({ ...old, projectId: e.target.value, capacityPoolId: "", serviceType: "" }));
                  }}
                >
                  <option value="">Select a project</option>
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="form-field">
                Agreement funding this request
                <select
                  value={selectedAgreement?.id ?? ""}
                  disabled={!eligible.length}
                  onChange={(e) => setValues((old) => ({ ...old, capacityPoolId: e.target.value, serviceType: "" }))}
                >
                  <option value="">Select an active agreement</option>
                  {eligible.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} · {p.occupied}/{p.lanes} lanes used
                    </option>
                  ))}
                </select>
              </label>
              {scope && (poolScope !== scope || poolLoad === "loading") && <p role="status">Loading eligible agreements…</p>}
              {scope && poolScope === scope && poolLoad === "failed" && <div>
                <p role="alert">Could not load agreements for this project.</p>
                <Button type="button" variant="outline" onClick={() => setRetry((current) => current + 1)}>Retry loading agreements</Button>
              </div>}
              {scope && poolScope === scope && poolLoad === "ready" && !eligible.length && (
                <p className="studio-notice">
                  An admin must activate an eligible agreement before new work
                  can be submitted.
                </p>
              )}
              {!projects.length && (
                <p>Create a project first, or ask your PM to create one.</p>
              )}
              <label className="form-field request-title-field">
                Request title
                <Input
                  value={values.title ?? ""}
                  onChange={(e) => set("title", e.target.value)}
                  maxLength={180}
                  placeholder="A clear name for the work"
                />
              </label>
              <label className="form-field">
                Service type
                  <select
                    value={services.includes(values.serviceType) ? values.serviceType : ""}
                    onChange={(e) => set("serviceType", e.target.value)}
                    disabled={!services.length}
                  >
                    <option value="">Choose an included service</option>
                    {services.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                  </select>
              </label>
              {selectedAgreement && !services.length && (
                <p className="studio-notice">No services are listed on this agreement. Ask a studio admin to update its service scope.</p>
              )}
              <label className="form-field">
                Priority
                <select
                  value={values.priority}
                  onChange={(e) => set("priority", e.target.value)}
                >
                  <option value="low">Low</option>
                  <option value="normal">Normal</option>
                  <option value="high">High</option>
                </select>
              </label>
            </>
          )}
          {step === 1 && (
            <>
              <label className="form-field">
                Brief and context
                <Textarea
                  value={values.summary ?? ""}
                  onChange={(e) => set("summary", e.target.value)}
                  maxLength={10000}
                  placeholder="Audience, requirements and constraints"
                />
              </label>
              <label className="form-field">
                Desired outcome
                <Textarea
                  value={values.objective ?? ""}
                  onChange={(e) => set("objective", e.target.value)}
                  maxLength={4000}
                  placeholder="What should this achieve?"
                />
              </label>
            </>
          )}
          {step === 2 && (
            <>
              <label className="form-field">
                Desired timing
                <Input
                  value={values.desiredTiming ?? ""}
                  onChange={(e) => set("desiredTiming", e.target.value)}
                  placeholder="Optional · your PM will confirm timing"
                />
              </label>
              <label className="form-field">
                Reference link
                <Input
                  type="url"
                  value={values.references ?? ""}
                  onChange={(e) => set("references", e.target.value)}
                  placeholder="https://…"
                />
              </label>
            </>
          )}
          {step === 3 && (
            <div className="wizard-summary">
              <h3>{values.title}</h3>
              <p>
                {projects.find((p) => p.id === values.projectId)?.name} ·{" "}
                {values.serviceType || "Service to confirm"} · {values.priority}
              </p>
              <p>{values.summary || "No additional context"}</p>
              <p>{values.objective}</p>
              <small>Your PM reviews the brief before work begins.</small>
            </div>
          )}
        </motion.div>
      </AnimatePresence>
      {error && (
        <p role="alert" className="form-error">
          {error}
        </p>
      )}
      <div className="wizard-footer">
        <Button
          type="button"
          variant="outline"
          disabled={step === 0 || saving}
          onClick={() => setStep((s) => s - 1)}
        >
          Back
        </Button>
        {step < 3 ? (
          <Button type="button" onClick={next} disabled={!projects.length}>
            Continue
          </Button>
        ) : (
          <>
            <Button type="submit" name="submit" value="false" variant="outline" disabled={saving}>
              Save draft
            </Button>
            <Button type="submit" name="submit" value="true" disabled={saving}>
              Submit request
            </Button>
          </>
        )}
      </div>
    </form>
  );
}
