ALTER TABLE data_deletion_requests ADD COLUMN review_json TEXT
  CHECK (review_json IS NULL OR json_valid(review_json));

ALTER TABLE data_deletion_requests ADD COLUMN review_version INTEGER NOT NULL DEFAULT 0
  CHECK (review_version >= 0);
