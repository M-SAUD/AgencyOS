CREATE TABLE staff_mfa (
  user_id TEXT PRIMARY KEY REFERENCES app_users(id) ON DELETE CASCADE,
  generation TEXT NOT NULL,
  sealed_secret TEXT NOT NULL,
  enrollment_session TEXT NOT NULL,
  enrollment_expires_at TEXT NOT NULL,
  verified_at TEXT,
  last_step INTEGER NOT NULL DEFAULT -1
);

CREATE TABLE staff_mfa_recovery_codes (
  user_id TEXT NOT NULL REFERENCES staff_mfa(user_id) ON DELETE CASCADE,
  code_hash TEXT NOT NULL,
  PRIMARY KEY(user_id,code_hash)
);

CREATE TRIGGER staff_mfa_removed
AFTER DELETE ON staff_mfa
WHEN OLD.verified_at IS NOT NULL
BEGIN
  UPDATE auth_sessions SET revoked_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')
  WHERE user_id=OLD.user_id AND revoked_at IS NULL;
  INSERT INTO audit_events(id,actor_user_id,action,subject_type,subject_id)
  VALUES(lower(hex(randomblob(16))),OLD.user_id,'staff_mfa_disabled','user',OLD.user_id);
END;
