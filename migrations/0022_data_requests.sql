CREATE TABLE data_deletion_requests (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES app_users(id),
  state TEXT NOT NULL DEFAULT 'open' CHECK(state IN ('open','in_review','completed','declined')),
  created_at TEXT NOT NULL DEFAULT(strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT(strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  resolved_by TEXT REFERENCES app_users(id),
  resolution TEXT
);
CREATE UNIQUE INDEX data_deletion_one_open ON data_deletion_requests(user_id) WHERE state IN ('open','in_review');
