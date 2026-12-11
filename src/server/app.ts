import express, { type Express } from 'express';
import { createDbConnection, type DbInstance } from './db/index.ts';
import { seedDatabase } from './db/seed.ts';
import { DEFAULT_INACTIVITY_TIMEOUT_MS } from './middleware/auth.ts';
import { createAdminRouter } from './routes/admin.ts';
import { createAuditRouter } from './routes/audit.ts';
import { createAuthRouter } from './routes/auth.ts';
import { createConsentsRouter } from './routes/consents.ts';
import { createIcfsRouter } from './routes/icfs.ts';
import { auditInterceptor } from './services/audit.ts';

export interface AppOptions {
  dbPath?: string;
  inactivityTimeoutMs?: number;
}

export function createApp(options: AppOptions = {}): { app: Express; dbInst: DbInstance } {
  const dbInst = createDbConnection(options.dbPath);
  seedDatabase(dbInst);

  const inactivityTimeoutMs = options.inactivityTimeoutMs ?? DEFAULT_INACTIVITY_TIMEOUT_MS;
  const app = express();

  app.set('trust proxy', true);
  app.use(express.json({ limit: '1mb' }));

  app.use('/api', auditInterceptor(dbInst));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.use('/api/auth', createAuthRouter(dbInst, inactivityTimeoutMs));
  app.use('/api/icfs', createIcfsRouter(dbInst, inactivityTimeoutMs));
  app.use('/api/consents', createConsentsRouter(dbInst, inactivityTimeoutMs));
  app.use('/api/audit-logs', createAuditRouter(dbInst, inactivityTimeoutMs));
  app.use('/api/admin', createAdminRouter(dbInst, inactivityTimeoutMs));

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found', code: 'NOT_FOUND' });
  });

  return { app, dbInst };
}
