import type Database from 'better-sqlite3';

export const SQLITE_SCHEMA_AND_TRIGGERS = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('SPONSOR_ADMIN', 'INVESTIGATOR', 'SUBJECT')),
  subject_code TEXT,
  site_id TEXT,
  password_hash TEXT NOT NULL,
  pin_hash TEXT NOT NULL,
  failed_login_attempts INTEGER NOT NULL DEFAULT 0,
  is_locked INTEGER NOT NULL DEFAULT 0,
  locked_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  ip_address TEXT,
  user_agent TEXT,
  created_at TEXT NOT NULL,
  last_activity_at TEXT NOT NULL,
  revoked_at TEXT,
  revoke_reason TEXT
);

CREATE TABLE IF NOT EXISTS icf_versions (
  id TEXT PRIMARY KEY,
  protocol_code TEXT NOT NULL,
  version TEXT NOT NULL,
  major_version INTEGER NOT NULL,
  minor_version INTEGER NOT NULL,
  title TEXT NOT NULL,
  content_markdown TEXT NOT NULL,
  quiz_questions_json TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('DRAFT', 'ACTIVE', 'SUPERSEDED')),
  content_hash TEXT NOT NULL,
  reconsent_required_on_approval INTEGER NOT NULL DEFAULT 0,
  reason_for_change TEXT,
  created_by_user_id TEXT NOT NULL REFERENCES users(id),
  approved_by_user_id TEXT REFERENCES users(id),
  approved_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(protocol_code, version)
);

CREATE TABLE IF NOT EXISTS consent_records (
  id TEXT PRIMARY KEY,
  protocol_code TEXT NOT NULL,
  subject_user_id TEXT NOT NULL REFERENCES users(id),
  icf_version_id TEXT NOT NULL REFERENCES icf_versions(id),
  status TEXT NOT NULL CHECK (status IN ('ASSIGNED', 'QUIZ_PASSED', 'PENDING_COUNTERSIGNATURE', 'CONSENTED', 'RECONSENT_REQUIRED', 'WITHDRAWN')),
  assigned_by_user_id TEXT NOT NULL REFERENCES users(id),
  assigned_at TEXT NOT NULL,
  scrolled_completed_at TEXT,
  quiz_passed_at TEXT,
  subject_signed_at TEXT,
  subject_signature_meaning TEXT,
  subject_signature_manifest TEXT,
  subject_signature_hash TEXT,
  investigator_user_id TEXT REFERENCES users(id),
  investigator_signed_at TEXT,
  investigator_signature_meaning TEXT,
  investigator_signature_manifest TEXT,
  investigator_signature_hash TEXT,
  reconsent_required INTEGER NOT NULL DEFAULT 0,
  reason_for_change TEXT,
  supersedes_consent_id TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS quiz_attempts (
  id TEXT PRIMARY KEY,
  consent_record_id TEXT NOT NULL REFERENCES consent_records(id),
  subject_user_id TEXT NOT NULL REFERENCES users(id),
  attempt_number INTEGER NOT NULL,
  answers_json TEXT NOT NULL,
  score INTEGER NOT NULL,
  total_questions INTEGER NOT NULL,
  passed INTEGER NOT NULL,
  submitted_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_logs (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id TEXT NOT NULL UNIQUE,
  timestamp_utc TEXT NOT NULL,
  actor_user_id TEXT,
  actor_username TEXT,
  actor_role TEXT,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  subject_id TEXT,
  action TEXT NOT NULL,
  old_value TEXT,
  new_value TEXT,
  reason_for_change TEXT,
  ip_address TEXT,
  session_id TEXT,
  prev_hash TEXT NOT NULL,
  row_hash TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_subject_id ON audit_logs(subject_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_action ON audit_logs(action);
CREATE INDEX IF NOT EXISTS idx_audit_logs_entity ON audit_logs(entity_type, entity_id);
CREATE INDEX IF NOT EXISTS idx_consent_records_subject ON consent_records(subject_user_id);

-- GxP 21 CFR Part 11 Database-Level Immutability Triggers

CREATE TRIGGER IF NOT EXISTS trg_audit_logs_no_update
BEFORE UPDATE ON audit_logs
BEGIN
  SELECT RAISE(ABORT, 'GxP Violation: audit_logs is append-only; UPDATE is prohibited');
END;

CREATE TRIGGER IF NOT EXISTS trg_audit_logs_no_delete
BEFORE DELETE ON audit_logs
BEGIN
  SELECT RAISE(ABORT, 'GxP Violation: audit_logs is append-only; DELETE is prohibited');
END;

CREATE TRIGGER IF NOT EXISTS trg_consent_records_no_delete
BEFORE DELETE ON consent_records
BEGIN
  SELECT RAISE(ABORT, 'GxP Violation: DELETE on consent_records is prohibited; use status transitions');
END;

CREATE TRIGGER IF NOT EXISTS trg_consent_records_immutable_subject_sig
BEFORE UPDATE ON consent_records
WHEN OLD.subject_signature_hash IS NOT NULL AND (
  NEW.subject_user_id != OLD.subject_user_id OR
  NEW.icf_version_id != OLD.icf_version_id OR
  NEW.protocol_code != OLD.protocol_code OR
  IFNULL(NEW.subject_signature_hash, '') != OLD.subject_signature_hash OR
  IFNULL(NEW.subject_signature_manifest, '') != IFNULL(OLD.subject_signature_manifest, '') OR
  IFNULL(NEW.subject_signed_at, '') != IFNULL(OLD.subject_signed_at, '') OR
  IFNULL(NEW.subject_signature_meaning, '') != IFNULL(OLD.subject_signature_meaning, '')
)
BEGIN
  SELECT RAISE(ABORT, 'GxP Violation: Signed subject consent fields are immutable');
END;

CREATE TRIGGER IF NOT EXISTS trg_consent_records_immutable_investigator_sig
BEFORE UPDATE ON consent_records
WHEN OLD.investigator_signature_hash IS NOT NULL AND (
  IFNULL(NEW.investigator_user_id, '') != IFNULL(OLD.investigator_user_id, '') OR
  IFNULL(NEW.investigator_signature_hash, '') != OLD.investigator_signature_hash OR
  IFNULL(NEW.investigator_signature_manifest, '') != IFNULL(OLD.investigator_signature_manifest, '') OR
  IFNULL(NEW.investigator_signed_at, '') != IFNULL(OLD.investigator_signed_at, '') OR
  IFNULL(NEW.investigator_signature_meaning, '') != IFNULL(OLD.investigator_signature_meaning, '') OR
  NEW.status IN ('ASSIGNED', 'QUIZ_PASSED', 'PENDING_COUNTERSIGNATURE') OR
  (NEW.status != OLD.status AND (NEW.reason_for_change IS NULL OR length(trim(NEW.reason_for_change)) = 0))
)
BEGIN
  SELECT RAISE(ABORT, 'GxP Violation: Countersigned consent record is immutable');
END;

CREATE TRIGGER IF NOT EXISTS trg_consent_records_no_direct_consented_edit
BEFORE UPDATE ON consent_records
WHEN OLD.status = 'CONSENTED' AND NEW.status = 'CONSENTED'
BEGIN
  SELECT RAISE(ABORT, 'GxP Violation: Executed CONSENTED record cannot be modified');
END;

CREATE TRIGGER IF NOT EXISTS trg_icf_versions_no_delete
BEFORE DELETE ON icf_versions
BEGIN
  SELECT RAISE(ABORT, 'GxP Violation: DELETE on icf_versions is prohibited');
END;

CREATE TRIGGER IF NOT EXISTS trg_icf_versions_immutable_approved
BEFORE UPDATE ON icf_versions
WHEN OLD.status != 'DRAFT' AND (
  NEW.protocol_code != OLD.protocol_code OR
  NEW.version != OLD.version OR
  NEW.title != OLD.title OR
  NEW.content_markdown != OLD.content_markdown OR
  NEW.quiz_questions_json != OLD.quiz_questions_json OR
  NEW.content_hash != OLD.content_hash OR
  NEW.status = 'DRAFT'
)
BEGIN
  SELECT RAISE(ABORT, 'GxP Violation: Approved or Superseded ICF versions cannot be overwritten');
END;
`;

export function applySqliteSchemaAndTriggers(sqlite: Database.Database): void {
  sqlite.exec(SQLITE_SCHEMA_AND_TRIGGERS);
}
