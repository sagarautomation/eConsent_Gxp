import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const users = sqliteTable('users', {
  id: text('id').primaryKey(),
  username: text('username').notNull().unique(),
  fullName: text('full_name').notNull(),
  role: text('role').notNull(),
  subjectCode: text('subject_code'),
  siteId: text('site_id'),
  passwordHash: text('password_hash').notNull(),
  pinHash: text('pin_hash').notNull(),
  failedLoginAttempts: integer('failed_login_attempts').notNull().default(0),
  isLocked: integer('is_locked').notNull().default(0),
  lockedAt: text('locked_at'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const sessions = sqliteTable('sessions', {
  id: text('id').primaryKey(),
  userId: text('user_id')
    .notNull()
    .references(() => users.id),
  ipAddress: text('ip_address'),
  userAgent: text('user_agent'),
  createdAt: text('created_at').notNull(),
  lastActivityAt: text('last_activity_at').notNull(),
  revokedAt: text('revoked_at'),
  revokeReason: text('revoke_reason'),
});

export const icfVersions = sqliteTable('icf_versions', {
  id: text('id').primaryKey(),
  protocolCode: text('protocol_code').notNull(),
  version: text('version').notNull(),
  majorVersion: integer('major_version').notNull(),
  minorVersion: integer('minor_version').notNull(),
  title: text('title').notNull(),
  contentMarkdown: text('content_markdown').notNull(),
  quizQuestionsJson: text('quiz_questions_json').notNull(),
  status: text('status').notNull(),
  contentHash: text('content_hash').notNull(),
  reconsentRequiredOnApproval: integer('reconsent_required_on_approval').notNull().default(0),
  reasonForChange: text('reason_for_change'),
  createdByUserId: text('created_by_user_id')
    .notNull()
    .references(() => users.id),
  approvedByUserId: text('approved_by_user_id').references(() => users.id),
  approvedAt: text('approved_at'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const consentRecords = sqliteTable('consent_records', {
  id: text('id').primaryKey(),
  protocolCode: text('protocol_code').notNull(),
  subjectUserId: text('subject_user_id')
    .notNull()
    .references(() => users.id),
  icfVersionId: text('icf_version_id')
    .notNull()
    .references(() => icfVersions.id),
  status: text('status').notNull(),
  assignedByUserId: text('assigned_by_user_id')
    .notNull()
    .references(() => users.id),
  assignedAt: text('assigned_at').notNull(),
  scrolledCompletedAt: text('scrolled_completed_at'),
  quizPassedAt: text('quiz_passed_at'),
  subjectSignedAt: text('subject_signed_at'),
  subjectSignatureMeaning: text('subject_signature_meaning'),
  subjectSignatureManifest: text('subject_signature_manifest'),
  subjectSignatureHash: text('subject_signature_hash'),
  investigatorUserId: text('investigator_user_id').references(() => users.id),
  investigatorSignedAt: text('investigator_signed_at'),
  investigatorSignatureMeaning: text('investigator_signature_meaning'),
  investigatorSignatureManifest: text('investigator_signature_manifest'),
  investigatorSignatureHash: text('investigator_signature_hash'),
  reconsentRequired: integer('reconsent_required').notNull().default(0),
  reasonForChange: text('reason_for_change'),
  supersedesConsentId: text('supersedes_consent_id'),
  updatedAt: text('updated_at').notNull(),
});

export const quizAttempts = sqliteTable('quiz_attempts', {
  id: text('id').primaryKey(),
  consentRecordId: text('consent_record_id')
    .notNull()
    .references(() => consentRecords.id),
  subjectUserId: text('subject_user_id')
    .notNull()
    .references(() => users.id),
  attemptNumber: integer('attempt_number').notNull(),
  answersJson: text('answers_json').notNull(),
  score: integer('score').notNull(),
  totalQuestions: integer('total_questions').notNull(),
  passed: integer('passed').notNull(),
  submittedAt: text('submitted_at').notNull(),
});

export const auditLogs = sqliteTable('audit_logs', {
  seq: integer('seq').primaryKey({ autoIncrement: true }),
  eventId: text('event_id').notNull().unique(),
  timestampUtc: text('timestamp_utc').notNull(),
  actorUserId: text('actor_user_id'),
  actorUsername: text('actor_username'),
  actorRole: text('actor_role'),
  entityType: text('entity_type').notNull(),
  entityId: text('entity_id').notNull(),
  subjectId: text('subject_id'),
  action: text('action').notNull(),
  oldValue: text('old_value'),
  newValue: text('new_value'),
  reasonForChange: text('reason_for_change'),
  ipAddress: text('ip_address'),
  sessionId: text('session_id'),
  prevHash: text('prev_hash').notNull(),
  rowHash: text('row_hash').notNull(),
});
