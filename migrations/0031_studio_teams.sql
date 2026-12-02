CREATE TABLE studio_teams (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 2 AND 100),
  pm_user_id TEXT NOT NULL REFERENCES app_users(id) ON DELETE RESTRICT,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  mutation_token TEXT NOT NULL,
  created_by TEXT NOT NULL REFERENCES app_users(id) ON DELETE RESTRICT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  archived_at TEXT
);
CREATE UNIQUE INDEX studio_teams_active_name ON studio_teams(name COLLATE NOCASE)
  WHERE archived_at IS NULL;
CREATE INDEX studio_teams_by_pm ON studio_teams(pm_user_id, archived_at, name);

CREATE TABLE studio_team_members (
  team_id TEXT NOT NULL REFERENCES studio_teams(id) ON DELETE RESTRICT,
  specialist_user_id TEXT NOT NULL REFERENCES app_users(id) ON DELETE RESTRICT,
  added_by TEXT NOT NULL REFERENCES app_users(id) ON DELETE RESTRICT,
  added_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (team_id, specialist_user_id)
);
CREATE INDEX studio_team_members_by_specialist
  ON studio_team_members(specialist_user_id, team_id);

CREATE VIEW pm_eligible_specialists AS
SELECT DISTINCT team.pm_user_id, member.specialist_user_id
FROM studio_teams team
JOIN studio_team_members member ON member.team_id = team.id
JOIN app_users pm ON pm.id = team.pm_user_id
JOIN app_users specialist ON specialist.id = member.specialist_user_id
WHERE team.archived_at IS NULL
  AND pm.global_role = 'pm' AND pm.disabled_at IS NULL
  AND specialist.global_role = 'specialist' AND specialist.disabled_at IS NULL;

CREATE TRIGGER studio_teams_validate_insert
BEFORE INSERT ON studio_teams
WHEN NOT EXISTS (
  SELECT 1 FROM app_users
  WHERE id = NEW.pm_user_id AND global_role = 'pm' AND disabled_at IS NULL
)
BEGIN
  SELECT RAISE(ABORT, 'studio_team_pm_invalid');
END;

CREATE TRIGGER studio_teams_validate_update
BEFORE UPDATE OF pm_user_id, archived_at ON studio_teams
WHEN NEW.archived_at IS NULL AND NOT EXISTS (
  SELECT 1 FROM app_users
  WHERE id = NEW.pm_user_id AND global_role = 'pm' AND disabled_at IS NULL
)
BEGIN
  SELECT RAISE(ABORT, 'studio_team_pm_invalid');
END;

CREATE TRIGGER studio_team_members_validate_insert
BEFORE INSERT ON studio_team_members
WHEN NOT EXISTS (
  SELECT 1 FROM studio_teams team JOIN app_users specialist ON specialist.id = NEW.specialist_user_id
  WHERE team.id = NEW.team_id AND team.archived_at IS NULL
    AND specialist.global_role = 'specialist' AND specialist.disabled_at IS NULL
)
BEGIN
  SELECT RAISE(ABORT, 'studio_team_member_invalid');
END;

CREATE TRIGGER task_assignments_team_guard
BEFORE INSERT ON task_assignments
WHEN NOT EXISTS (
  SELECT 1
  FROM app_users specialist
  JOIN specialist_tasks task ON task.organization_id = NEW.organization_id AND task.id = NEW.task_id
  JOIN requests request ON request.organization_id = task.organization_id AND request.id = task.request_id
  JOIN app_users assigned_by ON assigned_by.id = NEW.assigned_by
  WHERE specialist.id = NEW.specialist_user_id
    AND specialist.global_role = 'specialist' AND specialist.disabled_at IS NULL
    AND assigned_by.disabled_at IS NULL
    AND request.deleted_at IS NULL
    AND request.status IN ('queued', 'in_progress', 'internal_review')
    AND (
      assigned_by.global_role IN ('admin', 'super_admin')
      OR (
        assigned_by.global_role = 'pm'
        AND EXISTS (
          SELECT 1 FROM pm_assignments appointment
          WHERE appointment.organization_id = NEW.organization_id
            AND appointment.pm_user_id = assigned_by.id AND appointment.ends_at IS NULL
        )
        AND EXISTS (
          SELECT 1 FROM pm_eligible_specialists eligible
          WHERE eligible.pm_user_id = assigned_by.id
            AND eligible.specialist_user_id = specialist.id
        )
      )
    )
)
BEGIN
  SELECT RAISE(ABORT, 'task_assignment_not_eligible');
END;

DROP TRIGGER IF EXISTS request_transition_side_effects;
CREATE TRIGGER request_transition_side_effects
AFTER UPDATE OF status ON requests
WHEN OLD.status <> NEW.status
BEGIN
  INSERT INTO request_events (id, organization_id, request_id, actor_user_id, from_status, to_status, event_type, reason, client_visible)
    VALUES (lower(hex(randomblob(16))), NEW.organization_id, NEW.id, NEW.updated_by, OLD.status, NEW.status,
      CASE WHEN OLD.status = 'queued' AND NEW.status = 'in_progress' THEN 'lane_allocated' ELSE 'status_changed' END,
      NEW.last_transition_reason,
      CASE
        WHEN OLD.status IN ('revision_requested', 'internal_review') AND NEW.status = 'in_progress' THEN 0
        WHEN OLD.status = 'queued' AND NEW.status = 'in_progress' THEN 1
        ELSE COALESCE((
          SELECT client_visible FROM workflow_transitions t
          WHERE t.organization_id = NEW.organization_id
            AND t.from_status = OLD.status AND t.to_status = NEW.status
            AND t.actor_role = NEW.last_transition_role AND t.enabled = 1
        ), 0)
      END);

  INSERT INTO audit_events (id, actor_user_id, organization_id, action, subject_type, subject_id, reason, before_json, after_json, client_visible, request_id)
    VALUES (lower(hex(randomblob(16))), NEW.updated_by, NEW.organization_id, 'request_status_changed', 'request', NEW.id,
      NEW.last_transition_reason, json_object('status', OLD.status, 'version', OLD.version),
      json_object('status', NEW.status, 'version', NEW.version), 0, NEW.id);

  INSERT OR IGNORE INTO notifications (id, user_id, organization_id, request_id, event_key, title, body)
    SELECT lower(hex(randomblob(16))), m.user_id, NEW.organization_id, NEW.id,
      'request:' || NEW.id || ':version:' || NEW.version || ':' || m.user_id,
      'Request updated', 'The request moved to ' || replace(NEW.status, '_', ' ') || '.'
    FROM memberships m
    WHERE m.organization_id = NEW.organization_id
      AND (
        (OLD.status = 'queued' AND NEW.status = 'in_progress')
        OR (
          NOT (OLD.status IN ('revision_requested', 'internal_review') AND NEW.status = 'in_progress')
          AND EXISTS (
            SELECT 1 FROM workflow_transitions t
            WHERE t.organization_id = NEW.organization_id
              AND t.from_status = OLD.status AND t.to_status = NEW.status
              AND t.actor_role = NEW.last_transition_role
              AND t.enabled = 1 AND t.client_visible = 1
          )
        )
      );
END;
