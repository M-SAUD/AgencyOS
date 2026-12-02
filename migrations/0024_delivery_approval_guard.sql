CREATE TRIGGER request_delivery_requires_client_approval
BEFORE UPDATE OF status ON requests
WHEN NEW.status='delivered' AND OLD.status<>'delivered'
AND (OLD.status<>'approved' OR NOT EXISTS (
  SELECT 1 FROM approvals a
  WHERE a.organization_id=OLD.organization_id AND a.request_id=OLD.id
    AND a.approval_kind='deliverable' AND a.state='approved'
    AND a.submitted_version=OLD.version-1
))
BEGIN
  SELECT RAISE(ABORT,'delivery_requires_client_approval');
END;
