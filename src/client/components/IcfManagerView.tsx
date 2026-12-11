import { type FormEvent, useEffect, useState } from 'react';
import { CheckCircle2, FilePlus2, GitBranch, Pencil } from 'lucide-react';
import { ICF_STATUSES, type IcfVersionDto, type QuizQuestion } from '../../shared/types.ts';
import { ApiError, api } from '../api.ts';
import { MarkdownViewer } from './MarkdownViewer.tsx';
import { StatusBadge } from './StatusBadge.tsx';

interface IcfManagerViewProps {
  readOnly: boolean;
}

export function IcfManagerView({ readOnly }: IcfManagerViewProps) {
  const [icfs, setIcfs] = useState<IcfVersionDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [selectedIcf, setSelectedIcf] = useState<IcfVersionDto | null>(null);
  const [editMode, setEditMode] = useState(false);
  const [editTitle, setEditTitle] = useState('');
  const [editContent, setEditContent] = useState('');
  const [editReason, setEditReason] = useState('');
  const [editQuiz, setEditQuiz] = useState<QuizQuestion[]>([]);

  const [approveModalIcf, setApproveModalIcf] = useState<IcfVersionDto | null>(null);
  const [triggerMinorReconsent, setTriggerMinorReconsent] = useState(false);
  const [approveReason, setApproveReason] = useState('');

  const [versionModalBase, setVersionModalBase] = useState<IcfVersionDto | null>(null);
  const [versionBumpType, setVersionBumpType] = useState<'minor' | 'major'>('minor');
  const [versionReason, setVersionReason] = useState('');

  async function loadIcfs() {
    setLoading(true);
    setError(null);
    try {
      const res = await api.listIcfs();
      setIcfs(res.icfs);
      if (res.icfs.length > 0 && !selectedIcf) {
        setSelectedIcf(res.icfs[0]);
      } else if (selectedIcf) {
        const refreshed = res.icfs.find((item) => item.id === selectedIcf.id) ?? res.icfs[0] ?? null;
        setSelectedIcf(refreshed);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load ICF versions');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadIcfs();
  }, []);

  function startEditDraft(icf: IcfVersionDto) {
    setSelectedIcf(icf);
    setEditTitle(icf.title);
    setEditContent(icf.contentMarkdown);
    setEditReason(icf.reasonForChange ?? '');
    setEditQuiz(icf.quizQuestions);
    setEditMode(true);
    setError(null);
    setNotice(null);
  }

  async function handleSaveDraft(e: FormEvent) {
    e.preventDefault();
    if (!selectedIcf) return;
    setError(null);
    setNotice(null);
    try {
      const res = await api.updateIcfDraft(selectedIcf.id, {
        title: editTitle,
        contentMarkdown: editContent,
        quizQuestions: editQuiz,
        reasonForChange: editReason,
      });
      setEditMode(false);
      setNotice(`Saved draft ${res.icf.version} (Hash ${res.icf.contentHash.slice(0, 12)}...).`);
      await loadIcfs();
      setSelectedIcf(res.icf);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to update ICF draft');
    }
  }

  async function handleCreateVersion(e: FormEvent) {
    e.preventDefault();
    if (!versionModalBase) return;
    setError(null);
    setNotice(null);
    try {
      const res = await api.versionIcf(versionModalBase.id, {
        bumpType: versionBumpType,
        reasonForChange: versionReason,
      });
      setVersionModalBase(null);
      setVersionReason('');
      setNotice(`Created new ${versionBumpType} draft ${res.icf.version}.`);
      await loadIcfs();
      setSelectedIcf(res.icf);
      startEditDraft(res.icf);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to create ICF version');
    }
  }

  async function handleApproveDraft(e: FormEvent) {
    e.preventDefault();
    if (!approveModalIcf) return;
    setError(null);
    setNotice(null);
    try {
      const res = await api.approveIcf(approveModalIcf.id, {
        triggerReconsent: triggerMinorReconsent,
        reasonForChange: approveReason,
      });
      setApproveModalIcf(null);
      setTriggerMinorReconsent(false);
      setApproveReason('');
      setNotice(
        `Approved ${res.icf.version} as Active.${
          res.reconsentTriggered
            ? ` Flagged ${res.flaggedConsentCount} active subject record(s) for Re-Consent.`
            : ''
        }`
      );
      await loadIcfs();
      setSelectedIcf(res.icf);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to approve ICF draft');
    }
  }

  const currentActive = icfs.find(
    (item) => selectedIcf && item.protocolCode === selectedIcf.protocolCode && item.status === ICF_STATUSES.ACTIVE
  );
  const approveIsMajorJump =
    approveModalIcf && currentActive
      ? approveModalIcf.majorVersion > currentActive.majorVersion
      : false;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">
            Informed Consent Form Versions
          </h1>
          <p className="text-xs text-slate-600 mt-0.5">
            {readOnly
              ? 'Read-only protocol ICF registry. Only Sponsor Admin may draft, version, or approve ICFs.'
              : 'Semantic versioning with immutable approved documents and SHA-256 content hashes.'}
          </p>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          data-testid="icf-error-alert"
          aria-label="ICF management error"
          className="p-3 text-xs text-red-800 bg-red-50 border border-red-200 rounded"
        >
          {error}
        </div>
      )}

      {notice && (
        <div
          role="status"
          data-testid="icf-notice-alert"
          aria-label="ICF management notice"
          className="p-3 text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded"
        >
          {notice}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Version List */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-800">
            Protocol Versions ({icfs.length})
          </div>
          {loading ? (
            <div className="p-6 text-xs text-slate-500">Loading versions...</div>
          ) : (
            <div className="divide-y divide-slate-200">
              {icfs.map((icf) => (
                <div
                  key={icf.id}
                  onClick={() => {
                    setSelectedIcf(icf);
                    setEditMode(false);
                  }}
                  data-testid={`icf-row-${icf.version}`}
                  className={`p-4 cursor-pointer transition-colors ${
                    selectedIcf?.id === icf.id ? 'bg-blue-50/60' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <span className="font-mono text-sm font-semibold text-slate-900">
                      {icf.protocolCode} · {icf.version}
                    </span>
                    <StatusBadge status={icf.status} testId={`icf-status-${icf.version}`} />
                  </div>
                  <div className="text-xs font-medium text-slate-800 truncate">{icf.title}</div>
                  <div className="text-xs text-slate-500 mt-1 font-mono tabular-nums truncate">
                    Hash: {icf.contentHash.slice(0, 20)}...
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Selected ICF Inspector / Editor */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-lg p-6">
          {!selectedIcf ? (
            <div className="text-xs text-slate-500">Select an ICF version to inspect.</div>
          ) : editMode && !readOnly ? (
            <form onSubmit={handleSaveDraft} data-testid="icf-edit-form" className="space-y-4">
              <div className="flex items-center justify-between border-b border-slate-200 pb-3">
                <h2 className="text-sm font-bold text-slate-900">
                  Editing Draft {selectedIcf.version}
                </h2>
                <button
                  type="button"
                  onClick={() => setEditMode(false)}
                  className="text-xs text-slate-600 hover:text-slate-900 cursor-pointer"
                >
                  Cancel
                </button>
              </div>

              <div>
                <label htmlFor="icf-edit-title" className="block text-xs font-medium text-slate-700 mb-1">
                  Document Title
                </label>
                <input
                  id="icf-edit-title"
                  type="text"
                  required
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  data-testid="icf-edit-title-input"
                  aria-label="ICF document title"
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded"
                />
              </div>

              <div>
                <label htmlFor="icf-edit-content" className="block text-xs font-medium text-slate-700 mb-1">
                  ICF Markdown Content
                </label>
                <textarea
                  id="icf-edit-content"
                  rows={10}
                  required
                  value={editContent}
                  onChange={(e) => setEditContent(e.target.value)}
                  data-testid="icf-edit-content-input"
                  aria-label="ICF markdown content"
                  className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded"
                />
              </div>

              <div>
                <label htmlFor="icf-edit-reason" className="block text-xs font-medium text-slate-700 mb-1">
                  Reason For Change / Summary of Edits
                </label>
                <input
                  id="icf-edit-reason"
                  type="text"
                  value={editReason}
                  onChange={(e) => setEditReason(e.target.value)}
                  data-testid="icf-edit-reason-input"
                  aria-label="Reason for change"
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded"
                />
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="submit"
                  data-testid="icf-save-draft-btn"
                  aria-label="Save ICF draft"
                  className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded cursor-pointer"
                >
                  Save Draft Changes
                </button>
              </div>
            </form>
          ) : (
            <div className="space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4">
                <div>
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <h2 className="text-base font-bold text-slate-900">
                      {selectedIcf.protocolCode} · {selectedIcf.version}
                    </h2>
                    <StatusBadge status={selectedIcf.status} />
                  </div>
                  <p className="text-sm font-medium text-slate-800 mt-1">{selectedIcf.title}</p>
                  <p className="text-xs text-slate-500 mt-1 font-mono break-all">
                    SHA-256: {selectedIcf.contentHash}
                  </p>
                </div>

                {!readOnly && (
                  <div className="flex flex-wrap items-center gap-2">
                    {selectedIcf.status === ICF_STATUSES.DRAFT && (
                      <>
                        <button
                          type="button"
                          onClick={() => startEditDraft(selectedIcf)}
                          data-testid={`icf-edit-btn-${selectedIcf.version}`}
                          aria-label={`Edit draft ${selectedIcf.version}`}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded whitespace-nowrap cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Edit Draft</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setApproveModalIcf(selectedIcf);
                            setTriggerMinorReconsent(false);
                            setApproveReason('');
                          }}
                          data-testid={`icf-approve-btn-${selectedIcf.version}`}
                          aria-label={`Approve and activate ${selectedIcf.version}`}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded whitespace-nowrap cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Approve & Activate</span>
                        </button>
                      </>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        setVersionModalBase(selectedIcf);
                        setVersionBumpType('minor');
                        setVersionReason('');
                      }}
                      data-testid={`icf-new-version-btn-${selectedIcf.version}`}
                      aria-label={`Create new version from ${selectedIcf.version}`}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded whitespace-nowrap cursor-pointer"
                    >
                      <GitBranch className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Create New Version</span>
                    </button>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs text-slate-600 bg-slate-50 p-3 rounded border border-slate-200">
                <div>Created By: {selectedIcf.createdByName}</div>
                <div>Approved By: {selectedIcf.approvedByName ?? 'Pending Approval'}</div>
                <div className="col-span-2">
                  Change Summary: {selectedIcf.reasonForChange ?? '—'}
                </div>
              </div>

              <div className="max-h-96 overflow-y-auto border border-slate-200 rounded p-5 bg-white">
                <MarkdownViewer content={selectedIcf.contentMarkdown} />
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Create New Version Modal */}
      {versionModalBase && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Create New ICF Version"
          data-testid="create-version-modal"
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
        >
          <form
            onSubmit={handleCreateVersion}
            className="bg-white border border-slate-200 rounded-lg max-w-md w-full p-6 space-y-4"
          >
            <div className="flex items-center gap-2 text-slate-900">
              <FilePlus2 className="w-5 h-5 text-blue-700" aria-hidden="true" />
              <h3 className="text-base font-bold">
                Create New ICF Version from {versionModalBase.version}
              </h3>
            </div>
            <p className="text-xs text-slate-600">
              Approved ICF versions are immutable. Creating a new version spawns an editable Draft.
            </p>

            <div>
              <label htmlFor="version-bump-type" className="block text-xs font-medium text-slate-700 mb-1">
                Version Increment Type
              </label>
              <select
                id="version-bump-type"
                value={versionBumpType}
                onChange={(e) => setVersionBumpType(e.target.value as 'minor' | 'major')}
                data-testid="version-bump-select"
                aria-label="Version increment type"
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded bg-white"
              >
                <option value="minor">Minor Version (e.g. v1.0 → v1.1) — Administrative / Clarification</option>
                <option value="major">Major Version (e.g. v1.x → v2.0) — Auto-triggers Re-Consent</option>
              </select>
            </div>

            <div>
              <label htmlFor="version-reason" className="block text-xs font-medium text-slate-700 mb-1">
                Reason For New Version
              </label>
              <input
                id="version-reason"
                type="text"
                required
                value={versionReason}
                onChange={(e) => setVersionReason(e.target.value)}
                placeholder="e.g., Added updated risk disclosure for hepatotoxicity"
                data-testid="version-reason-input"
                aria-label="Reason for creating new ICF version"
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setVersionModalBase(null)}
                className="px-3 py-2 text-xs text-slate-700 border border-slate-300 rounded cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                data-testid="confirm-create-version-btn"
                aria-label="Confirm new ICF version creation"
                className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded cursor-pointer"
              >
                Create Draft Version
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Approve Draft Modal */}
      {approveModalIcf && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Approve and Activate ICF Version"
          data-testid="approve-icf-modal"
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
        >
          <form
            onSubmit={handleApproveDraft}
            className="bg-white border border-slate-200 rounded-lg max-w-md w-full p-6 space-y-4"
          >
            <h3 className="text-base font-bold text-slate-900">
              Approve & Activate {approveModalIcf.version}
            </h3>
            <p className="text-xs text-slate-600">
              Approving this version sets it to Approved/Active and marks any previous Active version as Superseded.
            </p>

            {approveIsMajorJump ? (
              <div className="p-3 text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded">
                Major version upgrade detected. All active subjects on prior versions will be automatically flagged as <strong>Re-Consent Required</strong>.
              </div>
            ) : (
              <label className="flex items-start gap-2 text-xs text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={triggerMinorReconsent}
                  onChange={(e) => setTriggerMinorReconsent(e.target.checked)}
                  data-testid="approve-trigger-reconsent-checkbox"
                  aria-label="Trigger re-consent for minor ICF version"
                  className="mt-0.5"
                />
                <span>
                  Explicitly flag active subjects as <strong>Re-Consent Required</strong> for this minor version (requires mandatory Reason For Change below)
                </span>
              </label>
            )}

            <div>
              <label htmlFor="approve-reason" className="block text-xs font-medium text-slate-700 mb-1">
                Reason For Change {triggerMinorReconsent ? '(Mandatory)' : '(Optional)'}
              </label>
              <input
                id="approve-reason"
                type="text"
                required={triggerMinorReconsent}
                value={approveReason}
                onChange={(e) => setApproveReason(e.target.value)}
                placeholder="e.g., IRB Amendment #2 approved"
                data-testid="approve-reason-input"
                aria-label="Approval reason for change"
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setApproveModalIcf(null)}
                className="px-3 py-2 text-xs text-slate-700 border border-slate-300 rounded cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                data-testid="confirm-approve-icf-btn"
                aria-label="Confirm ICF approval and activation"
                className="px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded cursor-pointer"
              >
                Approve & Activate
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
