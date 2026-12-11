import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { AuditLogDto, AuditVerificationResult } from '../../shared/types.ts';
import type { DbInstance } from '../db/index.ts';
import { computeAuditRowHash, GENESIS_AUDIT_HASH } from './crypto.ts';

export interface AuditEntryInput {
  actorUserId?: string | null;
  actorUsername?: string | null;
  actorRole?: string | null;
  entityType: string;
  entityId: string;
  subjectId?: string | null;
  action: string;
  oldValue?: unknown;
  newValue?: unknown;
  reasonForChange?: string | null;
  ipAddress?: string | null;
  sessionId?: string | null;
}

interface RawAuditRow {
  seq: number;
  event_id: string;
  timestamp_utc: string;
  actor_user_id: string | null;
  actor_username: string | null;
  actor_role: string | null;
  entity_type: string;
  entity_id: string;
  subject_id: string | null;
  action: string;
  old_value: string | null;
  new_value: string | null;
  reason_for_change: string | null;
  ip_address: string | null;
  session_id: string | null;
  prev_hash: string;
  row_hash: string;
}

function serializeAuditValue(val: unknown): string | null {
  if (val === undefined || val === null) return null;
  if (typeof val === 'string') return val;
  return JSON.stringify(val);
}

export function mapRawAuditRow(row: RawAuditRow): AuditLogDto {
  return {
    seq: row.seq,
    eventId: row.event_id,
    timestampUtc: row.timestamp_utc,
    actorUserId: row.actor_user_id,
    actorUsername: row.actor_username,
    actorRole: row.actor_role,
    entityType: row.entity_type,
    entityId: row.entity_id,
    subjectId: row.subject_id,
    action: row.action,
    oldValue: row.old_value,
    newValue: row.new_value,
    reasonForChange: row.reason_for_change,
    ipAddress: row.ip_address,
    sessionId: row.session_id,
    prevHash: row.prev_hash,
    rowHash: row.row_hash,
  };
}

export function appendAuditLog(dbInst: DbInstance, entry: AuditEntryInput): AuditLogDto {
  const tx = dbInst.sqlite.transaction((input: AuditEntryInput): AuditLogDto => {
    const latest = dbInst.sqlite
      .prepare('SELECT row_hash FROM audit_logs ORDER BY seq DESC LIMIT 1')
      .get() as { row_hash: string } | undefined;

    const prevHash = latest?.row_hash ?? GENESIS_AUDIT_HASH;
    const eventId = crypto.randomUUID();
    const timestampUtc = new Date().toISOString();
    const oldValue = serializeAuditValue(input.oldValue);
    const newValue = serializeAuditValue(input.newValue);
    const reasonForChange = input.reasonForChange?.trim() || null;

    const rowHash = computeAuditRowHash({
      eventId,
      timestampUtc,
      actorUserId: input.actorUserId ?? null,
      actorUsername: input.actorUsername ?? null,
      actorRole: input.actorRole ?? null,
      entityType: input.entityType,
      entityId: input.entityId,
      subjectId: input.subjectId ?? null,
      action: input.action,
      oldValue,
      newValue,
      reasonForChange,
      ipAddress: input.ipAddress ?? null,
      sessionId: input.sessionId ?? null,
      prevHash,
    });

    const info = dbInst.sqlite
      .prepare(
        `INSERT INTO audit_logs (
          event_id, timestamp_utc, actor_user_id, actor_username, actor_role,
          entity_type, entity_id, subject_id, action, old_value, new_value,
          reason_for_change, ip_address, session_id, prev_hash, row_hash
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        eventId,
        timestampUtc,
        input.actorUserId ?? null,
        input.actorUsername ?? null,
        input.actorRole ?? null,
        input.entityType,
        input.entityId,
        input.subjectId ?? null,
        input.action,
        oldValue,
        newValue,
        reasonForChange,
        input.ipAddress ?? null,
        input.sessionId ?? null,
        prevHash,
        rowHash
      );

    return {
      seq: Number(info.lastInsertRowid),
      eventId,
      timestampUtc,
      actorUserId: input.actorUserId ?? null,
      actorUsername: input.actorUsername ?? null,
      actorRole: input.actorRole ?? null,
      entityType: input.entityType,
      entityId: input.entityId,
      subjectId: input.subjectId ?? null,
      action: input.action,
      oldValue,
      newValue,
      reasonForChange,
      ipAddress: input.ipAddress ?? null,
      sessionId: input.sessionId ?? null,
      prevHash,
      rowHash,
    };
  });

  return tx(entry);
}

export function verifyAuditChain(dbInst: DbInstance): AuditVerificationResult {
  const rows = dbInst.sqlite
    .prepare('SELECT * FROM audit_logs ORDER BY seq ASC')
    .all() as RawAuditRow[];

  const verifiedAtUtc = new Date().toISOString();
  let expectedPrevHash = GENESIS_AUDIT_HASH;
  let verifiedCount = 0;

  for (const row of rows) {
    if (row.prev_hash !== expectedPrevHash) {
      return {
        valid: false,
        totalEvents: rows.length,
        verifiedCount,
        brokenAtSeq: row.seq,
        brokenAtEventId: row.event_id,
        details: `Hash chain link broken at seq ${row.seq} (event ${row.event_id}): prev_hash mismatch.`,
        verifiedAtUtc,
      };
    }

    const expectedRowHash = computeAuditRowHash({
      eventId: row.event_id,
      timestampUtc: row.timestamp_utc,
      actorUserId: row.actor_user_id,
      actorUsername: row.actor_username,
      actorRole: row.actor_role,
      entityType: row.entity_type,
      entityId: row.entity_id,
      subjectId: row.subject_id,
      action: row.action,
      oldValue: row.old_value,
      newValue: row.new_value,
      reasonForChange: row.reason_for_change,
      ipAddress: row.ip_address,
      sessionId: row.session_id,
      prevHash: row.prev_hash,
    });

    if (row.row_hash !== expectedRowHash) {
      return {
        valid: false,
        totalEvents: rows.length,
        verifiedCount,
        brokenAtSeq: row.seq,
        brokenAtEventId: row.event_id,
        details: `Tamper detected at seq ${row.seq} (event ${row.event_id}): row_hash does not match recomputed SHA-256 digest.`,
        verifiedAtUtc,
      };
    }

    expectedPrevHash = row.row_hash;
    verifiedCount += 1;
  }

  return {
    valid: true,
    totalEvents: rows.length,
    verifiedCount,
    brokenAtSeq: null,
    brokenAtEventId: null,
    details: `Verified ${rows.length} immutable audit event(s). SHA-256 hash chain is intact.`,
    verifiedAtUtc,
  };
}

export function getClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  return req.ip || req.socket.remoteAddress || '127.0.0.1';
}

export function auditInterceptor(dbInst: DbInstance) {
  return (req: Request, res: Response, next: NextFunction): void => {
    res.locals.auditRecorded = false;

    req.recordAudit = (entry: Omit<AuditEntryInput, 'actorUserId' | 'actorUsername' | 'actorRole' | 'ipAddress' | 'sessionId'> & Partial<Pick<AuditEntryInput, 'actorUserId' | 'actorUsername' | 'actorRole' | 'ipAddress' | 'sessionId'>>) => {
      const auth = req.auth;
      const recorded = appendAuditLog(dbInst, {
        actorUserId: entry.actorUserId !== undefined ? entry.actorUserId : auth?.user.id ?? null,
        actorUsername: entry.actorUsername !== undefined ? entry.actorUsername : auth?.user.username ?? null,
        actorRole: entry.actorRole !== undefined ? entry.actorRole : auth?.user.role ?? null,
        ipAddress: entry.ipAddress !== undefined ? entry.ipAddress : getClientIp(req),
        sessionId: entry.sessionId !== undefined ? entry.sessionId : auth?.sessionId ?? null,
        entityType: entry.entityType,
        entityId: entry.entityId,
        subjectId: entry.subjectId ?? null,
        action: entry.action,
        oldValue: entry.oldValue,
        newValue: entry.newValue,
        reasonForChange: entry.reasonForChange ?? null,
      });
      res.locals.auditRecorded = true;
      return recorded;
    };

    const isMutating = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method.toUpperCase());
    const isPdfExport = req.method.toUpperCase() === 'GET' && req.path.endsWith('/pdf');

    res.on('finish', () => {
      if (!req.path.startsWith('/api/')) return;
      if (res.locals.auditRecorded) return;

      if ((isMutating || isPdfExport) && res.statusCode >= 200 && res.statusCode < 400) {
        appendAuditLog(dbInst, {
          actorUserId: req.auth?.user.id ?? null,
          actorUsername: req.auth?.user.username ?? null,
          actorRole: req.auth?.user.role ?? null,
          entityType: 'HTTP_MUTATION',
          entityId: req.path,
          action: `${req.method.toUpperCase()}_${req.path}`,
          newValue: { statusCode: res.statusCode },
          ipAddress: getClientIp(req),
          sessionId: req.auth?.sessionId ?? null,
        });
      } else if (res.statusCode === 403) {
        appendAuditLog(dbInst, {
          actorUserId: req.auth?.user.id ?? null,
          actorUsername: req.auth?.user.username ?? null,
          actorRole: req.auth?.user.role ?? null,
          entityType: 'SECURITY_POLICY',
          entityId: req.path,
          action: 'ACCESS_DENIED',
          newValue: { method: req.method, path: req.path, statusCode: 403 },
          ipAddress: getClientIp(req),
          sessionId: req.auth?.sessionId ?? null,
        });
      }
    });

    next();
  };
}
