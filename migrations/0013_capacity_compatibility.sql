-- Older callers omit a pool. Resolve only a pool belonging to the request's
-- organization/project; uniqueness is still enforced after normalization.
CREATE TRIGGER requests_default_pool AFTER INSERT ON requests WHEN NEW.capacity_pool_id IS NULL
BEGIN
 UPDATE requests SET capacity_pool_id=(SELECT p.id FROM capacity_pools p WHERE p.organization_id=NEW.organization_id AND (p.project_id IS NULL OR p.project_id=NEW.project_id) ORDER BY p.project_id IS NULL,p.state='active' DESC LIMIT 1) WHERE id=NEW.id;
END;
DROP TRIGGER lane_allocation_guard;
CREATE TRIGGER lane_allocation_guard BEFORE INSERT ON lane_allocations WHEN NOT EXISTS (
 SELECT 1 FROM requests r JOIN capacity_pools p ON p.id=COALESCE(NEW.capacity_pool_id,r.capacity_pool_id)
 JOIN organizations o ON o.id=r.organization_id
 WHERE r.id=NEW.request_id AND r.organization_id=NEW.organization_id AND r.status='queued'
 AND r.capacity_pool_id=p.id AND p.organization_id=r.organization_id AND p.state='active'
 AND (p.project_id IS NULL OR p.project_id=r.project_id) AND o.status NOT IN ('paused','closed')
 AND NEW.lane_number<=p.lanes
 AND (SELECT COUNT(*) FROM lane_allocations a WHERE a.capacity_pool_id=p.id AND a.released_at IS NULL)<p.lanes
) BEGIN SELECT RAISE(ABORT,'lane_unavailable_or_policy_pending'); END;
CREATE TRIGGER allocations_default_pool AFTER INSERT ON lane_allocations WHEN NEW.capacity_pool_id IS NULL
BEGIN UPDATE lane_allocations SET capacity_pool_id=(SELECT capacity_pool_id FROM requests WHERE id=NEW.request_id AND organization_id=NEW.organization_id) WHERE id=NEW.id; END;
DROP TRIGGER requests_paused_insert_guard;
CREATE TRIGGER requests_paused_insert_guard BEFORE INSERT ON requests WHEN
 EXISTS(SELECT 1 FROM organizations WHERE id=NEW.organization_id AND status IN ('paused','closed'))
 OR (EXISTS(SELECT 1 FROM capacity_pools WHERE organization_id=NEW.organization_id AND state='paused') AND NOT EXISTS(SELECT 1 FROM capacity_pools WHERE organization_id=NEW.organization_id AND state='active' AND (project_id IS NULL OR project_id=NEW.project_id)))
BEGIN SELECT RAISE(ABORT,'organization_paused'); END;
DROP TRIGGER requests_paused_submit_guard;
CREATE TRIGGER requests_paused_submit_guard BEFORE UPDATE OF status ON requests WHEN NEW.status='submitted' AND OLD.status='draft' AND (
 EXISTS(SELECT 1 FROM organizations WHERE id=NEW.organization_id AND status IN ('paused','closed')) OR
 EXISTS(SELECT 1 FROM capacity_pools WHERE id=NEW.capacity_pool_id AND state='paused'))
BEGIN SELECT RAISE(ABORT,'organization_paused'); END;
CREATE TABLE invoice_adjustments (
 id TEXT PRIMARY KEY,invoice_id TEXT NOT NULL REFERENCES invoices(id),amount_minor INTEGER NOT NULL,
 reason TEXT NOT NULL,recorded_by TEXT NOT NULL REFERENCES app_users(id),created_at TEXT NOT NULL DEFAULT(strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
ALTER TABLE agreements ADD COLUMN billing_anchor_day INTEGER;
ALTER TABLE agreements ADD COLUMN renewal_notice_on TEXT;
