import type { NextFunction, Request, Response } from 'express';
import type { SafeUser, UserRole } from '../../shared/types.ts';
import type { DbInstance } from '../db/index.ts';
import { appendAuditLog, getClientIp } from '../services/audit.ts';
import { verifySessionToken } from '../services/crypto.ts';

export const DEFAULT_INACTIVITY_TIMEOUT_MS = 15 * 60 * 1000;

export interface RawUserRow {
  id: string;
  username: string;
  full_name: string;
  role: UserRole;
  subject_code: string | null;
  site_id: string | null;
  password_hash: string;
  pin_hash: string;
  failed_login_attempts: number;
  is_locked: number;
  locked_at: string | null;
  created_at: string;
  updated_at: string;
}

interface RawSessionRow {
  id: string;
  user_id: string;
  last_activity_at: string;
  revoked_at: string | null;
}

export function toSafeUser(row: RawUserRow): SafeUser {
  return {
    id: row.id,
    username: row.username,
    fullName: row.full_name,
    role: row.role,
    subjectCode: row.subject_code,
    siteId: row.site_id,
    isLocked: row.is_locked === 1,
    failedLoginAttempts: row.failed_login_attempts,
    lockedAt: row.locked_at,
    createdAt: row.created_at,
  };
}

export function authenticateRequest(
  dbInst: DbInstance,
  inactivityTimeoutMs: number = DEFAULT_INACTIVITY_TIMEOUT_MS
) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Authentication required', code: 'UNAUTHORIZED' });
      return;
    }

    const token = authHeader.slice('Bearer '.length).trim();
    const sessionId = verifySessionToken(token);
    if (!sessionId) {
      res.status(401).json({ error: 'Invalid session token', code: 'INVALID_TOKEN' });
      return;
    }

    const session = dbInst.sqlite
      .prepare('SELECT id, user_id, last_activity_at, revoked_at FROM sessions WHERE id = ?')
      .get(sessionId) as RawSessionRow | undefined;

    if (!session || session.revoked_at) {
      res.status(401).json({ error: 'Session is invalid or signed out', code: 'SESSION_REVOKED' });
      return;
    }

    const userRow = dbInst.sqlite
      .prepare('SELECT * FROM users WHERE id = ?')
      .get(session.user_id) as RawUserRow | undefined;

    if (!userRow) {
      res.status(401).json({ error: 'Account not found', code: 'UNAUTHORIZED' });
      return;
    }

    if (userRow.is_locked === 1) {
      res.status(423).json({
        error: 'Account is locked. Contact Sponsor Admin to unlock.',
        code: 'ACCOUNT_LOCKED',
      });
      return;
    }

    const nowMs = Date.now();
    const lastActiveMs = Date.parse(session.last_activity_at);
    if (Number.isNaN(lastActiveMs) || nowMs - lastActiveMs > inactivityTimeoutMs) {
      const nowIso = new Date(nowMs).toISOString();
      dbInst.sqlite
        .prepare('UPDATE sessions SET revoked_at = ?, revoke_reason = ? WHERE id = ?')
        .run(nowIso, 'INACTIVITY_TIMEOUT', session.id);

      appendAuditLog(dbInst, {
        actorUserId: userRow.id,
        actorUsername: userRow.username,
        actorRole: userRow.role,
        entityType: 'SESSION',
        entityId: session.id,
        subjectId: userRow.subject_code ?? null,
        action: 'SESSION_TIMEOUT',
        newValue: { inactivityTimeoutMs, revokedAt: nowIso },
        ipAddress: getClientIp(req),
        sessionId: session.id,
      });

      res.status(401).json({
        error: 'Session expired due to 15 minutes of inactivity. Please sign in again.',
        code: 'SESSION_EXPIRED',
      });
      return;
    }

    const nowIso = new Date(nowMs).toISOString();
    dbInst.sqlite
      .prepare('UPDATE sessions SET last_activity_at = ? WHERE id = ?')
      .run(nowIso, session.id);

    req.auth = {
      user: toSafeUser(userRow),
      sessionId: session.id,
      lastActivityAt: nowIso,
    };

    next();
  };
}

export function requireRole(...allowedRoles: UserRole[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.auth) {
      res.status(401).json({ error: 'Authentication required', code: 'UNAUTHORIZED' });
      return;
    }

    if (!allowedRoles.includes(req.auth.user.role)) {
      res.status(403).json({
        error: `Forbidden: role ${req.auth.user.role} cannot perform this action`,
        code: 'ROLE_FORBIDDEN',
      });
      return;
    }

    next();
  };
}
