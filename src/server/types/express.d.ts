import type { AuditLogDto, SafeUser } from '../../shared/types.ts';
import type { AuditEntryInput } from '../services/audit.ts';

export interface AuthContext {
  user: SafeUser;
  sessionId: string;
  lastActivityAt: string;
}

declare global {
  namespace Express {
    interface Request {
      auth?: AuthContext;
      recordAudit?: (
        entry: Omit<
          AuditEntryInput,
          'actorUserId' | 'actorUsername' | 'actorRole' | 'ipAddress' | 'sessionId'
        > &
          Partial<
            Pick<AuditEntryInput, 'actorUserId' | 'actorUsername' | 'actorRole' | 'ipAddress' | 'sessionId'>
          >
      ) => AuditLogDto;
    }
  }
}
