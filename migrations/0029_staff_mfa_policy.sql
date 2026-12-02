CREATE TABLE staff_mfa_policy (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  enabled INTEGER NOT NULL CHECK (enabled IN (0, 1)),
  version INTEGER NOT NULL DEFAULT 1
);

INSERT INTO staff_mfa_policy (id, enabled) VALUES (1, 1);

CREATE TRIGGER staff_mfa_policy_changed
AFTER UPDATE OF enabled ON staff_mfa_policy
WHEN OLD.enabled <> NEW.enabled
BEGIN
  DELETE FROM staff_mfa WHERE verified_at IS NULL;
  UPDATE auth_sessions SET revoked_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')
  WHERE NEW.enabled=1 AND revoked_at IS NULL AND user_id IN (
    SELECT user_id FROM staff_mfa WHERE verified_at IS NOT NULL
  );
END;
