CREATE TABLE client_checklist_items (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  title TEXT NOT NULL CHECK(length(title) BETWEEN 2 AND 120),
  description TEXT NOT NULL DEFAULT '' CHECK(length(description) <= 500),
  completion_owner TEXT NOT NULL CHECK(completion_owner IN ('client','studio')),
  position INTEGER NOT NULL DEFAULT 0 CHECK(position >= 0),
  created_by TEXT REFERENCES app_users(id) ON DELETE SET NULL,
  studio_completed_at TEXT,
  studio_completed_by TEXT REFERENCES app_users(id) ON DELETE SET NULL,
  archived_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX client_checklist_by_org ON client_checklist_items(organization_id, archived_at, position);
CREATE UNIQUE INDEX client_checklist_active_title ON client_checklist_items(organization_id,title) WHERE archived_at IS NULL;

CREATE TABLE client_checklist_completions (
  item_id TEXT NOT NULL REFERENCES client_checklist_items(id) ON DELETE RESTRICT,
  user_id TEXT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  completed_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY(item_id, user_id)
);
CREATE INDEX client_checklist_completions_by_user ON client_checklist_completions(user_id, completed_at DESC);

CREATE TABLE organization_branding (
  organization_id TEXT PRIMARY KEY REFERENCES organizations(id) ON DELETE RESTRICT,
  active_logo_asset_id TEXT REFERENCES onboarding_assets(id) ON DELETE RESTRICT,
  pending_logo_asset_id TEXT REFERENCES onboarding_assets(id) ON DELETE RESTRICT,
  updated_by TEXT REFERENCES app_users(id) ON DELETE SET NULL,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

ALTER TABLE onboarding_assets ADD COLUMN asset_type TEXT NOT NULL DEFAULT 'onboarding'
  CHECK(asset_type IN ('onboarding','brand_logo'));
CREATE INDEX onboarding_assets_by_type ON onboarding_assets(organization_id,asset_type,created_at DESC);
