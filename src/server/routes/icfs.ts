import crypto from 'node:crypto';
import { Router } from 'express';
import {
  CONSENT_STATUSES,
  ICF_STATUSES,
  USER_ROLES,
  type IcfVersionDto,
  type QuizQuestion,
  parseSemver,
} from '../../shared/types.ts';
import type { DbInstance } from '../db/index.ts';
import { authenticateRequest, requireRole } from '../middleware/auth.ts';
import { appendAuditLog, getClientIp } from '../services/audit.ts';
import { computeIcfContentHash } from '../services/crypto.ts';

interface RawIcfRow {
  id: string;
  protocol_code: string;
  version: string;
  major_version: number;
  minor_version: number;
  title: string;
  content_markdown: string;
  quiz_questions_json: string;
  status: IcfVersionDto['status'];
  content_hash: string;
  reconsent_required_on_approval: number;
  reason_for_change: string | null;
  created_by_user_id: string;
  created_by_name: string;
  approved_by_user_id: string | null;
  approved_by_name: string | null;
  approved_at: string | null;
  created_at: string;
  updated_at: string;
}

function mapIcfRow(row: RawIcfRow): IcfVersionDto {
  return {
    id: row.id,
    protocolCode: row.protocol_code,
    version: row.version,
    majorVersion: row.major_version,
    minorVersion: row.minor_version,
    title: row.title,
    contentMarkdown: row.content_markdown,
    quizQuestions: JSON.parse(row.quiz_questions_json) as QuizQuestion[],
    status: row.status,
    contentHash: row.content_hash,
    reconsentRequiredOnApproval: row.reconsent_required_on_approval === 1,
    reasonForChange: row.reason_for_change,
    createdByUserId: row.created_by_user_id,
    createdByName: row.created_by_name,
    approvedByUserId: row.approved_by_user_id,
    approvedByName: row.approved_by_name,
    approvedAt: row.approved_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function validateQuizQuestions(input: unknown): QuizQuestion[] | null {
  if (!Array.isArray(input) || input.length !== 3) return null;
  const cleaned: QuizQuestion[] = [];
  for (let i = 0; i < input.length; i += 1) {
    const q = input[i] as Partial<QuizQuestion>;
    if (
      !q ||
      typeof q.question !== 'string' ||
      !q.question.trim() ||
      !Array.isArray(q.options) ||
      q.options.length < 2 ||
      q.options.some((opt) => typeof opt !== 'string' || !opt.trim()) ||
      typeof q.correctIndex !== 'number' ||
      !Number.isInteger(q.correctIndex) ||
      q.correctIndex < 0 ||
      q.correctIndex >= q.options.length
    ) {
      return null;
    }
    cleaned.push({
      id: typeof q.id === 'string' && q.id.trim() ? q.id.trim() : `q${i + 1}`,
      question: q.question.trim(),
      options: q.options.map((opt) => opt.trim()),
      correctIndex: q.correctIndex,
    });
  }
  return cleaned;
}

const SELECT_ICF_SQL = `
  SELECT iv.*,
    cu.full_name AS created_by_name,
    au.full_name AS approved_by_name
  FROM icf_versions iv
  JOIN users cu ON cu.id = iv.created_by_user_id
  LEFT JOIN users au ON au.id = iv.approved_by_user_id
`;

export function createIcfsRouter(dbInst: DbInstance, inactivityTimeoutMs: number): Router {
  const router = Router();
  const requireAuth = authenticateRequest(dbInst, inactivityTimeoutMs);

  router.get(
    '/',
    requireAuth,
    requireRole(USER_ROLES.SPONSOR_ADMIN, USER_ROLES.INVESTIGATOR),
    (_req, res) => {
      const rows = dbInst.sqlite
        .prepare(`${SELECT_ICF_SQL} ORDER BY iv.protocol_code ASC, iv.major_version DESC, iv.minor_version DESC`)
        .all() as RawIcfRow[];
      res.json({ icfs: rows.map(mapIcfRow) });
    }
  );

  router.post(
    '/',
    requireAuth,
    requireRole(USER_ROLES.SPONSOR_ADMIN),
    (req, res) => {
      const auth = req.auth!;
      const protocolCode = typeof req.body?.protocolCode === 'string' && req.body.protocolCode.trim()
        ? req.body.protocolCode.trim().toUpperCase()
        : 'PROTO-ONCO-01';
      const versionInput = typeof req.body?.version === 'string' ? req.body.version.trim() : '';
      const parsed = parseSemver(versionInput);
      const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
      const contentMarkdown = typeof req.body?.contentMarkdown === 'string' ? req.body.contentMarkdown.trim() : '';
      const reasonForChange = typeof req.body?.reasonForChange === 'string' ? req.body.reasonForChange.trim() : '';
      const quizQuestions = validateQuizQuestions(req.body?.quizQuestions);

      if (!parsed || !title || !contentMarkdown || !quizQuestions) {
        res.status(400).json({
          error: 'Valid semantic version (e.g. v1.1), title, contentMarkdown, and 3 comprehension quiz questions are required.',
          code: 'VALIDATION_ERROR',
        });
        return;
      }

      const canonicalVersion = `v${parsed.major}.${parsed.minor}`;
      const existing = dbInst.sqlite
        .prepare('SELECT id FROM icf_versions WHERE protocol_code = ? AND version = ?')
        .get(protocolCode, canonicalVersion) as { id: string } | undefined;

      if (existing) {
        res.status(409).json({
          error: `ICF version ${canonicalVersion} already exists for protocol ${protocolCode}.`,
          code: 'DUPLICATE_VERSION',
        });
        return;
      }

      const id = `icf-${crypto.randomUUID()}`;
      const nowIso = new Date().toISOString();
      const contentHash = computeIcfContentHash({
        protocolCode,
        version: canonicalVersion,
        title,
        contentMarkdown,
        quizQuestions,
      });

      dbInst.sqlite
        .prepare(
          `INSERT INTO icf_versions (
            id, protocol_code, version, major_version, minor_version, title,
            content_markdown, quiz_questions_json, status, content_hash,
            reconsent_required_on_approval, reason_for_change,
            created_by_user_id, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)`
        )
        .run(
          id,
          protocolCode,
          canonicalVersion,
          parsed.major,
          parsed.minor,
          title,
          contentMarkdown,
          JSON.stringify(quizQuestions),
          ICF_STATUSES.DRAFT,
          contentHash,
          reasonForChange || null,
          auth.user.id,
          nowIso,
          nowIso
        );

      req.recordAudit?.({
        entityType: 'ICF_VERSION',
        entityId: id,
        action: 'ICF_CREATED',
        newValue: { protocolCode, version: canonicalVersion, status: ICF_STATUSES.DRAFT, contentHash },
        reasonForChange: reasonForChange || null,
      });

      const created = dbInst.sqlite
        .prepare(`${SELECT_ICF_SQL} WHERE iv.id = ?`)
        .get(id) as RawIcfRow;

      res.status(201).json({ icf: mapIcfRow(created) });
    }
  );

  router.put(
    '/:id',
    requireAuth,
    requireRole(USER_ROLES.SPONSOR_ADMIN),
    (req, res) => {
      const existing = dbInst.sqlite
        .prepare(`${SELECT_ICF_SQL} WHERE iv.id = ?`)
        .get(req.params.id) as RawIcfRow | undefined;

      if (!existing) {
        res.status(404).json({ error: 'ICF version not found', code: 'NOT_FOUND' });
        return;
      }

      if (existing.status !== ICF_STATUSES.DRAFT) {
        res.status(409).json({
          error: `ICF version ${existing.version} is ${existing.status} and cannot be edited. Create a new version instead.`,
          code: 'IMMUTABLE_ICF_VERSION',
        });
        return;
      }

      const title = typeof req.body?.title === 'string' && req.body.title.trim()
        ? req.body.title.trim()
        : existing.title;
      const contentMarkdown = typeof req.body?.contentMarkdown === 'string' && req.body.contentMarkdown.trim()
        ? req.body.contentMarkdown.trim()
        : existing.content_markdown;
      const reasonForChange = typeof req.body?.reasonForChange === 'string'
        ? req.body.reasonForChange.trim()
        : existing.reason_for_change;
      const quizQuestions = req.body?.quizQuestions !== undefined
        ? validateQuizQuestions(req.body.quizQuestions)
        : (JSON.parse(existing.quiz_questions_json) as QuizQuestion[]);

      if (!quizQuestions) {
        res.status(400).json({
          error: 'Quiz must contain exactly 3 valid multiple-choice questions.',
          code: 'VALIDATION_ERROR',
        });
        return;
      }

      const nowIso = new Date().toISOString();
      const contentHash = computeIcfContentHash({
        protocolCode: existing.protocol_code,
        version: existing.version,
        title,
        contentMarkdown,
        quizQuestions,
      });

      dbInst.sqlite
        .prepare(
          `UPDATE icf_versions
           SET title = ?, content_markdown = ?, quiz_questions_json = ?,
               content_hash = ?, reason_for_change = ?, updated_at = ?
           WHERE id = ?`
        )
        .run(
          title,
          contentMarkdown,
          JSON.stringify(quizQuestions),
          contentHash,
          reasonForChange || null,
          nowIso,
          existing.id
        );

      req.recordAudit?.({
        entityType: 'ICF_VERSION',
        entityId: existing.id,
        action: 'ICF_DRAFT_UPDATED',
        oldValue: { title: existing.title, contentHash: existing.content_hash },
        newValue: { title, contentHash },
        reasonForChange: reasonForChange || null,
      });

      const updated = dbInst.sqlite
        .prepare(`${SELECT_ICF_SQL} WHERE iv.id = ?`)
        .get(existing.id) as RawIcfRow;

      res.json({ icf: mapIcfRow(updated) });
    }
  );

  router.post(
    '/:id/version',
    requireAuth,
    requireRole(USER_ROLES.SPONSOR_ADMIN),
    (req, res) => {
      const auth = req.auth!;
      const base = dbInst.sqlite
        .prepare(`${SELECT_ICF_SQL} WHERE iv.id = ?`)
        .get(req.params.id) as RawIcfRow | undefined;

      if (!base) {
        res.status(404).json({ error: 'Base ICF version not found', code: 'NOT_FOUND' });
        return;
      }

      const bumpType = req.body?.bumpType === 'major' ? 'major' : 'minor';
      const allForProtocol = dbInst.sqlite
        .prepare('SELECT major_version, minor_version FROM icf_versions WHERE protocol_code = ?')
        .all(base.protocol_code) as Array<{ major_version: number; minor_version: number }>;

      let nextMajor = base.major_version;
      let nextMinor = base.minor_version;

      if (bumpType === 'major') {
        const maxMajor = Math.max(...allForProtocol.map((r) => r.major_version));
        nextMajor = maxMajor + 1;
        nextMinor = 0;
      } else {
        const maxMinorInMajor = Math.max(
          ...allForProtocol
            .filter((r) => r.major_version === base.major_version)
            .map((r) => r.minor_version)
        );
        nextMajor = base.major_version;
        nextMinor = maxMinorInMajor + 1;
      }

      const nextVersion = `v${nextMajor}.${nextMinor}`;
      const title = typeof req.body?.title === 'string' && req.body.title.trim()
        ? req.body.title.trim()
        : base.title;
      const contentMarkdown = typeof req.body?.contentMarkdown === 'string' && req.body.contentMarkdown.trim()
        ? req.body.contentMarkdown.trim()
        : base.content_markdown;
      const reasonForChange = typeof req.body?.reasonForChange === 'string'
        ? req.body.reasonForChange.trim()
        : '';
      const quizQuestions = req.body?.quizQuestions !== undefined
        ? validateQuizQuestions(req.body.quizQuestions)
        : (JSON.parse(base.quiz_questions_json) as QuizQuestion[]);

      if (!quizQuestions) {
        res.status(400).json({ error: 'Quiz must contain exactly 3 valid questions.', code: 'VALIDATION_ERROR' });
        return;
      }

      const id = `icf-${crypto.randomUUID()}`;
      const nowIso = new Date().toISOString();
      const contentHash = computeIcfContentHash({
        protocolCode: base.protocol_code,
        version: nextVersion,
        title,
        contentMarkdown,
        quizQuestions,
      });

      dbInst.sqlite
        .prepare(
          `INSERT INTO icf_versions (
            id, protocol_code, version, major_version, minor_version, title,
            content_markdown, quiz_questions_json, status, content_hash,
            reconsent_required_on_approval, reason_for_change,
            created_by_user_id, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)`
        )
        .run(
          id,
          base.protocol_code,
          nextVersion,
          nextMajor,
          nextMinor,
          title,
          contentMarkdown,
          JSON.stringify(quizQuestions),
          ICF_STATUSES.DRAFT,
          contentHash,
          reasonForChange || `Derived ${bumpType} version from ${base.version}`,
          auth.user.id,
          nowIso,
          nowIso
        );

      req.recordAudit?.({
        entityType: 'ICF_VERSION',
        entityId: id,
        action: 'ICF_VERSION_CREATED',
        oldValue: { baseVersion: base.version, baseId: base.id },
        newValue: { version: nextVersion, bumpType, status: ICF_STATUSES.DRAFT, contentHash },
        reasonForChange: reasonForChange || `Derived ${bumpType} version from ${base.version}`,
      });

      const created = dbInst.sqlite
        .prepare(`${SELECT_ICF_SQL} WHERE iv.id = ?`)
        .get(id) as RawIcfRow;

      res.status(201).json({ icf: mapIcfRow(created) });
    }
  );

  router.post(
    '/:id/approve',
    requireAuth,
    requireRole(USER_ROLES.SPONSOR_ADMIN),
    (req, res) => {
      const auth = req.auth!;
      const draft = dbInst.sqlite
        .prepare(`${SELECT_ICF_SQL} WHERE iv.id = ?`)
        .get(req.params.id) as RawIcfRow | undefined;

      if (!draft) {
        res.status(404).json({ error: 'ICF version not found', code: 'NOT_FOUND' });
        return;
      }

      if (draft.status !== ICF_STATUSES.DRAFT) {
        res.status(409).json({
          error: `Only DRAFT ICF versions can be approved (current status: ${draft.status}).`,
          code: 'INVALID_STATUS_TRANSITION',
        });
        return;
      }

      const prevActive = dbInst.sqlite
        .prepare(
          'SELECT * FROM icf_versions WHERE protocol_code = ? AND status = ? LIMIT 1'
        )
        .get(draft.protocol_code, ICF_STATUSES.ACTIVE) as RawIcfRow | undefined;

      const isMajorJump = prevActive ? draft.major_version > prevActive.major_version : false;
      const explicitMinorReconsent = Boolean(req.body?.triggerReconsent);
      const reasonForChange = typeof req.body?.reasonForChange === 'string' ? req.body.reasonForChange.trim() : '';

      if (!isMajorJump && explicitMinorReconsent && !reasonForChange) {
        res.status(400).json({
          error: 'reason_for_change is mandatory when triggering re-consent on a minor ICF version.',
          code: 'REASON_REQUIRED',
        });
        return;
      }

      const shouldTriggerReconsent = isMajorJump || explicitMinorReconsent;
      const effectiveReason = reasonForChange || (isMajorJump
        ? `Automatic re-consent required due to major ICF version ${draft.version}`
        : `Approved ICF version ${draft.version}`);
      const nowIso = new Date().toISOString();
      const ipAddress = getClientIp(req);

      let flaggedConsentCount = 0;

      const tx = dbInst.sqlite.transaction(() => {
        if (prevActive) {
          dbInst.sqlite
            .prepare('UPDATE icf_versions SET status = ?, updated_at = ? WHERE id = ?')
            .run(ICF_STATUSES.SUPERSEDED, nowIso, prevActive.id);

          appendAuditLog(dbInst, {
            actorUserId: auth.user.id,
            actorUsername: auth.user.username,
            actorRole: auth.user.role,
            entityType: 'ICF_VERSION',
            entityId: prevActive.id,
            action: 'ICF_SUPERSEDED',
            oldValue: { version: prevActive.version, status: ICF_STATUSES.ACTIVE },
            newValue: { version: prevActive.version, status: ICF_STATUSES.SUPERSEDED, supersededBy: draft.version },
            reasonForChange: effectiveReason,
            ipAddress,
            sessionId: auth.sessionId,
          });
        }

        dbInst.sqlite
          .prepare(
            `UPDATE icf_versions
             SET status = ?, approved_by_user_id = ?, approved_at = ?,
                 reconsent_required_on_approval = ?, reason_for_change = ?, updated_at = ?
             WHERE id = ?`
          )
          .run(
            ICF_STATUSES.ACTIVE,
            auth.user.id,
            nowIso,
            shouldTriggerReconsent ? 1 : 0,
            effectiveReason,
            nowIso,
            draft.id
          );

        appendAuditLog(dbInst, {
          actorUserId: auth.user.id,
          actorUsername: auth.user.username,
          actorRole: auth.user.role,
          entityType: 'ICF_VERSION',
          entityId: draft.id,
          action: 'ICF_APPROVED',
          oldValue: { version: draft.version, status: ICF_STATUSES.DRAFT },
          newValue: {
            version: draft.version,
            status: ICF_STATUSES.ACTIVE,
            contentHash: draft.content_hash,
            reconsentTriggered: shouldTriggerReconsent,
          },
          reasonForChange: effectiveReason,
          ipAddress,
          sessionId: auth.sessionId,
        });

        if (shouldTriggerReconsent) {
          const activeConsents = dbInst.sqlite
            .prepare(
              `SELECT cr.id, cr.status, cr.subject_user_id, u.subject_code
               FROM consent_records cr
               JOIN users u ON u.id = cr.subject_user_id
               WHERE cr.protocol_code = ?
                 AND cr.icf_version_id != ?
                 AND cr.status IN ('ASSIGNED', 'QUIZ_PASSED', 'PENDING_COUNTERSIGNATURE', 'CONSENTED')`
            )
            .all(draft.protocol_code, draft.id) as Array<{
              id: string;
              status: string;
              subject_user_id: string;
              subject_code: string | null;
            }>;

          const flagStmt = dbInst.sqlite.prepare(
            `UPDATE consent_records
             SET status = ?, reconsent_required = 1, reason_for_change = ?, updated_at = ?
             WHERE id = ?`
          );

          for (const consent of activeConsents) {
            flagStmt.run(CONSENT_STATUSES.RECONSENT_REQUIRED, effectiveReason, nowIso, consent.id);
            flaggedConsentCount += 1;
            appendAuditLog(dbInst, {
              actorUserId: auth.user.id,
              actorUsername: auth.user.username,
              actorRole: auth.user.role,
              entityType: 'CONSENT_RECORD',
              entityId: consent.id,
              subjectId: consent.subject_code,
              action: 'RECONSENT_FLAGGED',
              oldValue: { status: consent.status },
              newValue: { status: CONSENT_STATUSES.RECONSENT_REQUIRED, newActiveIcfVersion: draft.version },
              reasonForChange: effectiveReason,
              ipAddress,
              sessionId: auth.sessionId,
            });
          }
        }
      });

      tx();
      res.locals.auditRecorded = true;

      const approved = dbInst.sqlite
        .prepare(`${SELECT_ICF_SQL} WHERE iv.id = ?`)
        .get(draft.id) as RawIcfRow;

      res.json({
        icf: mapIcfRow(approved),
        reconsentTriggered: shouldTriggerReconsent,
        flaggedConsentCount,
      });
    }
  );

  return router;
}
