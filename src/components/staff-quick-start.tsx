import { useEffect, useState } from "react";
import { ArrowRight, Sparkles, X } from "lucide-react";

export function StaffQuickStart({ userId, role }: { userId: string; role: "pm" | "specialist" }) {
  const key = `zellink:staff-quick-start:${userId}:${role}`;
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    try { setVisible(localStorage.getItem(key) !== "dismissed"); }
    catch { setVisible(true); }
  }, [key]);
  if (!visible) return null;
  const isPm = role === "pm";
  return (
    <aside className="staff-quick-start" aria-label={`${isPm ? "Project manager" : "Specialist"} quick start`}>
      <span className="staff-quick-start-icon"><Sparkles size={17} /></span>
      <div>
        <strong>{isPm ? "Quick start for project managers" : "Quick start for specialists"}</strong>
        <p>{isPm
          ? "Review a client request, prepare a clear brief, assign specialist tasks, then share approved work for client review."
          : "Open your assigned task, follow the brief and production notes, then submit it for PM review. A Figma link is optional."}</p>
        <span><ArrowRight size={13} /> {isPm ? "Requests and assignments stay in the client workspace." : "The PM handles client delivery and closes the request."}</span>
      </div>
      <button type="button" aria-label="Dismiss quick start" onClick={() => {
        try { localStorage.setItem(key, "dismissed"); } catch { /* remain dismissible when browser storage is blocked */ }
        setVisible(false);
      }}><X size={15} /></button>
    </aside>
  );
}
