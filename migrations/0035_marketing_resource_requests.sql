CREATE TABLE marketing_resource_requests (
  id TEXT PRIMARY KEY,
  lead_id TEXT NOT NULL REFERENCES marketing_leads(id) ON DELETE CASCADE,
  resource_slug TEXT NOT NULL,
  resource_name TEXT NOT NULL,
  source TEXT NOT NULL,
  delivery_status TEXT NOT NULL DEFAULT 'pending' CHECK (delivery_status IN ('pending','sent','failed')),
  delivery_message_id TEXT,
  requested_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE INDEX marketing_resource_requests_by_date ON marketing_resource_requests(requested_at DESC);
CREATE INDEX marketing_resource_requests_by_lead ON marketing_resource_requests(lead_id, requested_at DESC);

INSERT INTO marketing_resource_requests
  (id, lead_id, resource_slug, resource_name, source, delivery_status, delivery_message_id, requested_at)
SELECT id, id, 'saas-website-launch-checklist', 'SaaS Website Launch Checklist', latest_source,
  resource_delivery_status, last_delivery_message_id, resource_requested_at
FROM marketing_leads;
