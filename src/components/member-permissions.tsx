import { useEffect, useState } from "react";
import { studioApi } from "@/lib/studio-api";
import { Button } from "./ui/button";
type Member = {
  id: string;
  display_name: string;
  client_role: string;
  can_submit: number;
  can_approve: number;
  can_manage_members: number;
  can_manage_billing: number;
};
export function MemberPermissions({ org }: { org: string }) {
  const [members, setMembers] = useState<Member[]>([]),
    [message, setMessage] = useState("");
  const load = () =>
    studioApi<{ members: Member[] }>(`/api/orgs/${org}/members`).then((r) =>
      setMembers(r.members),
    );
  useEffect(() => {
    void load().catch(() => setMembers([]));
  }, [org]);
  return members.some((m) => m.client_role === "member") ? (
    <section className="settings-panel client-member-permissions">
      <h2>Client member permissions</h2>
      {members
        .filter((m) => m.client_role === "member")
        .map((m) => (
          <form
            className="form-grid permission-form"
            key={m.id + JSON.stringify(m)}
            onSubmit={async (e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              try {
                await studioApi(
                  `/api/orgs/${org}/members/${m.id}/permissions`,
                  "PATCH",
                  {
                    canSubmit: f.has("can_submit"),
                    canApprove: f.has("can_approve"),
                    canManageMembers: f.has("can_manage_members"),
                    canManageBilling: f.has("can_manage_billing"),
                  },
                );
                await load();
                setMessage("Permissions saved");
              } catch (e) {
                setMessage(String(e));
              }
            }}
          >
            <h3>{m.display_name}</h3>
            {[
              ["can_submit", "Submit requests"],
              ["can_approve", "Approve briefs and deliverables"],
              ["can_manage_members", "Manage members"],
              [
                "can_manage_billing",
                "View invoices and manage billing details",
              ],
            ].map(([key, label]) => (
              <label className="check-field" key={key}>
                <input
                  name={key}
                  type="checkbox"
                  defaultChecked={Boolean(m[key as keyof Member])}
                />
                {label}
              </label>
            ))}
            <Button variant="outline">Save permissions</Button>
          </form>
        ))}
      {message && <p role="status">{message}</p>}
    </section>
  ) : null;
}
