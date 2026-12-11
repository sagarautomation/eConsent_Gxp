-- PostgreSQL 15+ GxP / 21 CFR Part 11 Primary Schema & Immutability Triggers
-- Companion reference migration matching the SQLite portable schema in src/server/db/triggers.ts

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
  is_locked BOOLEAN NOT NULL DEFAULT FALSE,
  locked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  ip_address TEXT,
  user_agent TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_activity_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  revoked_at TIMESTAMPTZ,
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
  quiz_questions_json JSONB NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('DRAFT', 'ACTIVE', 'SUPERSEDED')),
  content_hash TEXT NOT NULL,
  reconsent_required_on_approval BOOLEAN NOT NULL DEFAULT FALSE,
  reason_for_change TEXT,
  created_by_user_id TEXT NOT NULL REFERENCES users(id),
  approved_by_user_id TEXT REFERENCES users(id),
  approved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(protocol_code, version)
);

CREATE TABLE IF NOT EXISTS consent_records (
  id TEXT PRIMARY KEY,
  protocol_code TEXT NOT NULL,
  subject_user_id TEXT NOT NULL REFERENCES users(id),
  icf_version_id TEXT NOT NULL REFERENCES icf_versions(id),
  status TEXT NOT NULL CHECK (status IN ('ASSIGNED', 'QUIZ_PASSED', 'PENDING_COUNTERSIGNATURE', 'CONSENTED', 'RECONSENT_REQUIRED', 'WITHDRAWN')),
  assigned_by_user_id TEXT NOT NULL REFERENCES users(id),
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  scrolled_completed_at TIMESTAMPTZ,
  quiz_passed_at TIMESTAMPTZ,
  subject_signed_at TIMESTAMPTZ,
  subject_signature_meaning TEXT,
  subject_signature_manifest TEXT,
  subject_signature_hash TEXT,
  investigator_user_id TEXT REFERENCES users(id),
  investigator_signed_at TIMESTAMPTZ,
  investigator_signature_meaning TEXT,
  investigator_signature_manifest TEXT,
  investigator_signature_hash TEXT,
  reconsent_required BOOLEAN NOT NULL DEFAULT FALSE,
  reason_for_change TEXT,
  supersedes_consent_id TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS quiz_attempts (
  id TEXT PRIMARY KEY,
  consent_record_id TEXT NOT NULL REFERENCES consent_records(id),
  subject_user_id TEXT NOT NULL REFERENCES users(id),
  attempt_number INTEGER NOT NULL,
  answers_json JSONB NOT NULL,
  score INTEGER NOT NULL,
  total_questions INTEGER NOT NULL,
  passed BOOLEAN NOT NULL,
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS audit_logs (
  seq BIGSERIAL PRIMARY KEY,
  event_id TEXT NOT NULL UNIQUE,
  timestamp_utc TIMESTAMPTZ NOT NULL,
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

CREATE OR REPLACE FUNCTION prevent_audit_log_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'GxP Violation: audit_logs is append-only; % is prohibited', TG_OP;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_audit_logs_immutable ON audit_logs;
CREATE TRIGGER trg_audit_logs_immutable
BEFORE UPDATE OR DELETE ON audit_logs
FOR EACH ROW EXECUTE FUNCTION prevent_audit_log_mutation();

CREATE OR REPLACE FUNCTION prevent_signed_consent_mutation()
RETURNS TRIGGER AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'GxP Violation: DELETE on consent_records is prohibited';
  END IF;

  IF OLD.subject_signature_hash IS NOT NULL AND (
    NEW.subject_user_id IS DISTINCT FROM OLD.subject_user_id OR
    NEW.icf_version_id IS DISTINCT FROM OLD.icf_version_id OR
    NEW.subject_signature_hash IS DISTINCT FROM OLD.subject_signature_hash OR
    NEW.subject_signature_manifest IS DISTINCT FROM OLD.subject_signature_manifest OR
    NEW.subject_signed_at IS DISTINCT FROM OLD.subject_signed_at
  ) THEN
    RAISE EXCEPTION 'GxP Violation: Signed subject consent fields are immutable';
  END IF;

  IF OLD.investigator_signature_hash IS NOT NULL AND (
    NEW.investigator_signature_hash IS DISTINCT FROM OLD.investigator_signature_hash OR
    NEW.investigator_signature_manifest IS DISTINCT FROM OLD.investigator_signature_manifest OR
    NEW.status IN ('ASSIGNED', 'QUIZ_PASSED', 'PENDING_COUNTERSIGNATURE') OR
    (NEW.status IS DISTINCT FROM OLD.status AND COALESCE(NULLIF(BTRIM(NEW.reason_for_change), ''), '') = '')
  ) THEN
    RAISE EXCEPTION 'GxP Violation: Countersigned consent record is immutable';
  END IF;

  IF OLD.status = 'CONSENTED' AND NEW.status = 'CONSENTED' THEN
    RAISE EXCEPTION 'GxP Violation: Executed CONSENTED record cannot be modified';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_consent_records_immutable ON consent_records;
CREATE TRIGGER trg_consent_records_immutable
BEFORE UPDATE OR DELETE ON consent_records
FOR EACH ROW EXECUTE FUNCTION prevent_signed_consent_mutation();
