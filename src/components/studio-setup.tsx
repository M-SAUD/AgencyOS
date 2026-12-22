import { useEffect, useState, type ReactNode } from "react";
import { ArrowRight, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";

type Setup = { completed: boolean[]; step: number; skipped: boolean };
type Api = <T>(path: string, init?: RequestInit) => Promise<T>;
const steps = [
  { title: "Studio details", description: "Save your studio name and business details so they appear on your workspace and invoices.", action: "Open studio settings", view: "settings" },
  { title: "Team", description: "Add a project manager and specialist, then create a studio team so the PM can assign work.", action: "Open studio teams", view: "studio-teams" },
  { title: "Services", description: "Create a product or publish a product version with the services your studio provides.", action: "Open products", view: "products" },
  { title: "First client", description: "Add or update a client with an active owner and an assigned project manager.", action: "Add a client", view: "client" },
] as const;

export function StudioSetup({ api, onNavigate, onCreateClient, clientCount, children }: {
  api: Api;
  onNavigate: (view: string) => void;
  onCreateClient: () => void;
  clientCount: number;
  children: ReactNode;
}) {
  const [setup, setSetup] = useState<Setup | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let current = true;
    setError("");
    void api<{ setup: Setup }>("/api/admin/studio-setup")
      .then(({ setup: next }) => { if (current) setSetup(next); })
      .catch(() => { if (current) setError("Setup progress could not be loaded. Try again."); });
    return () => { current = false; };
  }, [clientCount, attempt]);
  const save = async (step: number, skipped: boolean) => {
    setBusy(true);
    setError("");
    try {
      await api("/api/admin/studio-setup", {
        method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ step, skipped }),
      });
      setSetup((current) => current ? { ...current, step, skipped } : current);
      return true;
    } catch {
      setError("Setup progress could not be saved. Try again.");
      return false;
    } finally { setBusy(false); }
  };
  if (!setup) return <>{error ? <div className="notice-banner" role="alert"><p>{error}</p><Button variant="outline" onClick={() => setAttempt((n) => n + 1)}>Retry</Button></div> : <p role="status">Loading setup…</p>}{children}</>;
  const done = setup.completed.filter(Boolean).length;
  if (done === steps.length) return <>{children}</>;
  const openStep = async (index: number, staySkipped = false) => {
    if (!(await save(index, staySkipped))) return;
    if (steps[index].view === "client" && clientCount > 0) onNavigate("clients");
    else if (steps[index].view === "client") onCreateClient();
    else onNavigate(steps[index].view);
  };
  const errorMessage = error && <p className="form-error" role="alert">{error}</p>;
  if (setup.skipped) return <>
    <Card className="settings-panel form-grid" aria-labelledby="studio-setup-checklist">
      <div><h2 id="studio-setup-checklist">Finish setting up your studio</h2><p>{done} of {steps.length} steps complete. Your progress comes from the records you save.</p></div>
      <Progress value={done / steps.length * 100} aria-label={`Studio setup: ${done} of ${steps.length} steps complete`} />
      <ul className="studio-setup-list">{steps.map((item, index) => <li key={item.title}>
        {setup.completed[index] ? <><Check size={14} aria-label="Complete" /> {item.title}: Complete</> :
          <><span>{item.title}: Still to do</span><Button type="button" variant="link" size="sm" disabled={busy} onClick={() => void openStep(index, true)}>{index === 3 && clientCount > 0 ? "Review clients" : item.action}</Button></>}
      </li>)}</ul>
      <div><Button disabled={busy} onClick={() => void save(setup.step, false)}>Continue setup</Button></div>
      {errorMessage}
    </Card>
    {children}
  </>;
  const current = steps[setup.step];
  return <Card className="settings-panel form-grid studio-setup-wizard" aria-labelledby="studio-setup-title">
    <div><h1 id="studio-setup-title">Welcome to your studio</h1><p>Set up the essentials, then start working with your first client. You can return to these steps at any time.</p></div>
    <ol className="wizard-progress" aria-label="Studio setup steps">{steps.map((item, index) => <li key={item.title} className={setup.step === index ? "current" : setup.completed[index] ? "completed" : ""} aria-current={setup.step === index ? "step" : undefined}>{index + 1}<span>{item.title}{setup.completed[index] ? " · Complete" : ""}</span></li>)}</ol>
    <section className="wizard-panel"><div><h2>{current.title}</h2><p>{current.description}</p><p>{setup.completed[setup.step] ? "Completed from your saved records." : "Not completed yet."}</p></div>
      <div className="form-action-row"><Button disabled={busy} onClick={() => void openStep(setup.step)}>{setup.step === 3 && clientCount > 0 ? "Review clients" : current.action} <ArrowRight size={14} /></Button>
      {setup.step === 1 && <Button variant="outline" disabled={busy} onClick={() => void save(1, false).then((ok) => { if (ok) onNavigate("team"); })}>Add staff accounts</Button>}</div>
    </section>
    {errorMessage}
    <div className="wizard-footer">
      <Button variant="ghost" disabled={busy} onClick={() => void save(setup.step, true)}>Skip for now</Button>
      <Button variant="outline" disabled={busy || setup.step === 0} onClick={() => void save(setup.step - 1, false)}>Back</Button>
      {setup.step < steps.length - 1 && <Button disabled={busy} onClick={() => void save(setup.step + 1, false)}>Next</Button>}
    </div>
  </Card>;
}
