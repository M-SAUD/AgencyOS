INSERT OR IGNORE INTO agreements(id,organization_id,product_version_id,kind,name,terms_json,state,starts_on,reason,approved_at)
 SELECT 'legacy-'||e.organization_id,e.organization_id,'legacy-'||e.plan_id,'base',p.display_name,
 json_object('priceMinor',p.monthly_rate_cents,'currency',p.currency_code,'interval',COALESCE(e.billing_period,'monthly'),'lanes',p.included_lanes+e.extra_lanes,'services',json_array(),'legacy',1),
 CASE WHEN EXISTS(SELECT 1 FROM agreements a WHERE a.organization_id=e.organization_id AND a.kind='base' AND a.state IN ('active','paused')) THEN 'ended' ELSE CASE e.subscription_state WHEN 'active' THEN 'active' WHEN 'paused' THEN 'paused' WHEN 'ended' THEN 'ended' ELSE 'draft' END END,
 date('now'),'Migrated legacy capacity; confirm commercial terms',strftime('%Y-%m-%dT%H:%M:%fZ','now') FROM organization_entitlements e JOIN plan_catalog p ON p.id=e.plan_id;
UPDATE capacity_pools SET agreement_id=id WHERE agreement_id IS NULL AND EXISTS(SELECT 1 FROM agreements a WHERE a.id=capacity_pools.id);
DROP TRIGGER legacy_entitlement_pool_create;
CREATE TRIGGER legacy_entitlement_pool_create AFTER INSERT ON organization_entitlements WHEN NEW.plan_id IS NOT NULL
BEGIN
 INSERT OR IGNORE INTO agreements(id,organization_id,product_version_id,kind,name,terms_json,state,starts_on,reason,approved_at)
 SELECT 'legacy-'||NEW.organization_id,NEW.organization_id,'legacy-'||p.id,'base',p.display_name,
 json_object('priceMinor',p.monthly_rate_cents,'currency',p.currency_code,'interval',COALESCE(NEW.billing_period,'monthly'),'lanes',p.included_lanes+NEW.extra_lanes,'services',json_array(),'legacy',1),
 CASE NEW.subscription_state WHEN 'active' THEN 'active' WHEN 'paused' THEN 'paused' WHEN 'ended' THEN 'ended' ELSE 'draft' END,date('now'),'Legacy capacity imported',strftime('%Y-%m-%dT%H:%M:%fZ','now') FROM plan_catalog p WHERE p.id=NEW.plan_id;
 INSERT OR IGNORE INTO capacity_pools(id,organization_id,agreement_id,lanes,state,name)
 SELECT 'legacy-'||NEW.organization_id,NEW.organization_id,'legacy-'||NEW.organization_id,included_lanes+NEW.extra_lanes,CASE NEW.subscription_state WHEN 'active' THEN 'active' WHEN 'paused' THEN 'paused' ELSE 'ended' END,display_name FROM plan_catalog WHERE id=NEW.plan_id;
END;
