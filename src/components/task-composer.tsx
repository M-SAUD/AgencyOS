import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { Request } from "../app-types";
import { api, json, errorMessage, humanError } from "./app-utils";

export function TaskComposer({
  request,
  onDraftChange,
  onCreated,
  onAction,
}: {
  request: Request;
  onCreated: () => Promise<void>;
  onDraftChange: (dirty: boolean) => void;
  onAction: (action: () => Promise<void>, success?: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [team, setTeam] = useState<{ id: string; display_name: string }[]>([]);
  const [loadingTeam, setLoadingTeam] = useState(false);
  const [teamError, setTeamError] = useState("");
  const [specialistId, setSpecialistId] = useState("");
  const closeComposer = () => {
    setOpen(false);
    setSpecialistId("");
    setTeamError("");
    onDraftChange(false);
  };
  useEffect(() => {
    if (!open) return;
    let current = true;
    setTeam([]);
    setSpecialistId("");
    setLoadingTeam(true);
    setTeamError("");
    void api<{ specialists: { id: string; display_name: string }[] }>(
      `/api/orgs/${request.organizationId}/specialists`,
    ).then((result) => { if (current) setTeam(result.specialists); })
      .catch((cause: unknown) => { if (current) setTeamError(humanError(errorMessage(cause))); })
      .finally(() => { if (current) setLoadingTeam(false); });
    return () => { current = false; };
  }, [open, request.organizationId]);
  if (!open)
    return (
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
        Assign specialist task
      </Button>
    );
  return (
    <form
      className="task-compose"
      onChangeCapture={(event) => {
        const fields = new FormData(event.currentTarget);
        onDraftChange(["title", "internalScope", "specialistId"].some((name) => Boolean(fields.get(name))));
      }}
      onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        onAction(async () => {
          await api(
            `/api/orgs/${request.organizationId}/requests/${request.id}/tasks`,
            json("POST", {
              title: form.get("title"),
              internalScope: form.get("internalScope"),
              specialistIds: specialistId ? [specialistId] : [],
            }),
          );
          closeComposer();
          await onCreated();
        }, "Task assigned to specialist");
      }}
    >
      <label>
        Task title
        <Input
          name="title"
          required
          minLength={3}
          placeholder="What needs to be done?"
        />
      </label>
      <label>
        Production context
        <Textarea
          name="internalScope"
          placeholder="Internal notes and references for the specialist."
        />
      </label>
      <label>
        Assign to
        <select
          name="specialistId"
          value={specialistId}
          onChange={(event) => setSpecialistId(event.target.value)}
          required
          disabled={loadingTeam || team.length === 0}
        >
          <option value="">{loadingTeam ? "Loading your eligible roster…" : "Choose a specialist"}</option>
          {team.map((person) => (
            <option value={person.id} key={person.id}>
              {person.display_name}
            </option>
          ))}
        </select>
      </label>
      {teamError && <p role="alert" className="form-error">{teamError}</p>}
      {!loadingTeam && !teamError && team.length === 0 && <p className="form-error">No active specialists are on your team yet. Ask an admin to update your studio team roster.</p>}
      <div>
        <Button size="sm" type="submit" disabled={!specialistId || loadingTeam}>
          Assign task
        </Button>
        <button
          className="text-button"
          type="button"
          onClick={closeComposer}
        >
          Cancel
        </button>
      </div>
    </form>
  );
}

