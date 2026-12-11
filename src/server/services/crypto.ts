import crypto from 'node:crypto';
import type { QuizQuestion, SignatureManifest } from '../../shared/types.ts';

const EPHEMERAL_FALLBACK_SECRET = crypto.randomBytes(32).toString('hex');

export function getSessionSecret(): string {
  const configured = process.env.SESSION_SECRET?.trim();
  return configured && configured.length >= 16 ? configured : EPHEMERAL_FALLBACK_SECRET;
}

export function sha256Hex(input: string): string {
  return crypto.createHash('sha256').update(input, 'utf8').digest('hex');
}

export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item)).join(',')}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  const entries = keys.map((key) => `${JSON.stringify(key)}:${canonicalJson(obj[key])}`);
  return `{${entries.join(',')}}`;
}

export function computeIcfContentHash(params: {
  protocolCode: string;
  version: string;
  title: string;
  contentMarkdown: string;
  quizQuestions: QuizQuestion[];
}): string {
  const canonical = canonicalJson({
    protocolCode: params.protocolCode,
    version: params.version,
    title: params.title,
    contentMarkdown: params.contentMarkdown,
    quizQuestions: params.quizQuestions,
  });
  return sha256Hex(canonical);
}

export function buildSignatureManifest(manifest: SignatureManifest): {
  manifestJson: string;
  manifestHash: string;
} {
  const manifestJson = canonicalJson(manifest);
  const manifestHash = sha256Hex(manifestJson);
  return { manifestJson, manifestHash };
}

export function verifySignatureManifest(
  manifestJson: string | null,
  storedHash: string | null,
  expectedIcfHash: string
): boolean | null {
  if (!manifestJson || !storedHash) {
    return null;
  }
  const recomputed = sha256Hex(manifestJson);
  if (recomputed !== storedHash) {
    return false;
  }
  try {
    const parsed = JSON.parse(manifestJson) as Partial<SignatureManifest>;
    if (parsed.icfVersionHash !== expectedIcfHash) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export interface AuditHashInput {
  eventId: string;
  timestampUtc: string;
  actorUserId: string | null;
  actorUsername: string | null;
  actorRole: string | null;
  entityType: string;
  entityId: string;
  subjectId: string | null;
  action: string;
  oldValue: string | null;
  newValue: string | null;
  reasonForChange: string | null;
  ipAddress: string | null;
  sessionId: string | null;
  prevHash: string;
}

export const GENESIS_AUDIT_HASH = '0'.repeat(64);

export function computeAuditRowHash(row: AuditHashInput): string {
  const payload = JSON.stringify([
    row.eventId,
    row.timestampUtc,
    row.actorUserId ?? null,
    row.actorUsername ?? null,
    row.actorRole ?? null,
    row.entityType,
    row.entityId,
    row.subjectId ?? null,
    row.action,
    row.oldValue ?? null,
    row.newValue ?? null,
    row.reasonForChange ?? null,
    row.ipAddress ?? null,
    row.sessionId ?? null,
    row.prevHash,
  ]);
  return sha256Hex(`${payload}|${row.prevHash}`);
}

export function signSessionToken(sessionId: string): string {
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(sessionId, 'utf8')
    .digest('hex');
  return `${sessionId}.${sig}`;
}

export function verifySessionToken(token: string): string | null {
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0) return null;
  const sessionId = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  if (!sessionId || !sig) return null;
  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(sessionId, 'utf8')
    .digest('hex');
  const sigBuf = Buffer.from(sig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return null;
  return sessionId;
}
