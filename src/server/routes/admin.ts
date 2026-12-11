import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { Router } from 'express';
import { USER_ROLES } from '../../shared/types.ts';
import type { DbInstance } from '../db/index.ts';
import {
  authenticateRequest,
  type RawUserRow,
  requireRole,
  toSafeUser,
} from '../middleware/auth.ts';

export function createAdminRouter(dbInst: DbInstance, inactivityTimeoutMs: number): Router {
  const router = Router();
  const requireAuth = authenticateRequest(dbInst, inactivityTimeoutMs);

  router.get(
    '/users',
    requireAuth,
    requireRole(USER_ROLES.SPONSOR_ADMIN, USER_ROLES.INVESTIGATOR),
    (req, res) => {
      const auth = req.auth!;
      const rows =
        auth.user.role === USER_ROLES.SPONSOR_ADMIN
          ? (dbInst.sqlite
              .prepare('SELECT * FROM users ORDER BY role ASC, username ASC')
              .all() as RawUserRow[])
          : (dbInst.sqlite
              .prepare('SELECT * FROM users WHERE role = ? ORDER BY subject_code ASC, username ASC')
              .all(USER_ROLES.SUBJECT) as RawUserRow[]);

      res.json({ users: rows.map(toSafeUser) });
    }
  );

  router.post(
    '/users/:id/unlock',
    requireAuth,
    requireRole(USER_ROLES.SPONSOR_ADMIN),
    (req, res) => {
      const reasonForChange =
        typeof req.body?.reasonForChange === 'string' ? req.body.reasonForChange.trim() : '';

      if (!reasonForChange) {
        res.status(400).json({
          error: 'reason_for_change is mandatory when unlocking a locked user account.',
          code: 'REASON_REQUIRED',
        });
        return;
      }

      const target = dbInst.sqlite
        .prepare('SELECT * FROM users WHERE id = ?')
        .get(req.params.id) as RawUserRow | undefined;

      if (!target) {
        res.status(404).json({ error: 'User not found', code: 'NOT_FOUND' });
        return;
      }

      if (target.is_locked === 0) {
        res.status(400).json({ error: 'User account is not locked', code: 'NOT_LOCKED' });
        return;
      }

      const nowIso = new Date().toISOString();
      dbInst.sqlite
        .prepare(
          'UPDATE users SET is_locked = 0, failed_login_attempts = 0, locked_at = NULL, updated_at = ? WHERE id = ?'
        )
        .run(nowIso, target.id);

      req.recordAudit?.({
        entityType: 'USER',
        entityId: target.id,
        subjectId: target.subject_code,
        action: 'ACCOUNT_UNLOCKED',
        oldValue: { isLocked: true, failedLoginAttempts: target.failed_login_attempts },
        newValue: { isLocked: false, failedLoginAttempts: 0 },
        reasonForChange,
      });

      const updated = dbInst.sqlite
        .prepare('SELECT * FROM users WHERE id = ?')
        .get(target.id) as RawUserRow;

      res.json({ user: toSafeUser(updated) });
    }
  );

  router.post(
    '/subjects/enroll',
    requireAuth,
    requireRole(USER_ROLES.INVESTIGATOR),
    (req, res) => {
      const username = typeof req.body?.username === 'string' ? req.body.username.trim().toLowerCase() : '';
      const fullName = typeof req.body?.fullName === 'string' ? req.body.fullName.trim() : '';
      const password = typeof req.body?.password === 'string' ? req.body.password : '';
      const pin = typeof req.body?.pin === 'string' ? req.body.pin.trim() : '';
      const subjectCodeInput = typeof req.body?.subjectCode === 'string' ? req.body.subjectCode.trim().toUpperCase() : '';

      if (!username || !fullName || password.length < 8 || !/^\d{4,8}$/.test(pin)) {
        res.status(400).json({
          error: 'Valid email/username, full name, password (8+ chars), and 4-8 digit numeric PIN are required.',
          code: 'VALIDATION_ERROR',
        });
        return;
      }

      const existing = dbInst.sqlite
        .prepare('SELECT id FROM users WHERE lower(username) = ?')
        .get(username) as { id: string } | undefined;

      if (existing) {
        res.status(409).json({ error: 'A user with this username already exists.', code: 'DUPLICATE_USER' });
        return;
      }

      const subjectCountRow = dbInst.sqlite
        .prepare('SELECT COUNT(*) AS count FROM users WHERE role = ?')
        .get(USER_ROLES.SUBJECT) as { count: number };

      const subjectCode = subjectCodeInput || `SUBJ-${String(subjectCountRow.count + 1).padStart(3, '0')}`;
      const id = `usr-subj-${crypto.randomUUID()}`;
      const nowIso = new Date().toISOString();

      dbInst.sqlite
        .prepare(
          `INSERT INTO users (
            id, username, full_name, role, subject_code, site_id,
            password_hash, pin_hash, failed_login_attempts, is_locked, locked_at,
            created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, 'SITE-01', ?, ?, 0, 0, NULL, ?, ?)`
        )
        .run(
          id,
          username,
          fullName,
          USER_ROLES.SUBJECT,
          subjectCode,
          bcrypt.hashSync(password, 10),
          bcrypt.hashSync(pin, 10),
          nowIso,
          nowIso
        );

      req.recordAudit?.({
        entityType: 'USER',
        entityId: id,
        subjectId: subjectCode,
        action: 'SUBJECT_ENROLLED',
        newValue: { username, fullName, subjectCode, siteId: 'SITE-01' },
      });

      const created = dbInst.sqlite
        .prepare('SELECT * FROM users WHERE id = ?')
        .get(id) as RawUserRow;

      res.status(201).json({ user: toSafeUser(created) });
    }
  );

  return router;
}
