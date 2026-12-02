import { useEffect, useState, type ChangeEvent } from "react";
import { ImagePlus, LoaderCircle, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { studioApi } from "@/lib/studio-api";

type LogoState = { logoUrl: string | null; malwareScanSkipped: boolean };

export function ClientLogoSettings({ org, name }: { org: string; name: string }) {
  const [logo, setLogo] = useState<LogoState>({ logoUrl: null, malwareScanSkipped: false });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const reload = async () => {
    const state = await studioApi<LogoState>(`/api/admin/orgs/${org}/logo`);
    setLogo(state);
  };
  useEffect(() => { void reload().catch(() => setError("Logo settings could not load.")); }, [org]);
  const upload = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    const form = new FormData();
    form.set("file", file);
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await studioApi(`/api/admin/orgs/${org}/logo`, "POST", form);
      await reload();
      setMessage("Logo uploaded and ready to use.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Logo upload failed.");
    } finally { setBusy(false); }
  };

  const remove = async () => {
    if (!window.confirm(`Remove the ${name} workspace logo?`)) return;
    setBusy(true);
    setError("");
    try {
      await studioApi(`/api/admin/orgs/${org}/logo`, "DELETE");
      setLogo({ logoUrl: null, malwareScanSkipped: false });
      setMessage("Workspace logo removed.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Logo could not be removed.");
    } finally { setBusy(false); }
  };

  return (
    <Card className="surface-card client-logo-settings">
      <div className="card-heading-row">
        <div><span className="eyebrow">CLIENT IDENTITY</span><h3>Workspace logo</h3></div>
        {busy ? <LoaderCircle className="spin" size={17} aria-label="Saving" /> : <ImagePlus size={17} aria-hidden="true" />}
      </div>
      <p>Admins manage the logo. Client workspaces use Zellink’s shared color theme.</p>
      {logo.logoUrl && <img className="client-logo-preview" src={logo.logoUrl} alt={`${name} logo`} />}
      <div className="client-logo-actions">
        <label className="client-logo-upload-button">
          {busy ? "Working…" : logo.logoUrl ? "Replace logo" : "Upload logo"}
          <input aria-label="Choose workspace logo" type="file" accept="image/png,image/jpeg,image/webp" disabled={busy} onChange={(event) => void upload(event)} />
        </label>
        {logo.logoUrl && <Button variant="ghost" disabled={busy} onClick={() => void remove()}><Trash2 size={14} /> Remove</Button>}
      </div>
      <small>PNG, JPEG or WebP · up to 2 MB. Images are not malware-scanned; only validated file types and sizes are accepted.</small>
      {error && <p className="client-checklist-error" role="alert">{error}</p>}
      {message && <p className="client-checklist-success" role="status">{message}</p>}
    </Card>
  );
}

export function ClientWorkspaceLogo({ org, name }: { org: string; name: string }) {
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    setVisible(true);
  }, [org]);
  return visible ? <img className="client-workspace-logo" src={`/api/orgs/${org}/logo`} alt={`${name} logo`} onError={() => setVisible(false)} /> : null;
}
