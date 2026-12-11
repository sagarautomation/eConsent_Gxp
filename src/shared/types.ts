export const USER_ROLES = {
  SPONSOR_ADMIN: 'SPONSOR_ADMIN',
  INVESTIGATOR: 'INVESTIGATOR',
  SUBJECT: 'SUBJECT',
} as const;

export type UserRole = (typeof USER_ROLES)[keyof typeof USER_ROLES];

export const ROLE_LABELS: Record<UserRole, string> = {
  SPONSOR_ADMIN: 'Sponsor / Regulatory Admin',
  INVESTIGATOR: 'Site Investigator (CRC)',
  SUBJECT: 'Trial Subject',
};

export const ICF_STATUSES = {
  DRAFT: 'DRAFT',
  ACTIVE: 'ACTIVE',
  SUPERSEDED: 'SUPERSEDED',
} as const;

export type IcfStatus = (typeof ICF_STATUSES)[keyof typeof ICF_STATUSES];

export const CONSENT_STATUSES = {
  ASSIGNED: 'ASSIGNED',
  QUIZ_PASSED: 'QUIZ_PASSED',
  PENDING_COUNTERSIGNATURE: 'PENDING_COUNTERSIGNATURE',
  CONSENTED: 'CONSENTED',
  RECONSENT_REQUIRED: 'RECONSENT_REQUIRED',
  WITHDRAWN: 'WITHDRAWN',
} as const;

export type ConsentStatus = (typeof CONSENT_STATUSES)[keyof typeof CONSENT_STATUSES];

export const SIGNATURE_MEANINGS = {
  SUBJECT: 'I voluntarily consent to participate',
  INVESTIGATOR: 'I verify informed consent was obtained prior to study procedures',
} as const;

export interface QuizQuestion {
  id: string;
  question: string;
  options: string[];
  correctIndex: number;
}

export interface QuizQuestionPublic {
  id: string;
  question: string;
  options: string[];
}

export interface SignatureManifest {
  consentRecordId: string;
  userId: string;
  fullName: string;
  role: UserRole;
  timestampUtc: string;
  sessionId: string;
  ipAddress: string;
  icfVersionId: string;
  icfVersion: string;
  icfVersionHash: string;
  signatureMeaning: string;
}

export interface SafeUser {
  id: string;
  username: string;
  fullName: string;
  role: UserRole;
  subjectCode: string | null;
  siteId: string | null;
  isLocked: boolean;
  failedLoginAttempts: number;
  lockedAt: string | null;
  createdAt: string;
}

export interface IcfVersionDto {
  id: string;
  protocolCode: string;
  version: string;
  majorVersion: number;
  minorVersion: number;
  title: string;
  contentMarkdown: string;
  quizQuestions: QuizQuestion[];
  status: IcfStatus;
  contentHash: string;
  reconsentRequiredOnApproval: boolean;
  reasonForChange: string | null;
  createdByUserId: string;
  createdByName: string;
  approvedByUserId: string | null;
  approvedByName: string | null;
  approvedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface QuizAttemptDto {
  id: string;
  consentRecordId: string;
  attemptNumber: number;
  score: number;
  totalQuestions: number;
  passed: boolean;
  submittedAt: string;
}

export interface SignatureVerificationResult {
  subjectSignatureValid: boolean | null;
  investigatorSignatureValid: boolean | null;
  icfHashValid: boolean;
}

export interface ConsentRecordDto {
  id: string;
  protocolCode: string;
  subjectUserId: string;
  subjectName: string;
  subjectUsername: string;
  subjectCode: string;
  icfVersionId: string;
  icfVersion: string;
  icfTitle: string;
  icfStatus: IcfStatus;
  icfContentMarkdown: string;
  icfContentHash: string;
  quizQuestions: QuizQuestionPublic[];
  status: ConsentStatus;
  assignedByUserId: string;
  assignedByName: string;
  assignedAt: string;
  scrolledCompletedAt: string | null;
  quizPassedAt: string | null;
  subjectSignedAt: string | null;
  subjectSignatureMeaning: string | null;
  subjectSignatureHash: string | null;
  subjectSignatureManifest: string | null;
  investigatorUserId: string | null;
  investigatorName: string | null;
  investigatorSignedAt: string | null;
  investigatorSignatureMeaning: string | null;
  investigatorSignatureHash: string | null;
  investigatorSignatureManifest: string | null;
  reconsentRequired: boolean;
  reasonForChange: string | null;
  supersedesConsentId: string | null;
  updatedAt: string;
  quizAttempts: QuizAttemptDto[];
  verification?: SignatureVerificationResult;
}

export interface AuditLogDto {
  seq: number;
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
  rowHash: string;
}

export interface AuditVerificationResult {
  valid: boolean;
  totalEvents: number;
  verifiedCount: number;
  brokenAtSeq: number | null;
  brokenAtEventId: string | null;
  details: string;
  verifiedAtUtc: string;
}

export function parseSemver(version: string): { major: number; minor: number } | null {
  const match = /^v(\d+)\.(\d+)$/.exec(version.trim());
  if (!match) return null;
  return {
    major: Number.parseInt(match[1], 10),
    minor: Number.parseInt(match[2], 10),
  };
}
