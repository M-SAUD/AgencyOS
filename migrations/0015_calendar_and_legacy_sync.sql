CREATE TRIGGER request_clock_pause AFTER UPDATE OF status ON requests
WHEN NEW.status IN ('client_review','needs_client_info','waiting_on_client','brief_ready') AND OLD.status NOT IN ('client_review','needs_client_info','waiting_on_client','brief_ready') AND NEW.clock_paused_at IS NULL
BEGIN UPDATE requests SET clock_paused_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=NEW.id; END;
DROP TRIGGER legacy_entitlement_pool;
CREATE TRIGGER legacy_entitlement_pool AFTER UPDATE ON organization_entitlements
BEGIN
 UPDATE capacity_pools SET lanes=COALESCE((SELECT included_lanes FROM plan_catalog WHERE id=NEW.plan_id),0)+NEW.extra_lanes,
 state=CASE NEW.subscription_state WHEN 'active' THEN 'active' WHEN 'paused' THEN 'paused' ELSE 'ended' END WHERE id='legacy-'||NEW.organization_id;
 UPDATE agreements SET state=CASE NEW.subscription_state WHEN 'active' THEN 'active' WHEN 'paused' THEN 'paused' WHEN 'ended' THEN 'ended' ELSE 'draft' END,
 terms_json=json_set(terms_json,'$.lanes',COALESCE((SELECT included_lanes FROM plan_catalog WHERE id=NEW.plan_id),0)+NEW.extra_lanes),version=version+1 WHERE id='legacy-'||NEW.organization_id;
END;
