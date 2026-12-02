CREATE INDEX task_assignments_active_by_task
ON task_assignments(organization_id, task_id, specialist_user_id)
WHERE ended_at IS NULL;
