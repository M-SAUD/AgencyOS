ALTER TABLE agreements ADD COLUMN mutation_id TEXT;
ALTER TABLE channel_mappings ADD COLUMN created_at TEXT NOT NULL DEFAULT '';
UPDATE channel_mappings SET created_at=strftime('%Y-%m-%dT%H:%M:%fZ','now');
CREATE TRIGGER channel_mapping_timestamp AFTER INSERT ON channel_mappings BEGIN UPDATE channel_mappings SET created_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE organization_id=NEW.organization_id; END;
DROP TRIGGER lane_allocation_guard;
CREATE TRIGGER lane_allocation_guard BEFORE INSERT ON lane_allocations WHEN NOT EXISTS (
 SELECT 1 FROM requests r JOIN capacity_pools p ON p.id=COALESCE(NEW.capacity_pool_id,r.capacity_pool_id)
 JOIN organizations o ON o.id=r.organization_id
 WHERE r.id=NEW.request_id AND r.organization_id=NEW.organization_id AND r.status='queued'
 AND r.capacity_pool_id=p.id AND p.organization_id=r.organization_id AND p.state='active'
 AND (p.project_id IS NULL OR p.project_id=r.project_id) AND o.status NOT IN ('paused','closed')
 AND NEW.lane_number<=p.lanes AND (SELECT COUNT(*) FROM lane_allocations a JOIN capacity_pools old ON old.id=a.capacity_pool_id WHERE a.released_at IS NULL AND (a.capacity_pool_id=p.id OR (p.project_id IS NULL AND old.project_id IS NULL AND old.organization_id=p.organization_id)))<p.lanes
) BEGIN SELECT RAISE(ABORT,'lane_unavailable_or_policy_pending'); END;
