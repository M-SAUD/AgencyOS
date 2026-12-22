import { useEffect, useState } from "react";
import { ArrowRight, Sparkles, X } from "lucide-react";

export function StaffQuickStart({ userId, role }: { userId: string; role: "pm" | "specialist" }) {
  const key = `studio:staff-quick-start:${userId}:${role}`;
  const legacyKey = `zellink:staff-quick-start:${userId}:${role}`;
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    try {
      setVisible(localStorage.getItem(key) !== "dismissed" && localStorage.getItem(legacyKey) !== "dismissed");
    }
    catch { setVisible(true); }
  }, [key, legacyKey]);
  if (!visible) return null;
  const isPm = role === "pm";
  return (
    <aside className="staff-quick-start" aria-label={`${isPm ? "Project manager" : "Specialist"} quick start`}>
      <span className="staff-quick-start-icon"><Sparkles size={17} /></span>
      <div>
        <strong>{isPm ? "Quick start for project managers" : "Quick start for specialists"}</strong>
        <p>{isPm
          ? "Review requests, write clear instructions, assign tasks, then send finished work to the client."
          : "Open your task, follow the instructions, and add a file or link when it’s ready. A Figma link is optional."}</p>
        <span><ArrowRight size={13} /> {isPm ? "Keep requests and tasks together here." : "Your project manager sends finished work to the client and closes the request."}</span>
      </div>
      <button type="button" aria-label="Dismiss quick start" onClick={() => {
        try { localStorage.setItem(key, "dismissed"); } catch { /* remain dismissible when browser storage is blocked */ }
        setVisible(false);
      }}><X size={15} /></button>
    </aside>
  );
}
