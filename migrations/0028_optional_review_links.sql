ALTER TABLE approvals ADD COLUMN feedback_loom_url TEXT;

DROP TRIGGER request_client_review_requires_delivery;
CREATE TRIGGER request_client_review_requires_delivery
BEFORE UPDATE OF status ON requests
WHEN NEW.status = 'client_review' AND OLD.status <> 'client_review'
AND NOT EXISTS (
  SELECT 1 FROM approvals a WHERE a.organization_id = NEW.organization_id
    AND a.request_id = NEW.id AND a.approval_kind = 'deliverable'
    AND a.state = 'pending' AND a.submitted_version = NEW.version
    AND json_type(a.deliverables_json) = 'array'
)
BEGIN
  SELECT RAISE(ABORT, 'delivery_package_required');
END;
