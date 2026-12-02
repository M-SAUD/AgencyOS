CREATE TABLE browser_push_subscriptions (
  session_id TEXT PRIMARY KEY REFERENCES auth_sessions(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL UNIQUE,
  generation TEXT NOT NULL,
  cursor INTEGER NOT NULL,
  next_attempt_at TEXT NOT NULL DEFAULT ''
);

CREATE TRIGGER notify_specialist_assignment
AFTER INSERT ON task_assignments
WHEN NEW.ended_at IS NULL AND NEW.specialist_user_id <> NEW.assigned_by
BEGIN
  INSERT OR IGNORE INTO notifications(id,user_id,organization_id,request_id,event_key,title,body)
  SELECT lower(hex(randomblob(16))),NEW.specialist_user_id,NEW.organization_id,t.request_id,
    'assignment:'||NEW.id,'Task assigned','A task is ready in your workspace.'
  FROM specialist_tasks t WHERE t.id=NEW.task_id AND t.organization_id=NEW.organization_id;
END;

CREATE TRIGGER notify_pm_request_review
AFTER UPDATE OF status ON requests
WHEN NEW.status<>OLD.status AND NEW.status IN ('submitted','internal_review','approved','revision_requested')
BEGIN
  INSERT OR IGNORE INTO notifications(id,user_id,organization_id,request_id,event_key,title,body)
  SELECT lower(hex(randomblob(16))),p.pm_user_id,NEW.organization_id,NEW.id,
    'pm-review:'||NEW.id||':'||NEW.version||':'||p.pm_user_id,
    'Request needs attention','Open the request to review the latest update.'
  FROM pm_assignments p WHERE p.organization_id=NEW.organization_id AND p.ends_at IS NULL
    AND p.pm_user_id IS NOT NEW.updated_by;
END;

CREATE TRIGGER notify_pm_new_submitted_request
AFTER INSERT ON requests
WHEN NEW.status='submitted'
BEGIN
  INSERT OR IGNORE INTO notifications(id,user_id,organization_id,request_id,event_key,title,body)
  SELECT lower(hex(randomblob(16))),p.pm_user_id,NEW.organization_id,NEW.id,
    'pm-review:'||NEW.id||':'||NEW.version||':'||p.pm_user_id,
    'New client request','Open the request to review the brief.'
  FROM pm_assignments p WHERE p.organization_id=NEW.organization_id AND p.ends_at IS NULL;
END;
