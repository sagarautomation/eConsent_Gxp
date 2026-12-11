import { type FormEvent, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileCheck2,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  type AuditLogDto,
  CONSENT_STATUSES,
  type ConsentRecordDto,
  SIGNATURE_MEANINGS,
  USER_ROLES,
  type UserRole,
} from '../../shared/types.ts';
import { ApiError, api } from '../api.ts';
import { MarkdownViewer } from './MarkdownViewer.tsx';
import { StatusBadge } from './StatusBadge.tsx';

interface ConsentDetailModalProps {
  consentId: string;
  userRole: UserRole;
  onClose: () => void;
  onUpdated: () => void;
}

export function ConsentDetailModal({
  consentId,
  userRole,
  onClose,
  onUpdated,
}: ConsentDetailModalProps) {
  const [consent, setConsent] = useState<ConsentRecordDto | null>(null);
  const [auditTrail, setAuditTrail] = useState<AuditLogDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [step, setStep] = useState<'review' | 'quiz' | 'sign'>('review');
  const [quizAnswers, setQuizAnswers] = useState<Record<number, number>>({});
  const [submittingQuiz, setSubmittingQuiz] = useState(false);

  const [subjectCredential, setSubjectCredential] = useState('');
  const [subjectMeaning, setSubjectMeaning] = useState('');
  const [submittingSign, setSubmittingSign] = useState(false);

  const [invCredential, setInvCredential] = useState('');
  const [invMeaning, setInvMeaning] = useState('');
  const [submittingCountersign, setSubmittingCountersign] = useState(false);

  const [showWithdraw, setShowWithdraw] = useState(false);
  const [withdrawReason, setWithdrawReason] = useState('');
  const [showFlagReconsent, setShowFlagReconsent] = useState(false);
  const [reconsentReason, setReconsentReason] = useState('');
  const [exportingPdf, setExportingPdf] = useState(false);

  const scrollBoxRef = useRef<HTMLDivElement | null>(null);
  const markingScrollRef = useRef(false);

  async function loadDetail() {
    setLoading(true);
    setError(null);
    try {
      const data = await api.getConsentDetail(consentId);
      setConsent(data.consent);
      setAuditTrail(data.auditTrail);
      if (data.consent.status === CONSENT_STATUSES.QUIZ_PASSED) {
        setStep('sign');
      } else {
        setStep('review');
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load consent record');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadDetail();
  }, [consentId]);

  async function triggerScrollComplete() {
    if (!consent || consent.scrolledCompletedAt || markingScrollRef.current) return;
    if (userRole !== USER_ROLES.SUBJECT) return;
    if (consent.status !== CONSENT_STATUSES.ASSIGNED && consent.status !== CONSENT_STATUSES.QUIZ_PASSED) {
      return;
    }
    markingScrollRef.current = true;
    try {
      const res = await api.markScrollComplete(consent.id);
      setConsent(res.consent);
      onUpdated();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to record scroll completion');
    } finally {
      markingScrollRef.current = false;
    }
  }

  function handleDocumentScroll() {
    const el = scrollBoxRef.current;
    if (!el) return;
    if (el.scrollTop + el.clientHeight >= el.scrollHeight - 24) {
      void triggerScrollComplete();
    }
  }

  useEffect(() => {
    const el = scrollBoxRef.current;
    if (!el || !consent || consent.scrolledCompletedAt) return;
    if (el.scrollHeight <= el.clientHeight + 4) {
      void triggerScrollComplete();
    }
  }, [consent?.id, consent?.scrolledCompletedAt]);

  async function handleQuizSubmit(e: FormEvent) {
    e.preventDefault();
    if (!consent) return;
    const answerArray = consent.quizQuestions.map((_, idx) => quizAnswers[idx]);
    if (answerArray.some((a) => a === undefined)) {
      setError('Please select an answer for all 3 comprehension questions.');
      return;
    }
    setError(null);
    setNotice(null);
    setSubmittingQuiz(true);
    try {
      const res = await api.submitQuizAttempt(consent.id, answerArray);
      setConsent(res.consent);
      onUpdated();
      if (res.passed) {
        setNotice(`Comprehension check passed (${res.score}/${res.totalQuestions}). You may now proceed to e-signature.`);
        setStep('sign');
      } else {
        setError(
          `Attempt #${res.attemptNumber} scored ${res.score}/${res.totalQuestions}. 100% (3/3) is required. Please review the ICF and try again.`
        );
      }
      await loadDetail();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to submit comprehension check');
    } finally {
      setSubmittingQuiz(false);
    }
  }

  async function handleSubjectSign(e: FormEvent) {
    e.preventDefault();
    if (!consent) return;
    setError(null);
    setNotice(null);
    setSubmittingSign(true);
    try {
      await api.signConsent(consent.id, subjectCredential, subjectMeaning);
      setSubjectCredential('');
      setNotice('Electronic signature executed and cryptographically sealed. Pending Investigator countersignature.');
      onUpdated();
      await loadDetail();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to execute e-signature');
    } finally {
      setSubmittingSign(false);
    }
  }

  async function handleInvestigatorCountersign(e: FormEvent) {
    e.preventDefault();
    if (!consent) return;
    setError(null);
    setNotice(null);
    setSubmittingCountersign(true);
    try {
      await api.countersignConsent(consent.id, invCredential, invMeaning);
      setInvCredential('');
      setNotice('Investigator countersignature applied. Consent record is now fully executed.');
      onUpdated();
      await loadDetail();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to apply countersignature');
    } finally {
      setSubmittingCountersign(false);
    }
  }

  async function handleWithdraw(e: FormEvent) {
    e.preventDefault();
    if (!consent) return;
    setError(null);
    setNotice(null);
    try {
      await api.withdrawConsent(consent.id, withdrawReason);
      setShowWithdraw(false);
      setWithdrawReason('');
      setNotice('Consent withdrawn and logged to the immutable audit trail.');
      onUpdated();
      await loadDetail();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to withdraw consent');
    }
  }

  async function handleFlagReconsent(e: FormEvent) {
    e.preventDefault();
    if (!consent) return;
    setError(null);
    setNotice(null);
    try {
      await api.flagReconsent(consent.id, reconsentReason);
      setShowFlagReconsent(false);
      setReconsentReason('');
      setNotice('Subject flagged as Re-Consent Required.');
      onUpdated();
      await loadDetail();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to flag re-consent');
    }
  }

  async function handleExportPdf() {
    if (!consent) return;
    setExportingPdf(true);
    setError(null);
    try {
      await api.downloadConsentPdf(
        consent.id,
        `eConsent_${consent.subjectCode}_${consent.icfVersion}.pdf`
      );
      setNotice('Audit-ready PDF downloaded and export event recorded.');
      await loadDetail();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'PDF export failed');
    } finally {
      setExportingPdf(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Consent Record Detail Workspace"
      data-testid="consent-detail-modal"
      className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto"
    >
      <div className="bg-white border border-slate-200 rounded-lg w-full max-w-5xl max-h-[92vh] flex flex-col overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4 bg-slate-50">
          <div className="min-w-0">
            <div className="flex items-center gap-3 flex-wrap">
              <h2 className="text-base font-bold text-slate-900 truncate">
                {consent ? `${consent.protocolCode} · ${consent.icfTitle}` : 'Loading Consent Record...'}
              </h2>
              {consent && <StatusBadge status={consent.status} testId="modal-consent-status-badge" />}
            </div>
            {consent && (
              <p className="text-xs text-slate-600 mt-1 font-mono tabular-nums">
                Subject: {consent.subjectCode} ({consent.subjectName}) · ICF {consent.icfVersion} · Hash {consent.icfContentHash.slice(0, 16)}...
              </p>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {consent && (
              <button
                type="button"
                onClick={handleExportPdf}
                disabled={exportingPdf}
                data-testid="export-pdf-btn"
                aria-label="Download audit-ready consent PDF"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded whitespace-nowrap cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{exportingPdf ? 'Exporting...' : 'Export PDF'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              data-testid="close-consent-modal-btn"
              aria-label="Close consent detail modal"
              className="p-1.5 text-slate-500 hover:text-slate-900 rounded hover:bg-slate-200 cursor-pointer"
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {loading && (
            <div className="py-12 text-center text-sm text-slate-500">
              Loading consent record and cryptographic verification...
            </div>
          )}

          {error && (
            <div
              role="alert"
              data-testid="consent-modal-error"
              aria-label="Consent action error"
              className="p-3 text-xs text-red-800 bg-red-50 border border-red-200 rounded"
            >
              {error}
            </div>
          )}

          {notice && (
            <div
              role="status"
              data-testid="consent-modal-notice"
              aria-label="Consent action confirmation"
              className="p-3 text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded"
            >
              {notice}
            </div>
          )}

          {consent && !loading && (
            <>
              {/* Subject Consent Workflow */}
              {userRole === USER_ROLES.SUBJECT &&
                (consent.status === CONSENT_STATUSES.ASSIGNED ||
                  consent.status === CONSENT_STATUSES.QUIZ_PASSED) && (
                  <div className="space-y-4">
                    <div className="flex items-center gap-2 border-b border-slate-200 pb-3">
                      <button
                        type="button"
                        onClick={() => setStep('review')}
                        data-testid="subject-step-review-tab"
                        aria-label="Step 1: Review Informed Consent Form"
                        className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap cursor-pointer ${
                          step === 'review'
                            ? 'bg-blue-700 text-white'
                            : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                        }`}
                      >
                        1. Review ICF Document
                      </button>
                      <button
                        type="button"
                        disabled={!consent.scrolledCompletedAt}
                        onClick={() => setStep('quiz')}
                        data-testid="subject-step-quiz-tab"
                        aria-label="Step 2: Comprehension Check"
                        className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap disabled:opacity-40 cursor-pointer ${
                          step === 'quiz'
                            ? 'bg-blue-700 text-white'
                            : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                        }`}
                      >
                        2. Comprehension Check
                      </button>
                      <button
                        type="button"
                        disabled={!consent.quizPassedAt}
                        onClick={() => setStep('sign')}
                        data-testid="subject-step-sign-tab"
                        aria-label="Step 3: E-Signature Ceremony"
                        className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap disabled:opacity-40 cursor-pointer ${
                          step === 'sign'
                            ? 'bg-blue-700 text-white'
                            : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                        }`}
                      >
                        3. 21 CFR Part 11 E-Signature
                      </button>
                    </div>

                    {step === 'review' && (
                      <div className="space-y-3">
                        <div className="flex items-center justify-between text-xs text-slate-600">
                          <span>
                            Please read and scroll to the bottom of the Informed Consent Form to unlock the comprehension check.
                          </span>
                          <span
                            data-testid="scroll-status-indicator"
                            aria-label="Document scroll completion status"
                            className={`font-medium ${
                              consent.scrolledCompletedAt ? 'text-emerald-700' : 'text-amber-700'
                            }`}
                          >
                            {consent.scrolledCompletedAt ? 'Full Document Reviewed' : 'Scroll to Bottom Required'}
                          </span>
                        </div>

                        <div
                          ref={scrollBoxRef}
                          onScroll={handleDocumentScroll}
                          tabIndex={0}
                          data-testid="icf-scroll-container"
                          aria-label="Informed Consent Form scrollable document"
                          className="h-72 overflow-y-auto border border-slate-300 rounded p-5 bg-white"
                        >
                          <MarkdownViewer content={consent.icfContentMarkdown} />
                          <div className="mt-6 pt-3 border-t border-slate-200 text-xs text-slate-500 font-mono">
                            End of Informed Consent Form · Version {consent.icfVersion} · SHA-256 {consent.icfContentHash}
                          </div>
                        </div>

                        <div className="flex justify-end">
                          <button
                            type="button"
                            disabled={!consent.scrolledCompletedAt}
                            onClick={() => setStep('quiz')}
                            data-testid="proceed-to-quiz-btn"
                            aria-label="Proceed to Comprehension Check"
                            className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-40 disabled:cursor-not-allowed rounded whitespace-nowrap cursor-pointer"
                          >
                            Proceed to Comprehension Check
                          </button>
                        </div>
                      </div>
                    )}

                    {step === 'quiz' && (
                      <form onSubmit={handleQuizSubmit} data-testid="quiz-form" className="space-y-4">
                        <div className="text-xs text-slate-600">
                          Answer all 3 questions accurately (100% score required). Every attempt is recorded in the GxP audit log.
                        </div>

                        {consent.quizQuestions.map((q, qIdx) => (
                          <fieldset
                            key={q.id}
                            className="border border-slate-200 rounded p-4 space-y-2.5 bg-slate-50/50"
                          >
                            <legend className="text-sm font-semibold text-slate-900 px-1">
                              {qIdx + 1}. {q.question}
                            </legend>
                            <div className="space-y-2">
                              {q.options.map((opt, oIdx) => (
                                <label
                                  key={oIdx}
                                  className="flex items-start gap-2.5 text-xs text-slate-800 cursor-pointer p-2 rounded hover:bg-white border border-transparent hover:border-slate-200"
                                >
                                  <input
                                    type="radio"
                                    name={`quiz-q-${qIdx}`}
                                    value={oIdx}
                                    checked={quizAnswers[qIdx] === oIdx}
                                    onChange={() =>
                                      setQuizAnswers((prev) => ({ ...prev, [qIdx]: oIdx }))
                                    }
                                    data-testid={`quiz-q${qIdx}-opt${oIdx}`}
                                    aria-label={`Question ${qIdx + 1} option ${oIdx + 1}: ${opt}`}
                                    className="mt-0.5 text-blue-700 focus:ring-blue-600"
                                  />
                                  <span>{opt}</span>
                                </label>
                              ))}
                            </div>
                          </fieldset>
                        ))}

                        <div className="flex items-center justify-between pt-2">
                          <span className="text-xs text-slate-500 tabular-nums">
                            Prior Attempts: {consent.quizAttempts.length}
                          </span>
                          <button
                            type="submit"
                            disabled={submittingQuiz}
                            data-testid="quiz-submit-btn"
                            aria-label="Submit comprehension check answers"
                            className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded whitespace-nowrap cursor-pointer"
                          >
                            {submittingQuiz ? 'Grading...' : 'Submit Comprehension Check'}
                          </button>
                        </div>
                      </form>
                    )}

                    {step === 'sign' && (
                      <form
                        onSubmit={handleSubjectSign}
                        data-testid="subject-esign-form"
                        className="border border-slate-200 rounded p-5 space-y-4 bg-slate-50"
                      >
                        <div>
                          <h3 className="text-sm font-bold text-slate-900">
                            21 CFR Part 11 Electronic Signature Ceremony
                          </h3>
                          <p className="text-xs text-slate-600 mt-1">
                            Re-enter your account password or signing PIN and explicitly select the signature meaning to cryptographically bind your consent to ICF {consent.icfVersion}.
                          </p>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                          <div>
                            <label
                              htmlFor="subject-esign-meaning"
                              className="block text-xs font-medium text-slate-700 mb-1"
                            >
                              Signature Meaning
                            </label>
                            <select
                              id="subject-esign-meaning"
                              required
                              value={subjectMeaning}
                              onChange={(e) => setSubjectMeaning(e.target.value)}
                              data-testid="subject-esign-meaning-select"
                              aria-label="Subject signature meaning"
                              className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded text-slate-900"
                            >
                              <option value="">Select signature meaning...</option>
                              <option value={SIGNATURE_MEANINGS.SUBJECT}>
                                {SIGNATURE_MEANINGS.SUBJECT}
                              </option>
                            </select>
                          </div>

                          <div>
                            <label
                              htmlFor="subject-esign-credential"
                              className="block text-xs font-medium text-slate-700 mb-1"
                            >
                              Password or Signing PIN
                            </label>
                            <input
                              id="subject-esign-credential"
                              type="password"
                              required
                              value={subjectCredential}
                              onChange={(e) => setSubjectCredential(e.target.value)}
                              placeholder="Enter PIN (e.g. 3333) or Password"
                              data-testid="subject-esign-credential-input"
                              aria-label="Subject re-authentication password or signing PIN"
                              className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded text-slate-900"
                            />
                          </div>
                        </div>

                        <div className="flex justify-end">
                          <button
                            type="submit"
                            disabled={submittingSign || consent.status !== CONSENT_STATUSES.QUIZ_PASSED}
                            data-testid="subject-esign-submit-btn"
                            aria-label="Execute subject electronic signature"
                            className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded whitespace-nowrap cursor-pointer"
                          >
                            {submittingSign ? 'Signing...' : 'Execute Electronic Signature'}
                          </button>
                        </div>
                      </form>
                    )}
                  </div>
                )}

              {/* Investigator Countersignature Ceremony */}
              {userRole === USER_ROLES.INVESTIGATOR &&
                consent.status === CONSENT_STATUSES.PENDING_COUNTERSIGNATURE && (
                  <form
                    onSubmit={handleInvestigatorCountersign}
                    data-testid="investigator-countersign-form"
                    className="border border-amber-300 bg-amber-50/40 rounded p-5 space-y-4"
                  >
                    <div>
                      <h3 className="text-sm font-bold text-slate-900">
                        Investigator Countersignature Required
                      </h3>
                      <p className="text-xs text-slate-700 mt-1">
                        Verify subject {consent.subjectCode} ({consent.subjectName}) completed review and passed comprehension, then apply your 21 CFR Part 11 countersignature.
                      </p>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
                        <label
                          htmlFor="inv-countersign-meaning"
                          className="block text-xs font-medium text-slate-700 mb-1"
                        >
                          Countersignature Meaning
                        </label>
                        <select
                          id="inv-countersign-meaning"
                          required
                          value={invMeaning}
                          onChange={(e) => setInvMeaning(e.target.value)}
                          data-testid="investigator-countersign-meaning-select"
                          aria-label="Investigator countersignature meaning"
                          className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded text-slate-900"
                        >
                          <option value="">Select countersignature meaning...</option>
                          <option value={SIGNATURE_MEANINGS.INVESTIGATOR}>
                            {SIGNATURE_MEANINGS.INVESTIGATOR}
                          </option>
                        </select>
                      </div>

                      <div>
                        <label
                          htmlFor="inv-countersign-credential"
                          className="block text-xs font-medium text-slate-700 mb-1"
                        >
                          Investigator Password or Signing PIN
                        </label>
                        <input
                          id="inv-countersign-credential"
                          type="password"
                          required
                          value={invCredential}
                          onChange={(e) => setInvCredential(e.target.value)}
                          placeholder="Enter PIN (e.g. 2222) or Password"
                          data-testid="investigator-countersign-credential-input"
                          aria-label="Investigator re-authentication password or signing PIN"
                          className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded text-slate-900"
                        />
                      </div>
                    </div>

                    <div className="flex justify-end">
                      <button
                        type="submit"
                        disabled={submittingCountersign}
                        data-testid="investigator-countersign-submit-btn"
                        aria-label="Execute Investigator countersignature"
                        className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded whitespace-nowrap cursor-pointer"
                      >
                        {submittingCountersign ? 'Countersigning...' : 'Apply Investigator Countersignature'}
                      </button>
                    </div>
                  </form>
                )}

              {/* Cryptographic Signature Manifests & Verification */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="border border-slate-200 rounded p-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-900">
                      Subject Signature Manifest
                    </span>
                    {consent.verification?.subjectSignatureValid === true && (
                      <span
                        data-testid="subject-signature-verified"
                        className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700"
                      >
                        <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                        Verified SHA-256
                      </span>
                    )}
                    {consent.verification?.subjectSignatureValid === false && (
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-red-700">
                        <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                        Verification Failed
                      </span>
                    )}
                  </div>
                  {consent.subjectSignedAt ? (
                    <div className="text-xs text-slate-600 space-y-1 font-mono">
                      <div>Meaning: {consent.subjectSignatureMeaning}</div>
                      <div className="tabular-nums">UTC: {consent.subjectSignedAt}</div>
                      <div className="break-all text-slate-500">
                        Hash: {consent.subjectSignatureHash}
                      </div>
                    </div>
                  ) : (
                    <div className="text-xs text-slate-500">Awaiting subject signature.</div>
                  )}
                </div>

                <div className="border border-slate-200 rounded p-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-900">
                      Investigator Countersignature Manifest
                    </span>
                    {consent.verification?.investigatorSignatureValid === true && (
                      <span
                        data-testid="investigator-signature-verified"
                        className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700"
                      >
                        <FileCheck2 className="w-3.5 h-3.5" aria-hidden="true" />
                        Verified SHA-256
                      </span>
                    )}
                    {consent.verification?.investigatorSignatureValid === false && (
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-red-700">
                        <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                        Verification Failed
                      </span>
                    )}
                  </div>
                  {consent.investigatorSignedAt ? (
                    <div className="text-xs text-slate-600 space-y-1 font-mono">
                      <div>Investigator: {consent.investigatorName}</div>
                      <div>Meaning: {consent.investigatorSignatureMeaning}</div>
                      <div className="tabular-nums">UTC: {consent.investigatorSignedAt}</div>
                      <div className="break-all text-slate-500">
                        Hash: {consent.investigatorSignatureHash}
                      </div>
                    </div>
                  ) : (
                    <div className="text-xs text-slate-500">Awaiting investigator countersignature.</div>
                  )}
                </div>
              </div>

              {/* Quiz Attempt History */}
              {consent.quizAttempts.length > 0 && (
                <div className="border border-slate-200 rounded overflow-hidden">
                  <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-800">
                    Comprehension Check History
                  </div>
                  <table className="w-full text-left text-xs">
                    <thead className="bg-white border-b border-slate-200 text-slate-600">
                      <tr>
                        <th className="py-2 px-4">Attempt</th>
                        <th className="py-2 px-4">Score</th>
                        <th className="py-2 px-4">Result</th>
                        <th className="py-2 px-4">Submitted UTC</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 font-mono tabular-nums">
                      {consent.quizAttempts.map((att) => (
                        <tr key={att.id}>
                          <td className="py-2 px-4">#{att.attemptNumber}</td>
                          <td className="py-2 px-4">
                            {att.score}/{att.totalQuestions}
                          </td>
                          <td className="py-2 px-4 font-sans">
                            {att.passed ? (
                              <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                                <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                                Passed (100%)
                              </span>
                            ) : (
                              <span className="text-red-700 font-medium">Failed</span>
                            )}
                          </td>
                          <td className="py-2 px-4 text-slate-600">{att.submittedAt}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {/* Read-only ICF Content Reference for signed/reviewer roles */}
              {(userRole !== USER_ROLES.SUBJECT ||
                (consent.status !== CONSENT_STATUSES.ASSIGNED &&
                  consent.status !== CONSENT_STATUSES.QUIZ_PASSED)) && (
                <details className="border border-slate-200 rounded p-4 bg-white">
                  <summary className="text-xs font-semibold text-slate-900 cursor-pointer">
                    View Full Signed ICF Text ({consent.icfVersion})
                  </summary>
                  <div className="mt-4 pt-4 border-t border-slate-200 max-h-72 overflow-y-auto">
                    <MarkdownViewer content={consent.icfContentMarkdown} />
                  </div>
                </details>
              )}

              {/* Administrative Actions: Withdraw / Flag Re-Consent */}
              {consent.status !== CONSENT_STATUSES.WITHDRAWN &&
                (userRole === USER_ROLES.SUBJECT || userRole === USER_ROLES.INVESTIGATOR) && (
                  <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-slate-200">
                    {userRole === USER_ROLES.INVESTIGATOR &&
                      consent.status !== CONSENT_STATUSES.RECONSENT_REQUIRED && (
                        <button
                          type="button"
                          onClick={() => {
                            setShowFlagReconsent((v) => !v);
                            setShowWithdraw(false);
                          }}
                          data-testid="toggle-flag-reconsent-btn"
                          aria-label="Flag record for re-consent"
                          className="px-3 py-1.5 text-xs font-medium text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-300 rounded whitespace-nowrap cursor-pointer"
                        >
                          Flag Re-Consent Required
                        </button>
                      )}

                    <button
                      type="button"
                      onClick={() => {
                        setShowWithdraw((v) => !v);
                        setShowFlagReconsent(false);
                      }}
                      data-testid="toggle-withdraw-btn"
                      aria-label="Withdraw consent"
                      className="px-3 py-1.5 text-xs font-medium text-red-800 bg-red-50 hover:bg-red-100 border border-red-200 rounded whitespace-nowrap cursor-pointer"
                    >
                      Withdraw Consent
                    </button>
                  </div>
                )}

              {showFlagReconsent && (
                <form
                  onSubmit={handleFlagReconsent}
                  data-testid="flag-reconsent-form"
                  className="border border-amber-300 bg-amber-50/50 rounded p-4 space-y-3"
                >
                  <label
                    htmlFor="flag-reconsent-reason"
                    className="block text-xs font-semibold text-slate-900"
                  >
                    Mandatory Reason For Change (Re-Consent Flag)
                  </label>
                  <input
                    id="flag-reconsent-reason"
                    type="text"
                    required
                    value={reconsentReason}
                    onChange={(e) => setReconsentReason(e.target.value)}
                    placeholder="e.g., Protocol safety amendment requires subject re-consent"
                    data-testid="flag-reconsent-reason-input"
                    aria-label="Reason for flagging re-consent"
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded"
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowFlagReconsent(false)}
                      className="px-3 py-1.5 text-xs text-slate-700 border border-slate-300 bg-white rounded cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      data-testid="flag-reconsent-submit-btn"
                      aria-label="Confirm re-consent flag"
                      className="px-3 py-1.5 text-xs font-semibold text-white bg-amber-700 hover:bg-amber-800 rounded cursor-pointer"
                    >
                      Confirm Re-Consent Flag
                    </button>
                  </div>
                </form>
              )}

              {showWithdraw && (
                <form
                  onSubmit={handleWithdraw}
                  data-testid="withdraw-consent-form"
                  className="border border-red-200 bg-red-50/50 rounded p-4 space-y-3"
                >
                  <label
                    htmlFor="withdraw-reason"
                    className="block text-xs font-semibold text-slate-900"
                  >
                    Mandatory Reason For Withdrawal (Logged to Audit Trail)
                  </label>
                  <input
                    id="withdraw-reason"
                    type="text"
                    required
                    value={withdrawReason}
                    onChange={(e) => setWithdrawReason(e.target.value)}
                    placeholder="e.g., Subject requested discontinuation of study participation"
                    data-testid="withdraw-reason-input"
                    aria-label="Reason for withdrawing consent"
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded"
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowWithdraw(false)}
                      className="px-3 py-1.5 text-xs text-slate-700 border border-slate-300 bg-white rounded cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      data-testid="withdraw-submit-btn"
                      aria-label="Confirm consent withdrawal"
                      className="px-3 py-1.5 text-xs font-semibold text-white bg-red-700 hover:bg-red-800 rounded cursor-pointer"
                    >
                      Confirm Withdrawal
                    </button>
                  </div>
                </form>
              )}

              {/* Record-level Audit Trail */}
              <div className="border border-slate-200 rounded overflow-hidden">
                <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-800">
                  Record Audit Trail ({auditTrail.length} events)
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-white border-b border-slate-200 text-slate-600">
                      <tr>
                        <th className="py-2 px-3">Seq</th>
                        <th className="py-2 px-3">UTC Timestamp</th>
                        <th className="py-2 px-3">Action</th>
                        <th className="py-2 px-3">Actor</th>
                        <th className="py-2 px-3">Reason</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {auditTrail.map((evt) => (
                        <tr key={evt.eventId}>
                          <td className="py-2 px-3 font-mono tabular-nums text-slate-600">
                            #{evt.seq}
                          </td>
                          <td className="py-2 px-3 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                            {evt.timestampUtc}
                          </td>
                          <td className="py-2 px-3 font-mono font-medium text-slate-900">
                            {evt.action}
                          </td>
                          <td className="py-2 px-3 text-slate-700">
                            {evt.actorUsername ?? 'system'}
                          </td>
                          <td className="py-2 px-3 text-slate-600">
                            {evt.reasonForChange ?? '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
