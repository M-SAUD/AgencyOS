ALTER TABLE specialist_tasks ADD COLUMN review_url TEXT;
ALTER TABLE approvals ADD COLUMN deliverables_json TEXT CHECK (deliverables_json IS NULL OR json_valid(deliverables_json));

CREATE TRIGGER approval_deliverables_immutable
BEFORE UPDATE OF deliverables_json ON approvals
WHEN OLD.deliverables_json IS NOT NEW.deliverables_json
BEGIN
  SELECT RAISE(ABORT, 'approval_deliverables_immutable');
END;

CREATE TRIGGER request_delivery_requires_completed_tasks
BEFORE UPDATE OF status ON requests
WHEN NEW.status = 'delivered' AND OLD.status <> 'delivered'
AND EXISTS (SELECT 1 FROM specialist_tasks t
  WHERE t.organization_id=NEW.organization_id AND t.request_id=NEW.id AND t.status<>'done')
BEGIN
  SELECT RAISE(ABORT, 'delivery_requires_completed_tasks');
END;

CREATE TRIGGER request_delivery_releases_lane
AFTER UPDATE OF status ON requests
WHEN NEW.status = 'delivered' AND OLD.status <> 'delivered'
BEGIN
  UPDATE lane_allocations SET released_at=strftime('%Y-%m-%dT%H:%M:%fZ','now'),
    released_by=NEW.updated_by, release_reason='Request delivered'
  WHERE organization_id=NEW.organization_id AND request_id=NEW.id AND released_at IS NULL;
END;

CREATE TRIGGER request_client_review_requires_delivery
BEFORE UPDATE OF status ON requests
WHEN NEW.status = 'client_review' AND OLD.status <> 'client_review'
AND NOT EXISTS (
  SELECT 1 FROM approvals a WHERE a.organization_id = NEW.organization_id
    AND a.request_id = NEW.id AND a.approval_kind = 'deliverable'
    AND a.state = 'pending' AND a.submitted_version = NEW.version
    AND a.deliverables_json IS NOT NULL AND json_array_length(a.deliverables_json) > 0
)
BEGIN
  SELECT RAISE(ABORT, 'delivery_package_required');
END;
