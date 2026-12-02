ALTER TABLE file_versions ADD COLUMN malware_scan_skipped INTEGER NOT NULL DEFAULT 0
  CHECK(malware_scan_skipped IN (0,1));
ALTER TABLE onboarding_assets ADD COLUMN malware_scan_skipped INTEGER NOT NULL DEFAULT 0
  CHECK(malware_scan_skipped IN (0,1));
ALTER TABLE avatar_uploads ADD COLUMN malware_scan_skipped INTEGER NOT NULL DEFAULT 0
  CHECK(malware_scan_skipped IN (0,1));

-- Existing files that were waiting on a scanner are accepted under the studio's
-- explicit no-scanner policy. A separate flag prevents this from being mistaken
-- for a positive malware scan result.
UPDATE file_versions
SET scan_state='clean', malware_scan_skipped=1
WHERE scan_state IN ('pending_upload','pending_scan');
UPDATE onboarding_assets
SET scan_state='clean', malware_scan_skipped=1
WHERE scan_state='pending_scan';
UPDATE organization_branding SET active_logo_asset_id=pending_logo_asset_id,pending_logo_asset_id=NULL
WHERE pending_logo_asset_id IS NOT NULL;
UPDATE avatar_uploads
SET state='clean', malware_scan_skipped=1
WHERE state='pending';

UPDATE file_scan_jobs SET state='failed', last_error='scanner_disabled',
  updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')
WHERE state IN ('pending','queued','scanning');
UPDATE onboarding_file_scan_jobs SET state='failed', last_error='scanner_disabled',
  updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')
WHERE state IN ('pending','queued','scanning');
DELETE FROM integration_status WHERE provider_key='scanner';
