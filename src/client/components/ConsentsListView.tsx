import { useEffect, useState } from 'react';
import { Eye, FileSignature, RefreshCw } from 'lucide-react';
import {
  CONSENT_STATUSES,
  type ConsentRecordDto,
  ICF_STATUSES,
  type IcfVersionDto,
  USER_ROLES,
  type UserRole,
} from '../../shared/types.ts';
import { ApiError, api } from '../api.ts';
import { ConsentDetailModal } from './ConsentDetailModal.tsx';
import { StatusBadge } from './StatusBadge.tsx';

interface ConsentsListViewProps {
  userRole: UserRole;
}

export function ConsentsListView({ userRole }: ConsentsListViewProps) {
  const [consents, setConsents] = useState<ConsentRecordDto[]>([]);
  const [activeIcf, setActiveIcf] = useState<IcfVersionDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [selectedConsentId, setSelectedConsentId] = useState<string | null>(null);

  async function loadConsents() {
    setLoading(true);
    setError(null);
    try {
      const consentsRes = await api.listConsents();
      setConsents(consentsRes.consents);

      if (userRole === USER_ROLES.INVESTIGATOR) {
        const icfRes = await api.listIcfs();
        setActiveIcf(icfRes.icfs.find((i) => i.status === ICF_STATUSES.ACTIVE) ?? null);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load consent records');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadConsents();
  }, [userRole]);

  async function handleReassignActiveIcf(consent: ConsentRecordDto) {
    if (!activeIcf) return;
    setError(null);
    setNotice(null);
    try {
      await api.assignConsent({
        subjectUserId: consent.subjectUserId,
        icfVersionId: activeIcf.id,
        supersedesConsentId: consent.id,
        reasonForChange: `Re-consent assigned for ${activeIcf.version}`,
      });
      setNotice(`Assigned ${activeIcf.version} for re-consent to ${consent.subjectCode}.`);
      await loadConsents();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to assign re-consent ICF');
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">
            {userRole === USER_ROLES.SUBJECT
              ? 'My Informed Consents'
              : userRole === USER_ROLES.INVESTIGATOR
              ? 'Site Subject Consents & Countersignatures'
              : 'Global Consent Oversight'}
          </h1>
          <p className="text-xs text-slate-600 mt-0.5">
            {userRole === USER_ROLES.SUBJECT
              ? 'Review assigned Informed Consent Forms, complete the comprehension check, and execute your 21 CFR Part 11 e-signature.'
              : userRole === USER_ROLES.INVESTIGATOR
              ? 'Monitor subject consent progress, apply Investigator countersignatures, and manage re-consent assignments.'
              : 'Read-only regulatory oversight across all enrolled subjects and cryptographic signature manifests.'}
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadConsents()}
          data-testid="refresh-consents-btn"
          aria-label="Refresh consent records"
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Refresh</span>
        </button>
      </div>

      {error && (
        <div
          role="alert"
          data-testid="consents-error-alert"
          aria-label="Consents error"
          className="p-3 text-xs text-red-800 bg-red-50 border border-red-200 rounded"
        >
          {error}
        </div>
      )}

      {notice && (
        <div
          role="status"
          data-testid="consents-notice-alert"
          aria-label="Consents notice"
          className="p-3 text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded"
        >
          {notice}
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse" data-testid="consents-table">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                <th className="py-2.5 px-4">Subject</th>
                <th className="py-2.5 px-4">Protocol & ICF</th>
                <th className="py-2.5 px-4">Status</th>
                <th className="py-2.5 px-4">Subject Signed UTC</th>
                <th className="py-2.5 px-4">Investigator Signed UTC</th>
                <th className="py-2.5 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {loading ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-500">
                    Loading consent records...
                  </td>
                </tr>
              ) : consents.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-500">
                    No consent records assigned yet.
                  </td>
                </tr>
              ) : (
                consents.map((c) => {
                  const needsReassign =
                    userRole === USER_ROLES.INVESTIGATOR &&
                    c.status === CONSENT_STATUSES.RECONSENT_REQUIRED &&
                    activeIcf &&
                    activeIcf.id !== c.icfVersionId;

                  const actionLabel =
                    userRole === USER_ROLES.SUBJECT &&
                    (c.status === CONSENT_STATUSES.ASSIGNED || c.status === CONSENT_STATUSES.QUIZ_PASSED)
                      ? 'Review & Sign'
                      : userRole === USER_ROLES.INVESTIGATOR &&
                        c.status === CONSENT_STATUSES.PENDING_COUNTERSIGNATURE
                      ? 'Countersign'
                      : 'Inspect / PDF';

                  return (
                    <tr key={c.id} className="hover:bg-slate-50" data-testid={`consent-row-${c.subjectCode}-${c.icfVersion}`}>
                      <td className="py-3 px-4">
                        <div className="font-mono font-semibold text-slate-900">{c.subjectCode}</div>
                        <div className="text-slate-600">{c.subjectName}</div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-mono font-medium text-slate-900">
                          {c.protocolCode} · {c.icfVersion}
                        </div>
                        <div className="text-slate-600 truncate max-w-xs">{c.icfTitle}</div>
                      </td>
                      <td className="py-3 px-4">
                        <StatusBadge status={c.status} testId={`consent-status-${c.id}`} />
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                        {c.subjectSignedAt ?? '—'}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                        {c.investigatorSignedAt ?? '—'}
                      </td>
                      <td className="py-3 px-4 text-right space-x-2 whitespace-nowrap">
                        {needsReassign && (
                          <button
                            type="button"
                            onClick={() => void handleReassignActiveIcf(c)}
                            data-testid={`reassign-active-icf-btn-${c.id}`}
                            aria-label={`Assign ${activeIcf.version} for re-consent to ${c.subjectCode}`}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-amber-900 bg-amber-50 hover:bg-amber-100 border border-amber-300 rounded cursor-pointer"
                          >
                            Assign {activeIcf.version}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setSelectedConsentId(c.id)}
                          data-testid={`open-consent-btn-${c.id}`}
                          aria-label={`${actionLabel} for ${c.subjectCode} ${c.icfVersion}`}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded cursor-pointer"
                        >
                          {actionLabel === 'Review & Sign' || actionLabel === 'Countersign' ? (
                            <FileSignature className="w-3.5 h-3.5" aria-hidden="true" />
                          ) : (
                            <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                          )}
                          <span>{actionLabel}</span>
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {selectedConsentId && (
        <ConsentDetailModal
          consentId={selectedConsentId}
          userRole={userRole}
          onClose={() => setSelectedConsentId(null)}
          onUpdated={() => void loadConsents()}
        />
      )}
    </div>
  );
}
