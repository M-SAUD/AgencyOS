CREATE TRIGGER request_return_to_production
AFTER UPDATE OF status ON requests
WHEN NEW.status = 'in_progress' AND OLD.status IN ('internal_review', 'revision_requested')
BEGIN
  SELECT RAISE(ABORT, 'revision_reason_required')
  WHERE COALESCE(TRIM(NEW.last_transition_reason), '') = '';

  INSERT INTO audit_events (
    id, actor_user_id, organization_id, action, subject_type, subject_id,
    reason, before_json, after_json, request_id
  )
  SELECT lower(hex(randomblob(16))), NEW.updated_by, organization_id,
    'specialist_task_reopened_for_revision', 'task', id, NEW.last_transition_reason,
    json_object('status', status), json_object('status', 'in_progress'), request_id
  FROM specialist_tasks
  WHERE organization_id = NEW.organization_id AND request_id = NEW.id
    AND status IN ('internal_review', 'done');

  UPDATE specialist_tasks
  SET status = 'in_progress', block_reason = NULL, review_url = NULL, version = version + 1,
    updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
  WHERE organization_id = NEW.organization_id AND request_id = NEW.id
    AND status IN ('internal_review', 'done');
END;
