import type {
  AuditLogDto,
  AuditVerificationResult,
  ConsentRecordDto,
  IcfVersionDto,
  QuizQuestion,
  SafeUser,
} from '../shared/types.ts';

let authToken: string | null = null;
let onSessionExpiredCallback: (() => void) | null = null;

export function setAuthToken(token: string | null): void {
  authToken = token;
}

export function getAuthToken(): string | null {
  return authToken;
}

export function setSessionExpiredHandler(cb: (() => void) | null): void {
  onSessionExpiredCallback = cb;
}

export class ApiError extends Error {
  status: number;
  code: string;

  constructor(message: string, status: number, code: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (!headers.has('Content-Type') && init.body && typeof init.body === 'string') {
    headers.set('Content-Type', 'application/json');
  }
  if (authToken) {
    headers.set('Authorization', `Bearer ${authToken}`);
  }

  const res = await fetch(path, { ...init, headers });
  const contentType = res.headers.get('content-type') || '';

  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    let code = 'API_ERROR';
    if (contentType.includes('application/json')) {
      const payload = (await res.json()) as { error?: string; code?: string };
      if (payload.error) message = payload.error;
      if (payload.code) code = payload.code;
    }
    if (res.status === 401 && (code === 'SESSION_EXPIRED' || code === 'SESSION_REVOKED')) {
      onSessionExpiredCallback?.();
    }
    throw new ApiError(message, res.status, code);
  }

  return (await res.json()) as T;
}

export const api = {
  login(username: string, password: string) {
    return apiFetch<{
      token: string;
      user: SafeUser;
      inactivityTimeoutMs: number;
      lastActivityAt: string;
    }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    });
  },

  logout() {
    return apiFetch<{ ok: boolean }>('/api/auth/logout', { method: 'POST' });
  },

  keepalive() {
    return apiFetch<{ ok: boolean; lastActivityAt: string; inactivityTimeoutMs: number }>(
      '/api/auth/keepalive',
      { method: 'POST' }
    );
  },

  listIcfs() {
    return apiFetch<{ icfs: IcfVersionDto[] }>('/api/icfs');
  },

  createIcf(payload: {
    protocolCode: string;
    version: string;
    title: string;
    contentMarkdown: string;
    quizQuestions: QuizQuestion[];
    reasonForChange?: string;
  }) {
    return apiFetch<{ icf: IcfVersionDto }>('/api/icfs', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  updateIcfDraft(
    id: string,
    payload: {
      title: string;
      contentMarkdown: string;
      quizQuestions: QuizQuestion[];
      reasonForChange?: string;
    }
  ) {
    return apiFetch<{ icf: IcfVersionDto }>(`/api/icfs/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  versionIcf(
    id: string,
    payload: {
      bumpType: 'minor' | 'major';
      title?: string;
      contentMarkdown?: string;
      quizQuestions?: QuizQuestion[];
      reasonForChange?: string;
    }
  ) {
    return apiFetch<{ icf: IcfVersionDto }>(`/api/icfs/${id}/version`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  approveIcf(id: string, payload: { triggerReconsent?: boolean; reasonForChange?: string }) {
    return apiFetch<{ icf: IcfVersionDto; reconsentTriggered: boolean; flaggedConsentCount: number }>(
      `/api/icfs/${id}/approve`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  },

  listConsents() {
    return apiFetch<{ consents: ConsentRecordDto[] }>('/api/consents');
  },

  getConsentDetail(id: string) {
    return apiFetch<{ consent: ConsentRecordDto; auditTrail: AuditLogDto[] }>(`/api/consents/${id}`);
  },

  assignConsent(payload: {
    subjectUserId: string;
    icfVersionId?: string;
    supersedesConsentId?: string;
    reasonForChange?: string;
  }) {
    return apiFetch<{ consent: ConsentRecordDto }>('/api/consents/assign', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  markScrollComplete(consentId: string) {
    return apiFetch<{ consent: ConsentRecordDto }>(`/api/consents/${consentId}/scroll-complete`, {
      method: 'POST',
    });
  },

  submitQuizAttempt(consentId: string, answers: number[]) {
    return apiFetch<{
      passed: boolean;
      score: number;
      totalQuestions: number;
      attemptNumber: number;
      consent: ConsentRecordDto;
    }>(`/api/consents/${consentId}/quiz-attempt`, {
      method: 'POST',
      body: JSON.stringify({ answers }),
    });
  },

  signConsent(consentId: string, credential: string, signatureMeaning: string) {
    return apiFetch<{ consent: ConsentRecordDto }>(`/api/consents/${consentId}/sign`, {
      method: 'POST',
      body: JSON.stringify({ credential, signatureMeaning }),
    });
  },

  countersignConsent(consentId: string, credential: string, signatureMeaning: string) {
    return apiFetch<{ consent: ConsentRecordDto }>(`/api/consents/${consentId}/countersign`, {
      method: 'POST',
      body: JSON.stringify({ credential, signatureMeaning }),
    });
  },

  flagReconsent(consentId: string, reasonForChange: string) {
    return apiFetch<{ consent: ConsentRecordDto }>(`/api/consents/${consentId}/flag-reconsent`, {
      method: 'POST',
      body: JSON.stringify({ reasonForChange }),
    });
  },

  withdrawConsent(consentId: string, reasonForChange: string) {
    return apiFetch<{ consent: ConsentRecordDto }>(`/api/consents/${consentId}/withdraw`, {
      method: 'POST',
      body: JSON.stringify({ reasonForChange }),
    });
  },

  async downloadConsentPdf(consentId: string, filename: string): Promise<void> {
    const headers = new Headers();
    if (authToken) {
      headers.set('Authorization', `Bearer ${authToken}`);
    }
    const res = await fetch(`/api/consents/${consentId}/pdf`, { headers });
    if (!res.ok) {
      let message = 'Failed to export PDF';
      try {
        const err = (await res.json()) as { error?: string };
        if (err.error) message = err.error;
      } catch {
        // ignore
      }
      throw new ApiError(message, res.status, 'PDF_EXPORT_ERROR');
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  },

  listUsers() {
    return apiFetch<{ users: SafeUser[] }>('/api/admin/users');
  },

  unlockUser(userId: string, reasonForChange: string) {
    return apiFetch<{ user: SafeUser }>(`/api/admin/users/${userId}/unlock`, {
      method: 'POST',
      body: JSON.stringify({ reasonForChange }),
    });
  },

  enrollSubject(payload: {
    username: string;
    fullName: string;
    password: string;
    pin: string;
    subjectCode?: string;
  }) {
    return apiFetch<{ user: SafeUser }>('/api/admin/subjects/enroll', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  listAuditLogs(filters: { subjectId?: string; action?: string }) {
    const params = new URLSearchParams();
    if (filters.subjectId) params.set('subjectId', filters.subjectId);
    if (filters.action && filters.action !== 'ALL') params.set('action', filters.action);
    const qs = params.toString();
    return apiFetch<{ logs: AuditLogDto[]; availableActions: string[] }>(
      `/api/audit-logs${qs ? `?${qs}` : ''}`
    );
  },

  verifyAuditChain() {
    return apiFetch<{ verification: AuditVerificationResult }>('/api/audit-logs/verify', {
      method: 'POST',
    });
  },
};
