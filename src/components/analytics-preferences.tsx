import { useEffect, useState } from "react";
import { BarChart3 } from "lucide-react";
import { Card } from "@/components/ui/card";
import { analyticsConsent, posthogConfigured, setAnalyticsConsent } from "@/lib/analytics";

export function AnalyticsPreferences({ userId }: { userId: string }) {
  const [enabled, setEnabled] = useState(() => analyticsConsent(userId));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => setEnabled(analyticsConsent(userId)), [userId]);

  if (!posthogConfigured) {
    return (
      <Card className="settings-panel analytics-preferences">
        <div className="analytics-heading"><BarChart3 size={18} /><h2>Optional product analytics</h2></div>
        <p>Analytics are disabled for this deployment. The open source app works without PostHog.</p>
      </Card>
    );
  }

  return (
    <Card className="settings-panel analytics-preferences">
      <div className="analytics-heading"><BarChart3 size={18} /><h2>Optional product analytics</h2></div>
      <p>Help Zellink improve navigation and setup. Analytics are off until you turn them on.</p>
      <p>Only the workspace section, your role, and a few checklist or request actions are sent. Names, email addresses, request titles, comments, file links and content are never included. Automatic page capture and session replay are off.</p>
      <label className="analytics-toggle">
        <input
          type="checkbox"
          checked={enabled}
          disabled={busy}
          onChange={(event) => {
            const next = event.currentTarget.checked;
            setBusy(true);
            setMessage("");
            void setAnalyticsConsent(userId, next)
              .then(() => {
                setEnabled(next);
                setMessage(next ? "Analytics enabled for this browser." : "Analytics disabled for this browser.");
              })
              .catch(() => setMessage("Could not save this preference. Check browser storage and try again."))
              .finally(() => setBusy(false));
          }}
        />
        Allow anonymous usage analytics on this browser
      </label>
      {message && <p className="analytics-message" role="status">{message}</p>}
    </Card>
  );
}
