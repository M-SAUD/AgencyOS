CREATE TABLE automation_job_status (
  job TEXT NOT NULL CHECK (job IN ('business', 'outbox', 'maintenance', 'browser_push')),
  source TEXT NOT NULL CHECK (source IN ('scheduled', 'manual')),
  status TEXT NOT NULL CHECK (status IN ('succeeded', 'needs_attention', 'failed', 'disabled')),
  started_at TEXT NOT NULL,
  finished_at TEXT NOT NULL,
  last_succeeded_at TEXT,
  PRIMARY KEY (job, source)
);
