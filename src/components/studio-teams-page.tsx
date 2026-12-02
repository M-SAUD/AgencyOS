import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  Archive,
  Check,
  LoaderCircle,
  Pencil,
  Plus,
  RefreshCw,
  Users,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

type StaffUser = {
  id: string;
  display_name: string;
  email?: string;
  global_role: "pm" | "specialist";
  disabled_at?: string | null;
  disabled?: number;
};
type StudioTeam = {
  id: string;
  name: string;
  pm_user_id: string;
  pm_name: string;
  pm_email?: string | null;
  version: number;
  archived_at: string | null;
  members: StaffUser[];
};
type ApiRequester = <T>(path: string, init?: RequestInit) => Promise<T>;
type Draft = {
  name: string;
  pmUserId: string;
  specialistIds: string[];
  reason: string;
};

const emptyDraft = (): Draft => ({
  name: "",
  pmUserId: "",
  specialistIds: [],
  reason: "",
});

export function StudioTeamsPage({
  actorRole,
  api,
}: {
  actorRole: "pm" | "admin" | "super_admin";
  api: ApiRequester;
}) {
  const admin = actorRole === "admin" || actorRole === "super_admin";
  const [teams, setTeams] = useState<StudioTeam[]>([]);
  const [staff, setStaff] = useState<StaffUser[]>([]);
  const [draft, setDraft] = useState<Draft>(emptyDraft());
  const [editing, setEditing] = useState<{ id: string; draft: Draft } | null>(
    null,
  );
  const [archiving, setArchiving] = useState<StudioTeam | null>(null);
  const [loading, setLoading] = useState(true);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [pickerReset, setPickerReset] = useState(0);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const loadGeneration = useRef(0);

  const reload = async () => {
    const generation = ++loadGeneration.current;
    setLoading(true);
    setError("");
    try {
      const result = await api<{ teams: StudioTeam[]; staff?: StaffUser[] }>(
        "/api/studio-teams",
      );
      if (generation !== loadGeneration.current) return;
      setTeams(result.teams);
      setStaff(result.staff ?? []);
      setHasLoaded(true);
    } catch (cause) {
      if (generation !== loadGeneration.current) return;
      setError(
        cause instanceof Error ? cause.message : "Could not load studio teams.",
      );
    } finally {
      if (generation === loadGeneration.current) setLoading(false);
    }
  };

  useEffect(() => {
    void reload();
    return () => {
      loadGeneration.current += 1;
    };
  }, []);

  const setDraftField = (key: keyof Draft, value: string | string[]) =>
    setDraft((current) => ({ ...current, [key]: value }));

  const create = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await api("/api/admin/studio-teams", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(draft),
      });
      setDraft(emptyDraft());
      setPickerReset((version) => version + 1);
      setNotice(
        "Team created. Its PM can now assign future tasks to these specialists.",
      );
      await reload();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setSaving(false);
    }
  };

  const save = async (team: StudioTeam, value: Draft) => {
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await api(`/api/admin/studio-teams/${team.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...value, expectedVersion: team.version }),
      });
      setEditing(null);
      setNotice("Team members updated. Current assignments remain in place.");
      await reload();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setSaving(false);
    }
  };

  const archive = async () => {
    if (!archiving || !editing) return;
    setSaving(true);
    setError("");
    try {
      await api(`/api/admin/studio-teams/${archiving.id}/archive`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          expectedVersion: archiving.version,
          reason: editing.draft.reason,
        }),
      });
      setArchiving(null);
      setEditing(null);
      setNotice("Team archived. Existing task assignments remain active.");
      await reload();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setSaving(false);
    }
  };

  const activePms = staff.filter(
    (user) => user.global_role === "pm" && !user.disabled_at,
  );
  const activeSpecialists = staff.filter(
    (user) => user.global_role === "specialist" && !user.disabled_at,
  );
  const activeTeams = teams.filter((team) => !team.archived_at);
  const archivedTeams = teams.filter((team) => team.archived_at);

  return (
    <div className="studio-teams-page" aria-busy={loading && hasLoaded}>
      <header className="page-heading">
        <div>
          <span className="eyebrow">
            {admin ? "STUDIO OPERATIONS" : "YOUR TEAM"}
          </span>
          <h1>{admin ? "Studio teams" : "My team"}</h1>
          <p>
            {admin
              ? "Set the specialists each PM can assign to new work."
              : "These are the specialists you can assign to your client work."}
          </p>
        </div>
        <Button
          variant="outline"
          onClick={() => void reload()}
          disabled={loading || saving}
          aria-label={loading ? "Refreshing teams" : "Refresh teams"}
        >
          <RefreshCw
            size={15}
            aria-hidden="true"
            className={loading ? "studio-team-spin" : undefined}
          />
          {loading ? "Refreshing…" : "Refresh"}
        </Button>
      </header>
      {error && hasLoaded && (
        <div className="alert alert-error" role="alert">
          {error}
        </div>
      )}
      {loading && hasLoaded && (
        <p className="team-refresh-status" role="status">
          <LoaderCircle
            size={15}
            className="studio-team-spin"
            aria-hidden="true"
          />
          Refreshing team access…
        </p>
      )}
      {notice && (
        <div className="alert alert-success" role="status">
          <Check size={15} /> {notice}
        </div>
      )}
      {!hasLoaded ? (
        loading ? (
          <Card className="surface-card team-loading" aria-busy="true">
            <LoaderCircle
              size={17}
              className="studio-team-spin"
              aria-hidden="true"
            />
            <span>Loading teams…</span>
          </Card>
        ) : (
          <Card className="surface-card team-load-error">
            <strong>Couldn’t load studio teams.</strong>
            <p>Check your connection and try again.</p>
            <Button variant="outline" onClick={() => void reload()}>
              <RefreshCw size={15} aria-hidden="true" /> Try again
            </Button>
          </Card>
        )
      ) : admin ? (
        <>
          <Card className="surface-card studio-team-create">
            <div className="studio-team-card-heading">
              <div>
                <span className="eyebrow">NEW TEAM</span>
                <h2>Create a team</h2>
              </div>
              <Users size={20} />
            </div>
            {!activePms.length ? (
              <p className="muted">
                Create an active PM account before setting up a team.
              </p>
            ) : !activeSpecialists.length ? (
              <p className="muted">
                Create an active specialist account before adding team members.
              </p>
            ) : (
              <form
                className="studio-team-form team-form-enter"
                onSubmit={create}
              >
                <fieldset className="studio-team-fields" disabled={saving}>
                  <label className="form-field">
                    Team name
                    <Input
                      value={draft.name}
                      onChange={(event) =>
                        setDraftField("name", event.target.value)
                      }
                      minLength={2}
                      maxLength={100}
                      required
                      placeholder="e.g. Brand production"
                    />
                  </label>
                  <label className="form-field">
                    PM lead
                    <select
                      value={draft.pmUserId}
                      required
                      onChange={(event) =>
                        setDraftField("pmUserId", event.target.value)
                      }
                    >
                      <option value="">Choose a PM</option>
                      {activePms.map((user) => (
                        <option key={user.id} value={user.id}>
                          {user.display_name}
                          {user.email ? ` · ${user.email}` : ""}
                        </option>
                      ))}
                    </select>
                  </label>
                  <SpecialistPicker
                    key={`new-team-${pickerReset}`}
                    specialists={activeSpecialists}
                    selectedIds={draft.specialistIds}
                    onToggle={(id, checked) =>
                      setDraft((current) =>
                        withSpecialist(current, id, checked),
                      )
                    }
                  />
                  <label className="form-field">
                    Reason for change
                    <Textarea
                      value={draft.reason}
                      onChange={(event) =>
                        setDraftField("reason", event.target.value)
                      }
                      minLength={3}
                      maxLength={500}
                      required
                      placeholder="For the internal audit history"
                    />
                    <small>Saved to the studio audit history.</small>
                  </label>
                </fieldset>
                <Button
                  type="submit"
                  disabled={saving || !draft.specialistIds.length}
                >
                  {saving ? (
                    <>
                      <LoaderCircle
                        size={15}
                        className="studio-team-spin"
                        aria-hidden="true"
                      />{" "}
                      Creating team…
                    </>
                  ) : (
                    <>
                      <Plus size={15} aria-hidden="true" /> Create team
                    </>
                  )}
                </Button>
                {!draft.specialistIds.length && (
                  <small className="muted">
                    Select at least one active specialist.
                  </small>
                )}
              </form>
            )}
          </Card>
          <section
            className="studio-team-list"
            aria-label="Active studio teams"
          >
            <div className="studio-team-section-heading">
              <h2>Active teams</h2>
              <span>
                {activeTeams.length} team{activeTeams.length === 1 ? "" : "s"}
              </span>
            </div>
            {activeTeams.length ? (
              activeTeams.map((team) => {
                const edit = editing?.id === team.id ? editing.draft : null;
                const editHasChanges = edit
                  ? teamDraftChanged(team, edit)
                  : false;
                const editLeadIsActive = edit
                  ? activePms.some((person) => person.id === edit.pmUserId)
                  : true;
                return (
                  <Card className="surface-card studio-team-card" key={team.id}>
                    <div className="studio-team-card-heading">
                      <div>
                        <span className="eyebrow">
                          PM LEAD · {team.pm_name}
                          {team.pm_email ? ` · ${team.pm_email}` : ""}
                        </span>
                        <h3>{team.name}</h3>
                      </div>
                      <div className="studio-team-card-actions">
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={saving}
                          aria-expanded={Boolean(edit)}
                          onClick={() => {
                            setArchiving(null);
                            if (edit) {
                              setEditing(null);
                              return;
                            }
                            setEditing({
                              id: team.id,
                              draft: {
                                name: team.name,
                                pmUserId: team.pm_user_id,
                                specialistIds: team.members
                                  .filter((member) => !member.disabled)
                                  .map((member) => member.id),
                                reason: "",
                              },
                            });
                          }}
                        >
                          {edit ? (
                            <>
                              <X size={14} aria-hidden="true" /> Cancel editing
                            </>
                          ) : (
                            <>
                              <Pencil size={14} aria-hidden="true" /> Edit team
                            </>
                          )}
                        </Button>
                      </div>
                    </div>
                    {edit ? (
                      <form
                        className="studio-team-form team-form-enter"
                        onSubmit={(event) => {
                          event.preventDefault();
                          void save(team, edit);
                        }}
                      >
                        <fieldset
                          className="studio-team-fields"
                          disabled={saving || archiving?.id === team.id}
                        >
                          <label className="form-field">
                            Team name
                            <Input
                              value={edit.name}
                              onChange={(event) =>
                                setEditing({
                                  id: team.id,
                                  draft: { ...edit, name: event.target.value },
                                })
                              }
                              required
                              minLength={2}
                              maxLength={100}
                            />
                          </label>
                          <label className="form-field">
                            PM lead
                            <select
                              value={edit.pmUserId}
                              onChange={(event) =>
                                setEditing({
                                  id: team.id,
                                  draft: {
                                    ...edit,
                                    pmUserId: event.target.value,
                                  },
                                })
                              }
                              required
                            >
                              {!editLeadIsActive && (
                                <option value={team.pm_user_id} disabled>
                                  {team.pm_name} (inactive — choose a new lead)
                                </option>
                              )}
                              {activePms.map((user) => (
                                <option key={user.id} value={user.id}>
                                  {user.display_name}
                                  {user.email ? ` · ${user.email}` : ""}
                                </option>
                              ))}
                            </select>
                          </label>
                          <SpecialistPicker
                            specialists={activeSpecialists}
                            selectedIds={edit.specialistIds}
                            disabledCount={
                              team.members.filter((member) => member.disabled)
                                .length
                            }
                            onToggle={(id, checked) =>
                              setEditing((current) =>
                                current?.id === team.id
                                  ? {
                                      ...current,
                                      draft: withSpecialist(
                                        current.draft,
                                        id,
                                        checked,
                                      ),
                                    }
                                  : current,
                              )
                            }
                          />
                          <label className="form-field">
                            Reason for change
                            <Textarea
                              value={edit.reason}
                              onChange={(event) =>
                                setEditing({
                                  id: team.id,
                                  draft: {
                                    ...edit,
                                    reason: event.target.value,
                                  },
                                })
                              }
                              required
                              minLength={3}
                              maxLength={500}
                            />
                            <small>Saved to the studio audit history.</small>
                          </label>
                          {!editLeadIsActive && (
                            <p className="team-inline-warning" role="alert">
                              This team’s PM is inactive. Choose an active PM
                              before saving.
                            </p>
                          )}
                          {editHasChanges && !edit.reason.trim() && (
                            <small className="muted">
                              Enter a reason to save this change.
                            </small>
                          )}
                          {!editHasChanges && (
                            <small className="muted">
                              Change the team name, PM lead or specialists to
                              enable saving.
                            </small>
                          )}
                        </fieldset>
                        <div className="studio-team-form-actions">
                          <Button
                            type="submit"
                            disabled={
                              saving ||
                              archiving?.id === team.id ||
                              !edit.specialistIds.length ||
                              !edit.reason.trim() ||
                              !editLeadIsActive ||
                              !editHasChanges
                            }
                          >
                            {saving ? (
                              <>
                                <LoaderCircle
                                  size={14}
                                  className="studio-team-spin"
                                  aria-hidden="true"
                                />{" "}
                                Saving…
                              </>
                            ) : (
                              <>
                                <Check size={14} aria-hidden="true" /> Save
                                changes
                              </>
                            )}
                          </Button>
                          <Button
                            type="button"
                            variant="destructive"
                            disabled={saving || !edit.reason.trim()}
                            onClick={() => setArchiving(team)}
                          >
                            <Archive size={14} /> Archive
                          </Button>
                        </div>
                        {archiving?.id === team.id && (
                          <div
                            className="studio-team-archive-confirm"
                            role="alert"
                          >
                            <strong>Archive this team?</strong>
                            <p>
                              It will stop future PM assignments from this
                              roster. Existing assignments will stay active.
                            </p>
                            <Button
                              type="button"
                              variant="destructive"
                              disabled={saving}
                              onClick={() => void archive()}
                            >
                              {saving ? (
                                <>
                                  <LoaderCircle
                                    size={14}
                                    className="studio-team-spin"
                                    aria-hidden="true"
                                  />{" "}
                                  Archiving…
                                </>
                              ) : (
                                "Confirm archive"
                              )}
                            </Button>
                          </div>
                        )}
                        {!edit.specialistIds.length && (
                          <small className="muted">
                            A team must keep at least one active specialist.
                            Archive it to stop future assignments.
                          </small>
                        )}
                      </form>
                    ) : (
                      <div className="studio-team-roster">
                        {team.members.length ? (
                          team.members.map((member) => (
                            <Badge
                              key={member.id}
                              variant="outline"
                              className={member.disabled ? "badge-muted" : ""}
                            >
                              {member.display_name}
                              {member.disabled ? " · unavailable" : ""}
                            </Badge>
                          ))
                        ) : (
                          <span className="muted">
                            No specialists are on this team.
                          </span>
                        )}
                      </div>
                    )}
                  </Card>
                );
              })
            ) : (
              <Card className="surface-card team-empty">
                <Users size={20} />
                <h3>No teams yet</h3>
                <p>
                  Create a team to give PMs a scoped specialist list for
                  assignments.
                </p>
              </Card>
            )}
          </section>
          {!!archivedTeams.length && (
            <section className="studio-team-list">
              <div className="studio-team-section-heading">
                <h2>Archived</h2>
                <span>Prior assignments are preserved</span>
              </div>
              {archivedTeams.map((team) => (
                <Card
                  className="surface-card studio-team-card studio-team-archived"
                  key={team.id}
                >
                  <div>
                    <span className="eyebrow">
                      ARCHIVED · PM LEAD {team.pm_name}
                    </span>
                    <h3>{team.name}</h3>
                  </div>
                  <div className="studio-team-roster">
                    {team.members.map((member) => (
                      <Badge key={member.id} variant="outline">
                        {member.display_name}
                      </Badge>
                    ))}
                  </div>
                </Card>
              ))}
            </section>
          )}
        </>
      ) : activeTeams.length ? (
        <section className="studio-team-list">
          {activeTeams.map((team) => (
            <Card className="surface-card studio-team-card" key={team.id}>
              <div className="studio-team-card-heading">
                <div>
                  <span className="eyebrow">PM LEAD · YOU</span>
                  <h2>{team.name}</h2>
                </div>
                <Badge variant="outline">
                  {team.members.filter((member) => !member.disabled).length}{" "}
                  available
                </Badge>
              </div>
              <p className="muted">
                Assignment eligibility only. Client access continues to follow
                your client appointments.
              </p>
              <div className="studio-team-roster">
                {team.members.map((member) => (
                  <Badge
                    key={member.id}
                    variant="outline"
                    className={member.disabled ? "badge-muted" : ""}
                  >
                    {member.display_name}
                    {member.disabled ? " · unavailable" : ""}
                  </Badge>
                ))}
              </div>
            </Card>
          ))}
        </section>
      ) : (
        <Card className="surface-card team-empty">
          <Users size={20} />
          <h2>No active team roster</h2>
          <p>
            You cannot assign new tasks until an admin adds you to a team with
            an active specialist.
          </p>
        </Card>
      )}
    </div>
  );
}

function errorMessage(cause: unknown) {
  const code =
    cause instanceof Error ? cause.message : "studio_team_update_conflict";
  const messages: Record<string, string> = {
    studio_team_name_exists: "A team with that name already exists.",
    studio_team_changed_or_archived:
      "This team changed since it was loaded. Refresh and retry.",
    studio_team_update_conflict: "The roster was not saved. Refresh and retry.",
    studio_team_create_conflict:
      "The team was not created. Check the name and active staff, then retry.",
    team_members_must_be_active_staff:
      "A selected PM or specialist is no longer active. Refresh and choose active accounts.",
  };
  return messages[code] ?? code.replaceAll("_", " ");
}

function withSpecialist(draft: Draft, id: string, checked: boolean): Draft {
  return {
    ...draft,
    specialistIds: checked
      ? draft.specialistIds.includes(id)
        ? draft.specialistIds
        : [...draft.specialistIds, id]
      : draft.specialistIds.filter((memberId) => memberId !== id),
  };
}

function teamDraftChanged(team: StudioTeam, draft: Draft) {
  const activeMemberIds = team.members
    .filter((member) => !member.disabled)
    .map((member) => member.id)
    .sort();
  const draftMemberIds = [...draft.specialistIds].sort();
  return (
    team.name !== draft.name.trim() ||
    team.pm_user_id !== draft.pmUserId ||
    team.members.some((member) => member.disabled) ||
    activeMemberIds.length !== draftMemberIds.length ||
    activeMemberIds.some((id, index) => id !== draftMemberIds[index])
  );
}

function SpecialistPicker({
  specialists,
  selectedIds,
  disabledCount = 0,
  onToggle,
}: {
  specialists: StaffUser[];
  selectedIds: string[];
  disabledCount?: number;
  onToggle: (id: string, checked: boolean) => void;
}) {
  const [query, setQuery] = useState("");
  const normalizedQuery = query.trim().toLocaleLowerCase();
  const filtered = specialists.filter((person) =>
    `${person.display_name} ${person.email ?? ""}`
      .toLocaleLowerCase()
      .includes(normalizedQuery),
  );

  return (
    <fieldset className="studio-team-members">
      <legend>
        <span>Team specialists</span>
        <span
          className="team-selection-count"
          aria-live="polite"
          aria-atomic="true"
        >
          {selectedIds.length} selected
        </span>
      </legend>
      <Input
        type="search"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        aria-label="Search specialists by name or email"
        placeholder="Search specialists"
        className="team-member-search"
      />
      {disabledCount > 0 && (
        <small className="muted team-disabled-note">
          {disabledCount} disabled specialist
          {disabledCount === 1 ? " is" : "s are"} omitted. Saving removes them
          from this team; existing task assignments stay unchanged.
        </small>
      )}
      <div
        className="team-member-options"
        role="group"
        aria-label="Active specialists"
      >
        {filtered.map((person) => (
          <label key={person.id}>
            <input
              type="checkbox"
              checked={selectedIds.includes(person.id)}
              onChange={(event) => onToggle(person.id, event.target.checked)}
            />
            <span className="team-member-details">
              <strong>{person.display_name}</strong>
              {person.email && <small>{person.email}</small>}
            </span>
          </label>
        ))}
        {!filtered.length && (
          <p className="team-specialist-empty" role="status">
            {specialists.length
              ? "No active specialists match that search."
              : "No active specialists are available. Add an active specialist account first."}
          </p>
        )}
      </div>
    </fieldset>
  );
}
