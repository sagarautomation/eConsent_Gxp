import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { Router } from 'express';
import type { DbInstance } from '../db/index.ts';
import {
  authenticateRequest,
  type RawUserRow,
  toSafeUser,
} from '../middleware/auth.ts';
import { getClientIp } from '../services/audit.ts';
import { signSessionToken } from '../services/crypto.ts';

export function createAuthRouter(dbInst: DbInstance, inactivityTimeoutMs: number): Router {
  const router = Router();
  const requireAuth = authenticateRequest(dbInst, inactivityTimeoutMs);

  router.post('/login', (req, res) => {
    const rawUsername = typeof req.body?.username === 'string' ? req.body.username.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!rawUsername || !password) {
      res.status(400).json({ error: 'Username and password are required', code: 'VALIDATION_ERROR' });
      return;
    }

    const userRow = dbInst.sqlite
      .prepare('SELECT * FROM users WHERE lower(username) = ?')
      .get(rawUsername) as RawUserRow | undefined;

    if (!userRow) {
      req.recordAudit?.({
        actorUserId: null,
        actorUsername: rawUsername,
        actorRole: null,
        entityType: 'AUTH',
        entityId: rawUsername,
        action: 'LOGIN_FAILED',
        newValue: { reason: 'UNKNOWN_USER' },
      });
      res.status(401).json({ error: 'Invalid username or password', code: 'INVALID_CREDENTIALS' });
      return;
    }

    if (userRow.is_locked === 1) {
      req.recordAudit?.({
        actorUserId: userRow.id,
        actorUsername: userRow.username,
        actorRole: userRow.role,
        entityType: 'USER',
        entityId: userRow.id,
        subjectId: userRow.subject_code,
        action: 'LOGIN_BLOCKED_LOCKED',
        newValue: { isLocked: true },
      });
      res.status(423).json({
        error: 'Account is locked due to failed login attempts. Contact Sponsor Admin to unlock.',
        code: 'ACCOUNT_LOCKED',
      });
      return;
    }

    const passwordMatches = bcrypt.compareSync(password, userRow.password_hash);
    const nowIso = new Date().toISOString();

    if (!passwordMatches) {
      const nextAttempts = userRow.failed_login_attempts + 1;
      const shouldLock = nextAttempts >= 3;

      dbInst.sqlite
        .prepare(
          'UPDATE users SET failed_login_attempts = ?, is_locked = ?, locked_at = ?, updated_at = ? WHERE id = ?'
        )
        .run(
          nextAttempts,
          shouldLock ? 1 : 0,
          shouldLock ? nowIso : null,
          nowIso,
          userRow.id
        );

      req.recordAudit?.({
        actorUserId: userRow.id,
        actorUsername: userRow.username,
        actorRole: userRow.role,
        entityType: 'USER',
        entityId: userRow.id,
        subjectId: userRow.subject_code,
        action: 'LOGIN_FAILED',
        oldValue: { failedLoginAttempts: userRow.failed_login_attempts },
        newValue: { failedLoginAttempts: nextAttempts, isLocked: shouldLock },
      });

      if (shouldLock) {
        req.recordAudit?.({
          actorUserId: userRow.id,
          actorUsername: userRow.username,
          actorRole: userRow.role,
          entityType: 'USER',
          entityId: userRow.id,
          subjectId: userRow.subject_code,
          action: 'ACCOUNT_LOCKED',
          oldValue: { isLocked: false },
          newValue: { isLocked: true, reason: '3 consecutive failed login attempts' },
        });
        res.status(423).json({
          error: 'Account locked after 3 consecutive failed login attempts. Contact Sponsor Admin to unlock.',
          code: 'ACCOUNT_LOCKED',
        });
        return;
      }

      res.status(401).json({
        error: `Invalid username or password. ${3 - nextAttempts} attempt(s) remaining before account lock.`,
        code: 'INVALID_CREDENTIALS',
        remainingAttempts: 3 - nextAttempts,
      });
      return;
    }

    const sessionId = crypto.randomUUID();
    dbInst.sqlite
      .prepare('UPDATE users SET failed_login_attempts = 0, updated_at = ? WHERE id = ?')
      .run(nowIso, userRow.id);

    dbInst.sqlite
      .prepare(
        'INSERT INTO sessions (id, user_id, ip_address, user_agent, created_at, last_activity_at) VALUES (?, ?, ?, ?, ?, ?)'
      )
      .run(
        sessionId,
        userRow.id,
        getClientIp(req),
        String(req.headers['user-agent'] || '').slice(0, 200),
        nowIso,
        nowIso
      );

    const token = signSessionToken(sessionId);
    req.recordAudit?.({
      actorUserId: userRow.id,
      actorUsername: userRow.username,
      actorRole: userRow.role,
      entityType: 'SESSION',
      entityId: sessionId,
      subjectId: userRow.subject_code,
      action: 'LOGIN_SUCCESS',
      newValue: { role: userRow.role },
      sessionId,
    });

    res.json({
      token,
      user: toSafeUser({ ...userRow, failed_login_attempts: 0 }),
      inactivityTimeoutMs,
      lastActivityAt: nowIso,
    });
  });

  router.post('/logout', requireAuth, (req, res) => {
    const auth = req.auth!;
    const nowIso = new Date().toISOString();
    dbInst.sqlite
      .prepare('UPDATE sessions SET revoked_at = ?, revoke_reason = ? WHERE id = ?')
      .run(nowIso, 'USER_LOGOUT', auth.sessionId);

    req.recordAudit?.({
      entityType: 'SESSION',
      entityId: auth.sessionId,
      subjectId: auth.user.subjectCode,
      action: 'LOGOUT',
      newValue: { revokedAt: nowIso },
    });

    res.json({ ok: true });
  });

  router.post('/keepalive', requireAuth, (req, res) => {
    const auth = req.auth!;
    req.recordAudit?.({
      entityType: 'SESSION',
      entityId: auth.sessionId,
      subjectId: auth.user.subjectCode,
      action: 'SESSION_EXTENDED',
      newValue: { lastActivityAt: auth.lastActivityAt },
    });
    res.json({
      ok: true,
      lastActivityAt: auth.lastActivityAt,
      inactivityTimeoutMs,
    });
  });

  router.get('/me', requireAuth, (req, res) => {
    const auth = req.auth!;
    res.json({
      user: auth.user,
      sessionId: auth.sessionId,
      lastActivityAt: auth.lastActivityAt,
      inactivityTimeoutMs,
    });
  });

  return router;
}
