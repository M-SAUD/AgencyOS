CREATE TABLE IF NOT EXISTS marketing_leads (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL COLLATE NOCASE UNIQUE,
  first_source TEXT NOT NULL CHECK (first_source IN ('resource-page','website-conversion','technical-seo-foundation','crm-form-fill')),
  latest_source TEXT NOT NULL CHECK (latest_source IN ('resource-page','website-conversion','technical-seo-foundation','crm-form-fill')),
  resource_delivery_status TEXT NOT NULL DEFAULT 'pending' CHECK (resource_delivery_status IN ('pending','sent','failed')),
  marketing_status TEXT NOT NULL DEFAULT 'not_subscribed' CHECK (marketing_status IN ('not_subscribed','pending_confirmation','confirmation_failed','subscribed','unsubscribed','sync_error')),
  resource_requested_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  consent_requested_at TEXT,
  consent_confirmed_at TEXT,
  unsubscribed_at TEXT,
  brevo_contact_id TEXT,
  last_delivery_message_id TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS marketing_leads_by_status_created
  ON marketing_leads(marketing_status, created_at DESC);
CREATE INDEX IF NOT EXISTS marketing_leads_by_delivery_created
  ON marketing_leads(resource_delivery_status, created_at DESC);

CREATE TABLE IF NOT EXISTS marketing_consent_events (
  id TEXT PRIMARY KEY,
  lead_id TEXT NOT NULL REFERENCES marketing_leads(id) ON DELETE CASCADE,
  event TEXT NOT NULL CHECK (event IN ('requested','confirmed','unsubscribed')),
  source TEXT NOT NULL CHECK (source IN ('resource-page','website-conversion','technical-seo-foundation','crm-form-fill')),
  consent_text TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS marketing_consent_events_by_lead
  ON marketing_consent_events(lead_id, created_at DESC);

CREATE TABLE IF NOT EXISTS marketing_confirmation_tokens (
  id TEXT PRIMARY KEY,
  lead_id TEXT NOT NULL REFERENCES marketing_leads(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  processing_at TEXT,
  used_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS marketing_confirmation_tokens_by_lead
  ON marketing_confirmation_tokens(lead_id, created_at DESC);
