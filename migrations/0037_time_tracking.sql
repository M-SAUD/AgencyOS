CREATE TABLE staff_timesheets (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id),
  user_id TEXT NOT NULL REFERENCES app_users(id),
  week TEXT NOT NULL CHECK (strftime('%w', week) IS '1'),
  status TEXT NOT NULL CHECK (status IN ('submitted', 'returned', 'approved')),
  version INTEGER NOT NULL DEFAULT 1,
  submitted_at TEXT NOT NULL,
  reviewed_at TEXT,
  reviewed_by TEXT REFERENCES app_users(id),
  review_note TEXT,
  UNIQUE (organization_id, user_id, week)
);

CREATE INDEX staff_timesheets_by_week ON staff_timesheets(week, organization_id, status);

CREATE TABLE staff_time_entries (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id),
  task_id TEXT NOT NULL,
  task_title TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES app_users(id),
  work_date TEXT NOT NULL,
  week TEXT GENERATED ALWAYS AS (date(work_date, '-6 days', 'weekday 1')) STORED NOT NULL,
  minutes INTEGER CHECK (minutes > 0),
  started_at TEXT,
  note TEXT NOT NULL DEFAULT '',
  CHECK ((minutes IS NULL) = (started_at IS NOT NULL)),
  FOREIGN KEY (organization_id, task_id) REFERENCES specialist_tasks(organization_id, id)
);

CREATE UNIQUE INDEX staff_time_one_running_per_user
  ON staff_time_entries(user_id) WHERE started_at IS NOT NULL;
CREATE INDEX staff_time_by_week ON staff_time_entries(week, organization_id, user_id);

CREATE TRIGGER staff_time_insert_unlocked
BEFORE INSERT ON staff_time_entries
WHEN EXISTS (SELECT 1 FROM staff_timesheets s
  WHERE s.organization_id=NEW.organization_id AND s.user_id=NEW.user_id
    AND s.week=NEW.week AND s.status IN ('submitted','approved'))
BEGIN
  SELECT RAISE(ABORT, 'timesheet_locked');
END;

CREATE TRIGGER staff_time_update_unlocked
BEFORE UPDATE ON staff_time_entries
WHEN EXISTS (SELECT 1 FROM staff_timesheets s
  WHERE s.organization_id=OLD.organization_id AND s.user_id=OLD.user_id
    AND s.week IN (OLD.week, NEW.week) AND s.status IN ('submitted','approved'))
BEGIN
  SELECT RAISE(ABORT, 'timesheet_locked');
END;

CREATE TRIGGER staff_time_delete_unlocked
BEFORE DELETE ON staff_time_entries
WHEN EXISTS (SELECT 1 FROM staff_timesheets s
  WHERE s.organization_id=OLD.organization_id AND s.user_id=OLD.user_id
    AND s.week=OLD.week AND s.status IN ('submitted','approved'))
BEGIN
  SELECT RAISE(ABORT, 'timesheet_locked');
END;
