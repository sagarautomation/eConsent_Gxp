import { Router } from 'express';
import { USER_ROLES } from '../../shared/types.ts';
import type { DbInstance } from '../db/index.ts';
import { authenticateRequest, requireRole } from '../middleware/auth.ts';
import { mapRawAuditRow, verifyAuditChain } from '../services/audit.ts';

export function createAuditRouter(dbInst: DbInstance, inactivityTimeoutMs: number): Router {
  const router = Router();
  const requireAuth = authenticateRequest(dbInst, inactivityTimeoutMs);

  router.get(
    '/',
    requireAuth,
    requireRole(USER_ROLES.SPONSOR_ADMIN),
    (req, res) => {
      const subjectId = typeof req.query.subjectId === 'string' ? req.query.subjectId.trim() : '';
      const action = typeof req.query.action === 'string' ? req.query.action.trim() : '';
      const limitParam = typeof req.query.limit === 'string' ? Number.parseInt(req.query.limit, 10) : 250;
      const limit = Number.isFinite(limitParam) && limitParam > 0 ? Math.min(limitParam, 1000) : 250;

      const conditions: string[] = [];
      const params: unknown[] = [];

      if (subjectId) {
        conditions.push('lower(subject_id) LIKE ?');
        params.push(`%${subjectId.toLowerCase()}%`);
      }

      if (action && action !== 'ALL') {
        conditions.push('action = ?');
        params.push(action);
      }

      const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
      const sql = `SELECT * FROM audit_logs ${whereClause} ORDER BY seq DESC LIMIT ?`;
      params.push(limit);

      const rows = dbInst.sqlite.prepare(sql).all(...params) as Parameters<typeof mapRawAuditRow>[0][];
      const actionsRows = dbInst.sqlite
        .prepare('SELECT DISTINCT action FROM audit_logs ORDER BY action ASC')
        .all() as Array<{ action: string }>;

      res.json({
        logs: rows.map(mapRawAuditRow),
        availableActions: actionsRows.map((r) => r.action),
      });
    }
  );

  router.post(
    '/verify',
    requireAuth,
    requireRole(USER_ROLES.SPONSOR_ADMIN),
    (req, res) => {
      const report = verifyAuditChain(dbInst);

      req.recordAudit?.({
        entityType: 'AUDIT_CHAIN',
        entityId: 'GLOBAL_LEDGER',
        action: 'AUDIT_CHAIN_VERIFIED',
        newValue: {
          valid: report.valid,
          totalEvents: report.totalEvents,
          verifiedCount: report.verifiedCount,
          brokenAtSeq: report.brokenAtSeq,
        },
      });

      res.json({ verification: report });
    }
  );

  return router;
}
