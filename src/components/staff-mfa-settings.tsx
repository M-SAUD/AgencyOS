import { useEffect, useState, type FormEvent } from "react";
import { studioApi } from "@/lib/studio-api";
import { Button } from "./ui/button";
import { Input } from "./ui/input";

type MfaStatus = { enabled: boolean; available: boolean; enrolled: boolean };

export function StaffMfaSettings() {
  const [status, setStatus] = useState<MfaStatus>();
  const [secret, setSecret] = useState("");
  const [codes, setCodes] = useState<string[]>([]);
  const [disabling, setDisabling] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    void studioApi<MfaStatus>("/api/auth/mfa")
      .then((result) => { if (active) setStatus(result); })
      .catch(() => { if (active) setError("Two-step verification settings could not load."); });
    return () => { active = false; };
  }, []);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const values = new FormData(form);
    setError("");
    setBusy(true);
    try {
      if (disabling) {
        await studioApi("/api/auth/mfa", "DELETE", { password: values.get("password"), code: values.get("code") });
        window.location.assign("/login");
      } else if (secret) {
        const result = await studioApi<{ codes: string[] }>("/api/auth/mfa/verify", "POST", { code: values.get("code") });
        setSecret("");
        setCodes(result.codes);
        setStatus({ enabled: true, available: true, enrolled: true });
      } else {
        setSecret((await studioApi<{ secret: string }>("/api/auth/mfa/enroll", "POST", { password: values.get("password") })).secret);
      }
      form.reset();
    } catch (cause) {
      const code = (cause as Error).message;
      const messages: Record<string, string> = {
        "current password invalid": "Enter your current password.",
        "invalid mfa code": "Enter a fresh code from your authenticator or use an unused recovery code when disabling.",
        "mfa enrollment expired": "Setup expired. Start again to get a new setup key.",
        "mfa rate limited": "Too many attempts. Try again in 15 minutes.",
        "mfa disabled by studio": "A studio admin turned off two-step verification.",
      };
      if (code === "mfa enrollment expired") setSecret("");
      if (code === "mfa disabled by studio") {
        setSecret("");
        setStatus({ enabled: false, available: false, enrolled: false });
      }
      setError(messages[code] ?? "Could not update two-step verification.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="form-grid password-settings">
      <h2>Two-step verification</h2>
      {error && <p role="alert">{error}</p>}
      {!status && !error && <p role="status">Loading sign-in settings…</p>}
      {status && !status.enabled && <p>Two-step verification is turned off by the studio.</p>}
      {status?.enabled && !status.available && !status.enrolled && <p>Two-step verification is awaiting studio setup.</p>}
      {status?.enrolled && <p>Enabled on this staff account.</p>}
      {codes.length > 0 && (
        <div className="form-grid">
          <p>Save these recovery codes privately. Each works once and is shown only now.</p>
          <ul>{codes.map((code) => <li key={code}><code>{code}</code></li>)}</ul>
          <Button variant="outline" onClick={() => setCodes([])}>I saved my recovery codes</Button>
        </div>
      )}
      {status?.enrolled && !disabling && !codes.length && (
        <Button variant="outline" onClick={() => { setError(""); setDisabling(true); }}>Disable two-step verification</Button>
      )}
      {((status?.available && !status.enrolled) || disabling) && (
        <form className="form-grid" onSubmit={(event) => void submit(event)}>
          {!secret && (
            <label className="form-field">Current password
              <Input type="password" name="password" autoComplete="current-password" required />
            </label>
          )}
          {secret && (
            <p>In your authenticator, add a time-based account named Zellink Studio and enter this setup key <code>{secret}</code>.</p>
          )}
          {(secret || disabling) && (
            <label className="form-field">{disabling ? "Authenticator or recovery code" : "Six-digit authenticator code"}
              <Input name="code" inputMode={disabling ? "text" : "numeric"} autoComplete="one-time-code" autoCapitalize="none" spellCheck={false}
                required maxLength={disabling ? 32 : 6} />
            </label>
          )}
          {disabling && <p>Disabling signs you out on all devices.</p>}
          <div className="form-action-row">
            <Button disabled={busy}>{disabling ? "Disable and sign out" : secret ? "Verify and enable" : "Start authenticator setup"}</Button>
            {(secret || disabling) && (
              <Button variant="outline" type="button" disabled={busy} onClick={() => { setSecret(""); setDisabling(false); setError(""); }}>Cancel</Button>
            )}
          </div>
        </form>
      )}
    </section>
  );
}
