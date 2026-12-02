ALTER TABLE app_users ADD COLUMN job_title TEXT NOT NULL DEFAULT '';
ALTER TABLE app_users ADD COLUMN avatar_key TEXT;
ALTER TABLE app_users ADD COLUMN tutorial_step INTEGER NOT NULL DEFAULT 0;
ALTER TABLE specialist_tasks ADD COLUMN version INTEGER NOT NULL DEFAULT 1;
CREATE TABLE company_settings (
  scope_id TEXT PRIMARY KEY,
  details_json TEXT NOT NULL DEFAULT '{}',
  version INTEGER NOT NULL DEFAULT 1,
  updated_by TEXT REFERENCES app_users(id),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
INSERT INTO company_settings(scope_id,details_json) VALUES ('studio','{"name":"Zellink Studio","timezone":"Asia/Colombo","weekdays":[1,2,3,4,5],"holidays":[]}');
CREATE TABLE products (
 id TEXT PRIMARY KEY, name TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('base','addon','one_off')),
 archived INTEGER NOT NULL DEFAULT 0 CHECK(archived IN (0,1)), created_by TEXT REFERENCES app_users(id),
 created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE product_versions (
 id TEXT PRIMARY KEY, product_id TEXT NOT NULL REFERENCES products(id), number INTEGER NOT NULL,
 terms_json TEXT NOT NULL, created_by TEXT REFERENCES app_users(id),
 created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), UNIQUE(product_id,number)
);
CREATE TRIGGER product_versions_immutable BEFORE UPDATE ON product_versions BEGIN SELECT RAISE(ABORT,'product_version_immutable'); END;
INSERT INTO products(id,name,kind) SELECT id,display_name,'base' FROM plan_catalog;
INSERT INTO product_versions(id,product_id,number,terms_json)
 SELECT 'legacy-'||id,id,1,json_object('description','Migrated plan. Confirm commercial terms before invoicing.','currency',currency_code,'priceMinor',monthly_rate_cents,'interval','monthly','lanes',included_lanes,'services',json_array(),'turnaroundDays',NULL,'durationMonths',NULL,'pricing','fixed','percentage',25) FROM plan_catalog;
CREATE TABLE agreements (
 id TEXT PRIMARY KEY, organization_id TEXT NOT NULL REFERENCES organizations(id),
 product_version_id TEXT NOT NULL REFERENCES product_versions(id), kind TEXT NOT NULL CHECK(kind IN ('base','addon','one_off')),
 parent_id TEXT REFERENCES agreements(id), project_id TEXT REFERENCES projects(id), name TEXT NOT NULL,
 terms_json TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'draft' CHECK(state IN ('draft','scheduled','active','paused','ended','cancelled')),
 starts_on TEXT NOT NULL, ends_on TEXT, next_bill_on TEXT, renewal TEXT NOT NULL DEFAULT 'end' CHECK(renewal IN ('end','auto')),
 pause_billing TEXT CHECK(pause_billing IN ('continue','stop')), resume_on TEXT,
 version INTEGER NOT NULL DEFAULT 1, reason TEXT NOT NULL, created_by TEXT REFERENCES app_users(id),
 created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE UNIQUE INDEX one_live_base_agreement ON agreements(organization_id) WHERE kind='base' AND state IN ('active','paused');
CREATE TABLE capacity_pools (
 id TEXT PRIMARY KEY, organization_id TEXT NOT NULL REFERENCES organizations(id), agreement_id TEXT REFERENCES agreements(id),
 project_id TEXT REFERENCES projects(id), lanes INTEGER NOT NULL CHECK(lanes>=0), state TEXT NOT NULL CHECK(state IN ('active','paused','ended')),
 name TEXT NOT NULL
);
INSERT INTO agreements(id,organization_id,product_version_id,kind,name,terms_json,state,starts_on,reason)
 SELECT 'legacy-'||e.organization_id,e.organization_id,'legacy-'||e.plan_id,'base',p.display_name,
 json_object('priceMinor',p.monthly_rate_cents,'currency',p.currency_code,'interval',COALESCE(e.billing_period,'monthly'),'lanes',p.included_lanes+e.extra_lanes,'services',json_array(),'legacy',1),
 CASE e.subscription_state WHEN 'active' THEN 'active' WHEN 'paused' THEN 'paused' WHEN 'ended' THEN 'ended' ELSE 'draft' END,
 date('now'),'Legacy migration; commercial terms need confirmation' FROM organization_entitlements e JOIN plan_catalog p ON p.id=e.plan_id;
INSERT INTO capacity_pools(id,organization_id,agreement_id,lanes,state,name)
 SELECT 'legacy-'||e.organization_id,e.organization_id,'legacy-'||e.organization_id,p.included_lanes+e.extra_lanes,
 CASE e.subscription_state WHEN 'active' THEN 'active' WHEN 'paused' THEN 'paused' ELSE 'ended' END,p.display_name
 FROM organization_entitlements e JOIN plan_catalog p ON p.id=e.plan_id;
ALTER TABLE requests ADD COLUMN capacity_pool_id TEXT REFERENCES capacity_pools(id);
ALTER TABLE requests ADD COLUMN target_at TEXT;
ALTER TABLE requests ADD COLUMN clock_paused_at TEXT;
UPDATE requests SET capacity_pool_id='legacy-'||organization_id WHERE EXISTS(SELECT 1 FROM capacity_pools p WHERE p.id='legacy-'||requests.organization_id);
ALTER TABLE lane_allocations ADD COLUMN capacity_pool_id TEXT REFERENCES capacity_pools(id);
UPDATE lane_allocations SET capacity_pool_id='legacy-'||organization_id WHERE EXISTS(SELECT 1 FROM capacity_pools p WHERE p.id='legacy-'||lane_allocations.organization_id);
DROP INDEX one_request_per_active_lane;
CREATE UNIQUE INDEX one_request_per_pool_lane ON lane_allocations(capacity_pool_id,lane_number) WHERE released_at IS NULL;
DROP TRIGGER lane_allocation_guard;
CREATE TRIGGER lane_allocation_guard BEFORE INSERT ON lane_allocations
WHEN NOT EXISTS (
 SELECT 1 FROM requests r JOIN capacity_pools p ON p.id=NEW.capacity_pool_id
 JOIN organizations o ON o.id=r.organization_id
 WHERE r.id=NEW.request_id AND r.organization_id=NEW.organization_id AND r.status='queued'
 AND r.capacity_pool_id=p.id AND p.organization_id=r.organization_id AND p.state='active'
 AND (p.project_id IS NULL OR p.project_id=r.project_id) AND o.status NOT IN ('paused','closed')
 AND NEW.lane_number<=p.lanes
 AND (SELECT COUNT(*) FROM lane_allocations a WHERE a.capacity_pool_id=p.id AND a.released_at IS NULL)<p.lanes
) BEGIN SELECT RAISE(ABORT,'lane_allocation_not_allowed'); END;
DROP TRIGGER entitlement_capacity_guard;
CREATE TRIGGER legacy_entitlement_pool AFTER UPDATE ON organization_entitlements
BEGIN
 UPDATE capacity_pools SET lanes=(SELECT included_lanes FROM plan_catalog WHERE id=NEW.plan_id)+NEW.extra_lanes,
 state=CASE NEW.subscription_state WHEN 'active' THEN 'active' WHEN 'paused' THEN 'paused' ELSE 'ended' END
 WHERE id='legacy-'||NEW.organization_id;
END;
CREATE TRIGGER legacy_entitlement_pool_create AFTER INSERT ON organization_entitlements
BEGIN
 INSERT OR IGNORE INTO capacity_pools(id,organization_id,lanes,state,name)
 SELECT 'legacy-'||NEW.organization_id,NEW.organization_id,included_lanes+NEW.extra_lanes,
 CASE NEW.subscription_state WHEN 'active' THEN 'active' WHEN 'paused' THEN 'paused' ELSE 'ended' END,display_name FROM plan_catalog WHERE id=NEW.plan_id;
END;
DROP TRIGGER requests_paused_insert_guard;
DROP TRIGGER requests_paused_submit_guard;
CREATE TRIGGER requests_paused_insert_guard BEFORE INSERT ON requests
WHEN EXISTS(SELECT 1 FROM organizations o WHERE o.id=NEW.organization_id AND o.status IN ('paused','closed'))
BEGIN SELECT RAISE(ABORT,'organization_paused'); END;
CREATE TRIGGER requests_paused_submit_guard BEFORE UPDATE OF status ON requests
WHEN NEW.status='submitted' AND OLD.status='draft' AND EXISTS(SELECT 1 FROM organizations o WHERE o.id=NEW.organization_id AND o.status IN ('paused','closed'))
BEGIN SELECT RAISE(ABORT,'organization_paused'); END;
CREATE TABLE invoice_sequences (year INTEGER PRIMARY KEY, number INTEGER NOT NULL);
CREATE TABLE invoices (
 id TEXT PRIMARY KEY, organization_id TEXT NOT NULL REFERENCES organizations(id), agreement_id TEXT REFERENCES agreements(id),
 source_key TEXT NOT NULL UNIQUE, number TEXT UNIQUE, state TEXT NOT NULL DEFAULT 'draft' CHECK(state IN ('draft','issued','void')),
 currency TEXT NOT NULL, lines_json TEXT NOT NULL, subtotal_minor INTEGER NOT NULL CHECK(subtotal_minor>=0),
 tax_bps INTEGER NOT NULL CHECK(tax_bps BETWEEN 0 AND 10000), total_minor INTEGER NOT NULL CHECK(total_minor>=0),
 due_on TEXT NOT NULL, issued_on TEXT, snapshot_json TEXT, version INTEGER NOT NULL DEFAULT 1,
 created_by TEXT REFERENCES app_users(id), created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TRIGGER issued_invoice_frozen BEFORE UPDATE OF lines_json,currency,subtotal_minor,tax_bps,total_minor,snapshot_json,due_on ON invoices
WHEN OLD.state<>'draft' BEGIN SELECT RAISE(ABORT,'issued_invoice_immutable'); END;
CREATE TABLE invoice_payments (
 id TEXT PRIMARY KEY, invoice_id TEXT NOT NULL REFERENCES invoices(id), amount_minor INTEGER NOT NULL CHECK(amount_minor>0),
 paid_on TEXT NOT NULL, reference TEXT NOT NULL, recorded_by TEXT NOT NULL REFERENCES app_users(id),
 idempotency_key TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TRIGGER invoice_no_overpayment BEFORE INSERT ON invoice_payments WHEN
 (SELECT state FROM invoices WHERE id=NEW.invoice_id)<>'issued' OR NEW.amount_minor+(SELECT COALESCE(SUM(amount_minor),0) FROM invoice_payments WHERE invoice_id=NEW.invoice_id)>(SELECT total_minor FROM invoices WHERE id=NEW.invoice_id)
BEGIN SELECT RAISE(ABORT,'invalid_payment_amount'); END;
CREATE TABLE agreement_milestones (
 id TEXT PRIMARY KEY, agreement_id TEXT NOT NULL REFERENCES agreements(id), name TEXT NOT NULL,
 amount_minor INTEGER NOT NULL CHECK(amount_minor>=0), due_on TEXT NOT NULL, required_to_start INTEGER NOT NULL DEFAULT 0,
 ready INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE change_orders (
 id TEXT PRIMARY KEY, agreement_id TEXT NOT NULL REFERENCES agreements(id), terms_json TEXT NOT NULL,
 reason TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','accepted','rejected')),
 decided_by TEXT REFERENCES app_users(id), decided_at TEXT, created_by TEXT NOT NULL REFERENCES app_users(id)
);
CREATE TABLE service_templates (id TEXT PRIMARY KEY,name TEXT NOT NULL,service TEXT NOT NULL,questions_json TEXT NOT NULL,tasks_json TEXT NOT NULL,default_specialist_id TEXT REFERENCES app_users(id));
CREATE TABLE channel_mappings (organization_id TEXT PRIMARY KEY REFERENCES organizations(id),client_channel TEXT NOT NULL DEFAULT '',internal_channel TEXT NOT NULL DEFAULT '',slack_url TEXT NOT NULL DEFAULT '');
CREATE TABLE account_tokens (id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES app_users(id),token_hash TEXT NOT NULL UNIQUE,purpose TEXT NOT NULL CHECK(purpose IN ('invite','reset')),expires_at TEXT NOT NULL,used_at TEXT);
CREATE TABLE avatar_uploads (id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES app_users(id),object_key TEXT NOT NULL,media_type TEXT NOT NULL,state TEXT NOT NULL CHECK(state IN ('pending','clean','failed')),created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')));
ALTER TABLE notification_outbox ADD COLUMN lease_until TEXT;
ALTER TABLE notification_outbox ADD COLUMN next_attempt_at TEXT;
ALTER TABLE notification_outbox ADD COLUMN provider_message_id TEXT;
CREATE INDEX agreements_billing ON agreements(state,next_bill_on);
