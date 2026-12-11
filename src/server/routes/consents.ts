import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { Router } from 'express';
import {
  CONSENT_STATUSES,
  ICF_STATUSES,
  SIGNATURE_MEANINGS,
  USER_ROLES,
  type ConsentRecordDto,
  type QuizAttemptDto,
  type QuizQuestion,
  type QuizQuestionPublic,
} from '../../shared/types.ts';
import type { DbInstance } from '../db/index.ts';
import { authenticateRequest, type RawUserRow, requireRole } from '../middleware/auth.ts';
import { getClientIp, mapRawAuditRow } from '../services/audit.ts';
import { buildSignatureManifest, verifySignatureManifest } from '../services/crypto.ts';
import { generateConsentPdf } from '../services/pdf.ts';

interface RawConsentJoinRow {
  id: string;
  protocol_code: string;
  subject_user_id: string;
  subject_name: string;
  subject_username: string;
  subject_code: string | null;
  icf_version_id: string;
  icf_version: string;
  icf_title: string;
  icf_status: ConsentRecordDto['icfStatus'];
  icf_content_markdown: string;
  icf_content_hash: string;
  icf_quiz_questions_json: string;
  status: ConsentRecordDto['status'];
  assigned_by_user_id: string;
  assigned_by_name: string;
  assigned_at: string;
  scrolled_completed_at: string | null;
  quiz_passed_at: string | null;
  subject_signed_at: string | null;
  subject_signature_meaning: string | null;
  subject_signature_manifest: string | null;
  subject_signature_hash: string | null;
  investigator_user_id: string | null;
  investigator_name: string | null;
  investigator_signed_at: string | null;
  investigator_signature_meaning: string | null;
  investigator_signature_manifest: string | null;
  investigator_signature_hash: string | null;
  reconsent_required: number;
  reason_for_change: string | null;
  supersedes_consent_id: string | null;
  updated_at: string;
}

interface RawQuizAttemptRow {
  id: string;
  consent_record_id: string;
  attempt_number: number;
  score: number;
  total_questions: number;
  passed: number;
  submitted_at: string;
}

const SELECT_CONSENT_SQL = `
  SELECT
    cr.*,
    su.full_name AS subject_name,
    su.username AS subject_username,
    su.subject_code AS subject_code,
    au.full_name AS assigned_by_name,
    iu.full_name AS investigator_name,
    iv.version AS icf_version,
    iv.title AS icf_title,
    iv.status AS icf_status,
    iv.content_markdown AS icf_content_markdown,
    iv.content_hash AS icf_content_hash,
    iv.quiz_questions_json AS icf_quiz_questions_json
  FROM consent_records cr
  JOIN users su ON su.id = cr.subject_user_id
  JOIN users au ON au.id = cr.assigned_by_user_id
  LEFT JOIN users iu ON iu.id = cr.investigator_user_id
  JOIN icf_versions iv ON iv.id = cr.icf_version_id
`;

function mapQuizAttempt(row: RawQuizAttemptRow): QuizAttemptDto {
  return {
    id: row.id,
    consentRecordId: row.consent_record_id,
    attemptNumber: row.attempt_number,
    score: row.score,
    totalQuestions: row.total_questions,
    passed: row.passed === 1,
    submittedAt: row.submitted_at,
  };
}

function hydrateConsent(dbInst: DbInstance, row: RawConsentJoinRow): ConsentRecordDto {
  const attempts = dbInst.sqlite
    .prepare(
      'SELECT id, consent_record_id, attempt_number, score, total_questions, passed, submitted_at FROM quiz_attempts WHERE consent_record_id = ? ORDER BY attempt_number ASC'
    )
    .all(row.id) as RawQuizAttemptRow[];

  const fullQuestions = JSON.parse(row.icf_quiz_questions_json) as QuizQuestion[];
  const publicQuestions: QuizQuestionPublic[] = fullQuestions.map((q) => ({
    id: q.id,
    question: q.question,
    options: q.options,
  }));

  const subjectSignatureValid = verifySignatureManifest(
    row.subject_signature_manifest,
    row.subject_signature_hash,
    row.icf_content_hash
  );
  const investigatorSignatureValid = verifySignatureManifest(
    row.investigator_signature_manifest,
    row.investigator_signature_hash,
    row.icf_content_hash
  );

  return {
    id: row.id,
    protocolCode: row.protocol_code,
    subjectUserId: row.subject_user_id,
    subjectName: row.subject_name,
    subjectUsername: row.subject_username,
    subjectCode: row.subject_code ?? 'UNASSIGNED',
    icfVersionId: row.icf_version_id,
    icfVersion: row.icf_version,
    icfTitle: row.icf_title,
    icfStatus: row.icf_status,
    icfContentMarkdown: row.icf_content_markdown,
    icfContentHash: row.icf_content_hash,
    quizQuestions: publicQuestions,
    status: row.status,
    assignedByUserId: row.assigned_by_user_id,
    assignedByName: row.assigned_by_name,
    assignedAt: row.assigned_at,
    scrolledCompletedAt: row.scrolled_completed_at,
    quizPassedAt: row.quiz_passed_at,
    subjectSignedAt: row.subject_signed_at,
    subjectSignatureMeaning: row.subject_signature_meaning,
    subjectSignatureHash: row.subject_signature_hash,
    subjectSignatureManifest: row.subject_signature_manifest,
    investigatorUserId: row.investigator_user_id,
    investigatorName: row.investigator_name,
    investigatorSignedAt: row.investigator_signed_at,
    investigatorSignatureMeaning: row.investigator_signature_meaning,
    investigatorSignatureHash: row.investigator_signature_hash,
    investigatorSignatureManifest: row.investigator_signature_manifest,
    reconsentRequired: row.reconsent_required === 1,
    reasonForChange: row.reason_for_change,
    supersedesConsentId: row.supersedes_consent_id,
    updatedAt: row.updated_at,
    quizAttempts: attempts.map(mapQuizAttempt),
    verification: {
      subjectSignatureValid,
      investigatorSignatureValid,
      icfHashValid: true,
    },
  };
}

function verifyUserCredential(userRow: RawUserRow, credential: string): boolean {
  if (!credential) return false;
  return (
    bcrypt.compareSync(credential, userRow.pin_hash) ||
    bcrypt.compareSync(credential, userRow.password_hash)
  );
}

export function createConsentsRouter(dbInst: DbInstance, inactivityTimeoutMs: number): Router {
  const router = Router();
  const requireAuth = authenticateRequest(dbInst, inactivityTimeoutMs);

  router.get('/', requireAuth, (req, res) => {
    const auth = req.auth!;
    const rows =
      auth.user.role === USER_ROLES.SUBJECT
        ? (dbInst.sqlite
            .prepare(`${SELECT_CONSENT_SQL} WHERE cr.subject_user_id = ? ORDER BY cr.assigned_at DESC`)
            .all(auth.user.id) as RawConsentJoinRow[])
        : (dbInst.sqlite
            .prepare(`${SELECT_CONSENT_SQL} ORDER BY cr.assigned_at DESC`)
            .all() as RawConsentJoinRow[]);

    res.json({ consents: rows.map((r) => hydrateConsent(dbInst, r)) });
  });

  router.post(
    '/assign',
    requireAuth,
    requireRole(USER_ROLES.INVESTIGATOR),
    (req, res) => {
      const auth = req.auth!;
      const subjectUserId = typeof req.body?.subjectUserId === 'string' ? req.body.subjectUserId.trim() : '';
      const icfVersionIdInput = typeof req.body?.icfVersionId === 'string' ? req.body.icfVersionId.trim() : '';
      const supersedesConsentId =
        typeof req.body?.supersedesConsentId === 'string' && req.body.supersedesConsentId.trim()
          ? req.body.supersedesConsentId.trim()
          : null;
      const reasonForChange =
        typeof req.body?.reasonForChange === 'string' ? req.body.reasonForChange.trim() : '';

      if (!subjectUserId) {
        res.status(400).json({ error: 'subjectUserId is required', code: 'VALIDATION_ERROR' });
        return;
      }

      if (subjectUserId === auth.user.id) {
        res.status(403).json({
          error: 'Separation of duties violation: Investigator cannot assign a consent to themselves.',
          code: 'SEPARATION_OF_DUTIES',
        });
        return;
      }

      const subjectRow = dbInst.sqlite
        .prepare('SELECT * FROM users WHERE id = ?')
        .get(subjectUserId) as RawUserRow | undefined;

      if (!subjectRow || subjectRow.role !== USER_ROLES.SUBJECT) {
        res.status(400).json({
          error: 'Selected user is not a valid Trial Subject account.',
          code: 'INVALID_SUBJECT',
        });
        return;
      }

      const icfRow = icfVersionIdInput
        ? (dbInst.sqlite
            .prepare('SELECT * FROM icf_versions WHERE id = ?')
            .get(icfVersionIdInput) as
            | { id: string; protocol_code: string; version: string; status: string }
            | undefined)
        : (dbInst.sqlite
            .prepare('SELECT * FROM icf_versions WHERE status = ? ORDER BY approved_at DESC LIMIT 1')
            .get(ICF_STATUSES.ACTIVE) as
            | { id: string; protocol_code: string; version: string; status: string }
            | undefined);

      if (!icfRow) {
        res.status(404).json({ error: 'No ICF version found', code: 'ICF_NOT_FOUND' });
        return;
      }

      if (icfRow.status !== ICF_STATUSES.ACTIVE) {
        res.status(400).json({
          error: `Only Approved/Active ICF versions can be assigned to subjects (selected version is ${icfRow.status}).`,
          code: 'ICF_NOT_ACTIVE',
        });
        return;
      }

      const existingSameVersion = dbInst.sqlite
        .prepare(
          `SELECT id FROM consent_records
           WHERE subject_user_id = ? AND icf_version_id = ? AND status != 'WITHDRAWN'`
        )
        .get(subjectUserId, icfRow.id) as { id: string } | undefined;

      if (existingSameVersion) {
        res.status(409).json({
          error: `Subject already has an active consent record for ICF ${icfRow.version}.`,
          code: 'DUPLICATE_ASSIGNMENT',
        });
        return;
      }

      const id = `consent-${crypto.randomUUID()}`;
      const nowIso = new Date().toISOString();

      dbInst.sqlite
        .prepare(
          `INSERT INTO consent_records (
            id, protocol_code, subject_user_id, icf_version_id, status,
            assigned_by_user_id, assigned_at, reconsent_required, reason_for_change,
            supersedes_consent_id, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`
        )
        .run(
          id,
          icfRow.protocol_code,
          subjectUserId,
          icfRow.id,
          CONSENT_STATUSES.ASSIGNED,
          auth.user.id,
          nowIso,
          reasonForChange || (supersedesConsentId ? `Re-consent assigned for ${icfRow.version}` : `Assigned ICF ${icfRow.version}`),
          supersedesConsentId,
          nowIso
        );

      req.recordAudit?.({
        entityType: 'CONSENT_RECORD',
        entityId: id,
        subjectId: subjectRow.subject_code,
        action: 'ICF_ASSIGNED',
        newValue: {
          protocolCode: icfRow.protocol_code,
          icfVersion: icfRow.version,
          subjectCode: subjectRow.subject_code,
          status: CONSENT_STATUSES.ASSIGNED,
          supersedesConsentId,
        },
        reasonForChange: reasonForChange || null,
      });

      const created = dbInst.sqlite
        .prepare(`${SELECT_CONSENT_SQL} WHERE cr.id = ?`)
        .get(id) as RawConsentJoinRow;

      res.status(201).json({ consent: hydrateConsent(dbInst, created) });
    }
  );

  router.get('/:id', requireAuth, (req, res) => {
    const auth = req.auth!;
    const row = dbInst.sqlite
      .prepare(`${SELECT_CONSENT_SQL} WHERE cr.id = ?`)
      .get(req.params.id) as RawConsentJoinRow | undefined;

    if (!row) {
      res.status(404).json({ error: 'Consent record not found', code: 'NOT_FOUND' });
      return;
    }

    if (auth.user.role === USER_ROLES.SUBJECT && row.subject_user_id !== auth.user.id) {
      res.status(403).json({
        error: 'Forbidden: Trial Subjects can only access their own consent records.',
        code: 'OWNERSHIP_FORBIDDEN',
      });
      return;
    }

    const auditRows = dbInst.sqlite
      .prepare('SELECT * FROM audit_logs WHERE entity_id = ? ORDER BY seq DESC')
      .all(row.id) as Parameters<typeof mapRawAuditRow>[0][];

    res.json({
      consent: hydrateConsent(dbInst, row),
      auditTrail: auditRows.map(mapRawAuditRow),
    });
  });

  router.post(
    '/:id/scroll-complete',
    requireAuth,
    requireRole(USER_ROLES.SUBJECT),
    (req, res) => {
      const auth = req.auth!;
      const row = dbInst.sqlite
        .prepare(`${SELECT_CONSENT_SQL} WHERE cr.id = ?`)
        .get(req.params.id) as RawConsentJoinRow | undefined;

      if (!row) {
        res.status(404).json({ error: 'Consent record not found', code: 'NOT_FOUND' });
        return;
      }

      if (row.subject_user_id !== auth.user.id) {
        res.status(403).json({
          error: 'Forbidden: you can only review your own assigned consent.',
          code: 'OWNERSHIP_FORBIDDEN',
        });
        return;
      }

      if (row.status !== CONSENT_STATUSES.ASSIGNED && row.status !== CONSENT_STATUSES.QUIZ_PASSED) {
        res.status(409).json({
          error: `Cannot record scroll completion in status ${row.status}.`,
          code: 'INVALID_STATUS',
        });
        return;
      }

      const nowIso = new Date().toISOString();
      if (!row.scrolled_completed_at) {
        dbInst.sqlite
          .prepare('UPDATE consent_records SET scrolled_completed_at = ?, updated_at = ? WHERE id = ?')
          .run(nowIso, nowIso, row.id);

        req.recordAudit?.({
          entityType: 'CONSENT_RECORD',
          entityId: row.id,
          subjectId: row.subject_code,
          action: 'ICF_SCROLL_COMPLETED',
          newValue: { scrolledCompletedAt: nowIso, icfVersion: row.icf_version },
        });
      } else {
        res.locals.auditRecorded = true;
      }

      const updated = dbInst.sqlite
        .prepare(`${SELECT_CONSENT_SQL} WHERE cr.id = ?`)
        .get(row.id) as RawConsentJoinRow;

      res.json({ consent: hydrateConsent(dbInst, updated) });
    }
  );

  router.post(
    '/:id/quiz-attempt',
    requireAuth,
    requireRole(USER_ROLES.SUBJECT),
    (req, res) => {
      const auth = req.auth!;
      const row = dbInst.sqlite
        .prepare(`${SELECT_CONSENT_SQL} WHERE cr.id = ?`)
        .get(req.params.id) as RawConsentJoinRow | undefined;

      if (!row) {
        res.status(404).json({ error: 'Consent record not found', code: 'NOT_FOUND' });
        return;
      }

      if (row.subject_user_id !== auth.user.id) {
        res.status(403).json({
          error: 'Forbidden: you can only submit comprehension checks for your own consent.',
          code: 'OWNERSHIP_FORBIDDEN',
        });
        return;
      }

      if (!row.scrolled_completed_at) {
        res.status(400).json({
          error: 'You must scroll through the complete Informed Consent Form before taking the comprehension check.',
          code: 'SCROLL_REQUIRED',
        });
        return;
      }

      if (row.status !== CONSENT_STATUSES.ASSIGNED && row.status !== CONSENT_STATUSES.QUIZ_PASSED) {
        res.status(409).json({
          error: `Comprehension check cannot be modified in status ${row.status}.`,
          code: 'INVALID_STATUS',
        });
        return;
      }

      const questions = JSON.parse(row.icf_quiz_questions_json) as QuizQuestion[];
      const answers = req.body?.answers;

      if (!Array.isArray(answers) || answers.length !== questions.length) {
        res.status(400).json({
          error: `All ${questions.length} comprehension questions must be answered.`,
          code: 'VALIDATION_ERROR',
        });
        return;
      }

      let score = 0;
      for (let i = 0; i < questions.length; i += 1) {
        if (answers[i] === questions[i].correctIndex) {
          score += 1;
        }
      }
      const passed = score === questions.length;

      const countRow = dbInst.sqlite
        .prepare('SELECT COUNT(*) AS cnt FROM quiz_attempts WHERE consent_record_id = ?')
        .get(row.id) as { cnt: number };
      const attemptNumber = countRow.cnt + 1;
      const attemptId = `quiz-${crypto.randomUUID()}`;
      const nowIso = new Date().toISOString();

      dbInst.sqlite
        .prepare(
          `INSERT INTO quiz_attempts (
            id, consent_record_id, subject_user_id, attempt_number,
            answers_json, score, total_questions, passed, submitted_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          attemptId,
          row.id,
          auth.user.id,
          attemptNumber,
          JSON.stringify(answers),
          score,
          questions.length,
          passed ? 1 : 0,
          nowIso
        );

      if (passed) {
        dbInst.sqlite
          .prepare(
            'UPDATE consent_records SET quiz_passed_at = ?, status = ?, updated_at = ? WHERE id = ?'
          )
          .run(nowIso, CONSENT_STATUSES.QUIZ_PASSED, nowIso, row.id);
      }

      req.recordAudit?.({
        entityType: 'CONSENT_RECORD',
        entityId: row.id,
        subjectId: row.subject_code,
        action: passed ? 'QUIZ_ATTEMPT_PASSED' : 'QUIZ_ATTEMPT_FAILED',
        oldValue: { status: row.status },
        newValue: {
          attemptNumber,
          score,
          totalQuestions: questions.length,
          passed,
          status: passed ? CONSENT_STATUSES.QUIZ_PASSED : row.status,
        },
      });

      const updated = dbInst.sqlite
        .prepare(`${SELECT_CONSENT_SQL} WHERE cr.id = ?`)
        .get(row.id) as RawConsentJoinRow;

      res.json({
        passed,
        score,
        totalQuestions: questions.length,
        attemptNumber,
        consent: hydrateConsent(dbInst, updated),
      });
    }
  );

  router.post(
    '/:id/sign',
    requireAuth,
    requireRole(USER_ROLES.SUBJECT),
    (req, res) => {
      const auth = req.auth!;
      const row = dbInst.sqlite
        .prepare(`${SELECT_CONSENT_SQL} WHERE cr.id = ?`)
        .get(req.params.id) as RawConsentJoinRow | undefined;

      if (!row) {
        res.status(404).json({ error: 'Consent record not found', code: 'NOT_FOUND' });
        return;
      }

      if (row.subject_user_id !== auth.user.id) {
        res.status(403).json({
          error: 'Forbidden: subjects can only execute e-signatures on their own consent record.',
          code: 'OWNERSHIP_FORBIDDEN',
        });
        return;
      }

      if (!row.scrolled_completed_at || !row.quiz_passed_at || row.status !== CONSENT_STATUSES.QUIZ_PASSED) {
        res.status(400).json({
          error: 'Full ICF scroll review and 100% comprehension check pass are required prior to signing.',
          code: 'PREREQUISITES_NOT_MET',
        });
        return;
      }

      const credential = typeof req.body?.credential === 'string' ? req.body.credential : '';
      const signatureMeaning =
        typeof req.body?.signatureMeaning === 'string' ? req.body.signatureMeaning.trim() : '';

      if (signatureMeaning !== SIGNATURE_MEANINGS.SUBJECT) {
        res.status(400).json({
          error: `Signature meaning must exactly match "${SIGNATURE_MEANINGS.SUBJECT}".`,
          code: 'INVALID_SIGNATURE_MEANING',
        });
        return;
      }

      const userRow = dbInst.sqlite
        .prepare('SELECT * FROM users WHERE id = ?')
        .get(auth.user.id) as RawUserRow;

      if (!verifyUserCredential(userRow, credential)) {
        req.recordAudit?.({
          entityType: 'CONSENT_RECORD',
          entityId: row.id,
          subjectId: row.subject_code,
          action: 'ESIGN_AUTH_FAILED',
          newValue: { role: USER_ROLES.SUBJECT },
        });
        res.status(401).json({
          error: 'Re-authentication failed: invalid password or signing PIN.',
          code: 'INVALID_ESIGN_CREDENTIAL',
        });
        return;
      }

      const nowIso = new Date().toISOString();
      const ipAddress = getClientIp(req);
      const { manifestJson, manifestHash } = buildSignatureManifest({
        consentRecordId: row.id,
        userId: auth.user.id,
        fullName: auth.user.fullName,
        role: USER_ROLES.SUBJECT,
        timestampUtc: nowIso,
        sessionId: auth.sessionId,
        ipAddress,
        icfVersionId: row.icf_version_id,
        icfVersion: row.icf_version,
        icfVersionHash: row.icf_content_hash,
        signatureMeaning,
      });

      dbInst.sqlite
        .prepare(
          `UPDATE consent_records
           SET status = ?, subject_signed_at = ?, subject_signature_meaning = ?,
               subject_signature_manifest = ?, subject_signature_hash = ?, updated_at = ?
           WHERE id = ?`
        )
        .run(
          CONSENT_STATUSES.PENDING_COUNTERSIGNATURE,
          nowIso,
          signatureMeaning,
          manifestJson,
          manifestHash,
          nowIso,
          row.id
        );

      req.recordAudit?.({
        entityType: 'CONSENT_RECORD',
        entityId: row.id,
        subjectId: row.subject_code,
        action: 'SUBJECT_CONSENT_SIGNED',
        oldValue: { status: row.status },
        newValue: {
          status: CONSENT_STATUSES.PENDING_COUNTERSIGNATURE,
          subjectSignedAt: nowIso,
          subjectSignatureHash: manifestHash,
          icfVersionHash: row.icf_content_hash,
        },
      });

      const updated = dbInst.sqlite
        .prepare(`${SELECT_CONSENT_SQL} WHERE cr.id = ?`)
        .get(row.id) as RawConsentJoinRow;

      res.json({ consent: hydrateConsent(dbInst, updated) });
    }
  );

  router.post(
    '/:id/countersign',
    requireAuth,
    requireRole(USER_ROLES.INVESTIGATOR),
    (req, res) => {
      const auth = req.auth!;
      const row = dbInst.sqlite
        .prepare(`${SELECT_CONSENT_SQL} WHERE cr.id = ?`)
        .get(req.params.id) as RawConsentJoinRow | undefined;

      if (!row) {
        res.status(404).json({ error: 'Consent record not found', code: 'NOT_FOUND' });
        return;
      }

      if (row.subject_user_id === auth.user.id) {
        res.status(403).json({
          error: 'Separation of duties violation: a user cannot sign and countersign the same consent record.',
          code: 'SEPARATION_OF_DUTIES',
        });
        return;
      }

      if (row.status !== CONSENT_STATUSES.PENDING_COUNTERSIGNATURE || !row.subject_signature_hash) {
        res.status(409).json({
          error: `Record must be in PENDING_COUNTERSIGNATURE status with a valid subject signature (current: ${row.status}).`,
          code: 'INVALID_STATUS',
        });
        return;
      }

      const credential = typeof req.body?.credential === 'string' ? req.body.credential : '';
      const signatureMeaning =
        typeof req.body?.signatureMeaning === 'string' ? req.body.signatureMeaning.trim() : '';

      if (signatureMeaning !== SIGNATURE_MEANINGS.INVESTIGATOR) {
        res.status(400).json({
          error: `Signature meaning must exactly match "${SIGNATURE_MEANINGS.INVESTIGATOR}".`,
          code: 'INVALID_SIGNATURE_MEANING',
        });
        return;
      }

      const userRow = dbInst.sqlite
        .prepare('SELECT * FROM users WHERE id = ?')
        .get(auth.user.id) as RawUserRow;

      if (!verifyUserCredential(userRow, credential)) {
        req.recordAudit?.({
          entityType: 'CONSENT_RECORD',
          entityId: row.id,
          subjectId: row.subject_code,
          action: 'ESIGN_AUTH_FAILED',
          newValue: { role: USER_ROLES.INVESTIGATOR },
        });
        res.status(401).json({
          error: 'Re-authentication failed: invalid password or signing PIN.',
          code: 'INVALID_ESIGN_CREDENTIAL',
        });
        return;
      }

      const nowIso = new Date().toISOString();
      const ipAddress = getClientIp(req);
      const { manifestJson, manifestHash } = buildSignatureManifest({
        consentRecordId: row.id,
        userId: auth.user.id,
        fullName: auth.user.fullName,
        role: USER_ROLES.INVESTIGATOR,
        timestampUtc: nowIso,
        sessionId: auth.sessionId,
        ipAddress,
        icfVersionId: row.icf_version_id,
        icfVersion: row.icf_version,
        icfVersionHash: row.icf_content_hash,
        signatureMeaning,
      });

      dbInst.sqlite
        .prepare(
          `UPDATE consent_records
           SET status = ?, investigator_user_id = ?, investigator_signed_at = ?,
               investigator_signature_meaning = ?, investigator_signature_manifest = ?,
               investigator_signature_hash = ?, updated_at = ?
           WHERE id = ?`
        )
        .run(
          CONSENT_STATUSES.CONSENTED,
          auth.user.id,
          nowIso,
          signatureMeaning,
          manifestJson,
          manifestHash,
          nowIso,
          row.id
        );

      req.recordAudit?.({
        entityType: 'CONSENT_RECORD',
        entityId: row.id,
        subjectId: row.subject_code,
        action: 'INVESTIGATOR_COUNTERSIGNED',
        oldValue: { status: row.status },
        newValue: {
          status: CONSENT_STATUSES.CONSENTED,
          investigatorSignedAt: nowIso,
          investigatorSignatureHash: manifestHash,
        },
      });

      const updated = dbInst.sqlite
        .prepare(`${SELECT_CONSENT_SQL} WHERE cr.id = ?`)
        .get(row.id) as RawConsentJoinRow;

      res.json({ consent: hydrateConsent(dbInst, updated) });
    }
  );

  router.post(
    '/:id/flag-reconsent',
    requireAuth,
    requireRole(USER_ROLES.INVESTIGATOR),
    (req, res) => {
      const reasonForChange =
        typeof req.body?.reasonForChange === 'string' ? req.body.reasonForChange.trim() : '';

      if (!reasonForChange) {
        res.status(400).json({
          error: 'reason_for_change is mandatory when flagging a subject for re-consent.',
          code: 'REASON_REQUIRED',
        });
        return;
      }

      const row = dbInst.sqlite
        .prepare(`${SELECT_CONSENT_SQL} WHERE cr.id = ?`)
        .get(req.params.id) as RawConsentJoinRow | undefined;

      if (!row) {
        res.status(404).json({ error: 'Consent record not found', code: 'NOT_FOUND' });
        return;
      }

      if (row.status === CONSENT_STATUSES.WITHDRAWN || row.status === CONSENT_STATUSES.RECONSENT_REQUIRED) {
        res.status(409).json({
          error: `Cannot flag re-consent from status ${row.status}.`,
          code: 'INVALID_STATUS',
        });
        return;
      }

      const nowIso = new Date().toISOString();
      dbInst.sqlite
        .prepare(
          'UPDATE consent_records SET status = ?, reconsent_required = 1, reason_for_change = ?, updated_at = ? WHERE id = ?'
        )
        .run(CONSENT_STATUSES.RECONSENT_REQUIRED, reasonForChange, nowIso, row.id);

      req.recordAudit?.({
        entityType: 'CONSENT_RECORD',
        entityId: row.id,
        subjectId: row.subject_code,
        action: 'RECONSENT_FLAGGED',
        oldValue: { status: row.status },
        newValue: { status: CONSENT_STATUSES.RECONSENT_REQUIRED },
        reasonForChange,
      });

      const updated = dbInst.sqlite
        .prepare(`${SELECT_CONSENT_SQL} WHERE cr.id = ?`)
        .get(row.id) as RawConsentJoinRow;

      res.json({ consent: hydrateConsent(dbInst, updated) });
    }
  );

  router.post(
    '/:id/withdraw',
    requireAuth,
    requireRole(USER_ROLES.SUBJECT, USER_ROLES.INVESTIGATOR),
    (req, res) => {
      const auth = req.auth!;
      const reasonForChange =
        typeof req.body?.reasonForChange === 'string' ? req.body.reasonForChange.trim() : '';

      if (!reasonForChange) {
        res.status(400).json({
          error: 'reason_for_change is mandatory when withdrawing consent.',
          code: 'REASON_REQUIRED',
        });
        return;
      }

      const row = dbInst.sqlite
        .prepare(`${SELECT_CONSENT_SQL} WHERE cr.id = ?`)
        .get(req.params.id) as RawConsentJoinRow | undefined;

      if (!row) {
        res.status(404).json({ error: 'Consent record not found', code: 'NOT_FOUND' });
        return;
      }

      if (auth.user.role === USER_ROLES.SUBJECT && row.subject_user_id !== auth.user.id) {
        res.status(403).json({
          error: 'Forbidden: subjects can only withdraw their own consent.',
          code: 'OWNERSHIP_FORBIDDEN',
        });
        return;
      }

      if (row.status === CONSENT_STATUSES.WITHDRAWN) {
        res.status(409).json({ error: 'Consent is already withdrawn.', code: 'ALREADY_WITHDRAWN' });
        return;
      }

      const nowIso = new Date().toISOString();
      dbInst.sqlite
        .prepare(
          'UPDATE consent_records SET status = ?, reason_for_change = ?, updated_at = ? WHERE id = ?'
        )
        .run(CONSENT_STATUSES.WITHDRAWN, reasonForChange, nowIso, row.id);

      req.recordAudit?.({
        entityType: 'CONSENT_RECORD',
        entityId: row.id,
        subjectId: row.subject_code,
        action: 'CONSENT_WITHDRAWN',
        oldValue: { status: row.status },
        newValue: { status: CONSENT_STATUSES.WITHDRAWN },
        reasonForChange,
      });

      const updated = dbInst.sqlite
        .prepare(`${SELECT_CONSENT_SQL} WHERE cr.id = ?`)
        .get(row.id) as RawConsentJoinRow;

      res.json({ consent: hydrateConsent(dbInst, updated) });
    }
  );

  router.get('/:id/pdf', requireAuth, async (req, res) => {
    const auth = req.auth!;
    const row = dbInst.sqlite
      .prepare(`${SELECT_CONSENT_SQL} WHERE cr.id = ?`)
      .get(req.params.id) as RawConsentJoinRow | undefined;

    if (!row) {
      res.status(404).json({ error: 'Consent record not found', code: 'NOT_FOUND' });
      return;
    }

    if (auth.user.role === USER_ROLES.SUBJECT && row.subject_user_id !== auth.user.id) {
      res.status(403).json({
        error: 'Forbidden: subjects can only export their own consent PDF.',
        code: 'OWNERSHIP_FORBIDDEN',
      });
      return;
    }

    const hydrated = hydrateConsent(dbInst, row);
    const auditRows = dbInst.sqlite
      .prepare('SELECT * FROM audit_logs WHERE entity_id = ? ORDER BY seq ASC')
      .all(row.id) as Parameters<typeof mapRawAuditRow>[0][];
    const auditTrail = auditRows.map(mapRawAuditRow);

    const exportEvt = req.recordAudit?.({
      entityType: 'CONSENT_RECORD',
      entityId: row.id,
      subjectId: row.subject_code,
      action: 'PDF_EXPORTED',
      newValue: {
        icfVersion: row.icf_version,
        consentStatus: row.status,
        exportedBy: auth.user.username,
      },
    });

    const trailWithExport = exportEvt ? [...auditTrail, exportEvt] : auditTrail;
    const pdfBytes = await generateConsentPdf(hydrated, trailWithExport);

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="eConsent_${hydrated.subjectCode}_${hydrated.icfVersion}.pdf"`
    );
    res.send(Buffer.from(pdfBytes));
  });

  return router;
}
