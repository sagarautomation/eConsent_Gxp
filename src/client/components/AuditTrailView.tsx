import { useEffect, useState } from 'react';
import { RefreshCw, ShieldAlert, ShieldCheck } from 'lucide-react';
import type { AuditLogDto, AuditVerificationResult } from '../../shared/types.ts';
import { ApiError, api } from '../api.ts';

export function AuditTrailView() {
  const [logs, setLogs] = useState<AuditLogDto[]>([]);
  const [availableActions, setAvailableActions] = useState<string[]>([]);
  const [subjectFilter, setSubjectFilter] = useState('');
  const [actionFilter, setActionFilter] = useState('ALL');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [verification, setVerification] = useState<AuditVerificationResult | null>(null);

  async function loadLogs(subj = subjectFilter, act = actionFilter) {
    setLoading(true);
    setError(null);
    try {
      const res = await api.listAuditLogs({
        subjectId: subj.trim() || undefined,
        action: act !== 'ALL' ? act : undefined,
      });
      setLogs(res.logs);
      setAvailableActions(res.availableActions);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load audit trail');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadLogs('', 'ALL');
  }, []);

  async function handleVerifyChain() {
    setVerifying(true);
    setError(null);
    try {
      const res = await api.verifyAuditChain();
      setVerification(res.verification);
      await loadLogs();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Audit chain verification failed');
    } finally {
      setVerifying(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">
            Immutable Audit Trail Viewer
          </h1>
          <p className="text-xs text-slate-600 mt-0.5">
            21 CFR Part 11 append-only cryptographic ledger with SHA-256 hash chaining.
          </p>
        </div>

        <button
          type="button"
          onClick={handleVerifyChain}
          disabled={verifying}
          data-testid="verify-audit-chain-btn"
          aria-label="Verify Audit Chain Integrity"
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded whitespace-nowrap cursor-pointer"
        >
          <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{verifying ? 'Verifying Chain...' : 'Verify Audit Chain Integrity'}</span>
        </button>
      </div>

      {verification && (
        <div
          role="status"
          data-testid="audit-verification-result"
          aria-label="Audit chain verification result"
          className={`p-4 border rounded-lg flex items-start gap-3 ${
            verification.valid
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-900'
          }`}
        >
          {verification.valid ? (
            <ShieldCheck className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" aria-hidden="true" />
          ) : (
            <ShieldAlert className="w-5 h-5 text-red-700 shrink-0 mt-0.5" aria-hidden="true" />
          )}
          <div className="text-xs space-y-1">
            <div className="font-bold">
              {verification.valid ? 'INTEGRITY CHECK PASSED' : 'TAMPER / CHAIN BREAK DETECTED'}
            </div>
            <div>{verification.details}</div>
            <div className="font-mono tabular-nums text-slate-600">
              Verified {verification.verifiedCount} / {verification.totalEvents} events · Checked UTC: {verification.verifiedAtUtc}
            </div>
          </div>
        </div>
      )}

      {error && (
        <div
          role="alert"
          data-testid="audit-error-alert"
          aria-label="Audit trail error"
          className="p-3 text-xs text-red-800 bg-red-50 border border-red-200 rounded"
        >
          {error}
        </div>
      )}

      {/* Filter Toolbar */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-wrap items-end gap-4">
        <div className="w-full sm:w-56">
          <label htmlFor="audit-filter-subject" className="block text-xs font-medium text-slate-700 mb-1">
            Filter by Subject ID
          </label>
          <input
            id="audit-filter-subject"
            type="text"
            value={subjectFilter}
            onChange={(e) => {
              const next = e.target.value;
              setSubjectFilter(next);
              void loadLogs(next, actionFilter);
            }}
            placeholder="e.g. SUBJ-001"
            data-testid="audit-filter-subject"
            aria-label="Filter audit logs by Subject ID"
            className="w-full px-3 py-1.5 text-xs bg-white border border-slate-300 rounded font-mono"
          />
        </div>

        <div className="w-full sm:w-64">
          <label htmlFor="audit-filter-action" className="block text-xs font-medium text-slate-700 mb-1">
            Filter by Action
          </label>
          <select
            id="audit-filter-action"
            value={actionFilter}
            onChange={(e) => {
              const next = e.target.value;
              setActionFilter(next);
              void loadLogs(subjectFilter, next);
            }}
            data-testid="audit-filter-action"
            aria-label="Filter audit logs by Action"
            className="w-full px-3 py-1.5 text-xs bg-white border border-slate-300 rounded"
          >
            <option value="ALL">All Actions</option>
            {availableActions.map((act) => (
              <option key={act} value={act}>
                {act}
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          onClick={() => void loadLogs()}
          data-testid="audit-refresh-btn"
          aria-label="Refresh audit trail"
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-300 rounded cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Refresh</span>
        </button>
      </div>

      {/* Audit Ledger Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse" data-testid="audit-logs-table">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                <th className="py-2.5 px-3">Seq</th>
                <th className="py-2.5 px-3">UTC Timestamp</th>
                <th className="py-2.5 px-3">Actor</th>
                <th className="py-2.5 px-3">Subject ID</th>
                <th className="py-2.5 px-3">Action</th>
                <th className="py-2.5 px-3">Entity</th>
                <th className="py-2.5 px-3">Reason For Change</th>
                <th className="py-2.5 px-3">Row Hash</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {loading ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-slate-500">
                    Loading audit events...
                  </td>
                </tr>
              ) : logs.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-slate-500">
                    No audit events match the active filters.
                  </td>
                </tr>
              ) : (
                logs.map((row) => (
                  <tr key={row.eventId} className="hover:bg-slate-50 align-top">
                    <td className="py-2.5 px-3 font-mono tabular-nums text-slate-600">
                      #{row.seq}
                    </td>
                    <td className="py-2.5 px-3 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                      {row.timestampUtc}
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="font-medium text-slate-900">
                        {row.actorUsername ?? 'system'}
                      </div>
                      <div className="text-[11px] text-slate-500">{row.actorRole ?? '—'}</div>
                    </td>
                    <td className="py-2.5 px-3 font-mono text-slate-800 whitespace-nowrap">
                      {row.subjectId ?? '—'}
                    </td>
                    <td className="py-2.5 px-3 font-mono font-semibold text-slate-900 whitespace-nowrap">
                      {row.action}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-slate-600">
                      <div>{row.entityType}</div>
                      <div className="text-[11px] text-slate-400 truncate max-w-[140px]">
                        {row.entityId}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-slate-700 max-w-xs">
                      {row.reasonForChange ?? '—'}
                    </td>
                    <td className="py-2.5 px-3 font-mono tabular-nums text-slate-500 whitespace-nowrap">
                      {row.rowHash.slice(0, 14)}...
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
