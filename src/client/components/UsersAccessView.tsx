import { type FormEvent, useEffect, useState } from 'react';
import { Unlock, UserPlus } from 'lucide-react';
import { ICF_STATUSES, type IcfVersionDto, ROLE_LABELS, type SafeUser, USER_ROLES, type UserRole } from '../../shared/types.ts';
import { ApiError, api } from '../api.ts';
import { StatusBadge } from './StatusBadge.tsx';

interface UsersAccessViewProps {
  userRole: UserRole;
  onConsentAssigned?: () => void;
}

export function UsersAccessView({ userRole, onConsentAssigned }: UsersAccessViewProps) {
  const [users, setUsers] = useState<SafeUser[]>([]);
  const [activeIcfs, setActiveIcfs] = useState<IcfVersionDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [unlockTarget, setUnlockTarget] = useState<SafeUser | null>(null);
  const [unlockReason, setUnlockReason] = useState('');

  const [showEnroll, setShowEnroll] = useState(false);
  const [enrollEmail, setEnrollEmail] = useState('');
  const [enrollName, setEnrollName] = useState('');
  const [enrollPassword, setEnrollPassword] = useState('');
  const [enrollPin, setEnrollPin] = useState('');

  async function loadData() {
    setLoading(true);
    setError(null);
    try {
      const [usersRes, icfRes] = await Promise.all([api.listUsers(), api.listIcfs()]);
      setUsers(usersRes.users);
      setActiveIcfs(icfRes.icfs.filter((i) => i.status === ICF_STATUSES.ACTIVE));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load user directory');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadData();
  }, []);

  async function handleUnlockSubmit(e: FormEvent) {
    e.preventDefault();
    if (!unlockTarget) return;
    setError(null);
    setNotice(null);
    try {
      await api.unlockUser(unlockTarget.id, unlockReason);
      setNotice(`Unlocked ${unlockTarget.username} and recorded audit reason.`);
      setUnlockTarget(null);
      setUnlockReason('');
      await loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to unlock account');
    }
  }

  async function handleEnrollSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      const res = await api.enrollSubject({
        username: enrollEmail,
        fullName: enrollName,
        password: enrollPassword,
        pin: enrollPin,
      });
      setShowEnroll(false);
      setEnrollEmail('');
      setEnrollName('');
      setEnrollPassword('');
      setEnrollPin('');
      setNotice(`Enrolled subject ${res.user.subjectCode} (${res.user.fullName}).`);
      await loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to enroll subject');
    }
  }

  async function handleAssignActiveIcf(subject: SafeUser) {
    if (activeIcfs.length === 0) {
      setError('No Approved/Active ICF version available for assignment.');
      return;
    }
    setError(null);
    setNotice(null);
    try {
      const activeIcf = activeIcfs[0];
      await api.assignConsent({
        subjectUserId: subject.id,
        icfVersionId: activeIcf.id,
      });
      setNotice(`Assigned ${activeIcf.protocolCode} ${activeIcf.version} to ${subject.subjectCode}.`);
      onConsentAssigned?.();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to assign active ICF');
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">
            {userRole === USER_ROLES.SPONSOR_ADMIN
              ? 'User Access & Account Lock Management'
              : 'Subjects & ICF Assignment'}
          </h1>
          <p className="text-xs text-slate-600 mt-0.5">
            {userRole === USER_ROLES.SPONSOR_ADMIN
              ? 'Sponsor Admin monitors account locks (triggered at 3 failed attempts) and authorizes unlocks with mandatory justification.'
              : `Active Assignable ICF: ${
                  activeIcfs[0] ? `${activeIcfs[0].protocolCode} ${activeIcfs[0].version}` : 'None'
                }`}
          </p>
        </div>

        {userRole === USER_ROLES.INVESTIGATOR && (
          <button
            type="button"
            onClick={() => setShowEnroll((v) => !v)}
            data-testid="toggle-enroll-subject-btn"
            aria-label="Enroll new trial subject"
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded whitespace-nowrap cursor-pointer"
          >
            <UserPlus className="w-4 h-4" aria-hidden="true" />
            <span>Enroll New Subject</span>
          </button>
        )}
      </div>

      {error && (
        <div
          role="alert"
          data-testid="users-error-alert"
          aria-label="User management error"
          className="p-3 text-xs text-red-800 bg-red-50 border border-red-200 rounded"
        >
          {error}
        </div>
      )}

      {notice && (
        <div
          role="status"
          data-testid="users-notice-alert"
          aria-label="User management notice"
          className="p-3 text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded"
        >
          {notice}
        </div>
      )}

      {showEnroll && userRole === USER_ROLES.INVESTIGATOR && (
        <form
          onSubmit={handleEnrollSubmit}
          data-testid="enroll-subject-form"
          className="bg-white border border-slate-200 rounded-lg p-5 space-y-4"
        >
          <h2 className="text-sm font-bold text-slate-900">Enroll New Trial Subject</h2>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <div>
              <label htmlFor="enroll-name" className="block text-xs font-medium text-slate-700 mb-1">
                Full Name
              </label>
              <input
                id="enroll-name"
                type="text"
                required
                value={enrollName}
                onChange={(e) => setEnrollName(e.target.value)}
                data-testid="enroll-fullname-input"
                aria-label="Subject full name"
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded"
              />
            </div>
            <div>
              <label htmlFor="enroll-email" className="block text-xs font-medium text-slate-700 mb-1">
                Email / Username
              </label>
              <input
                id="enroll-email"
                type="email"
                required
                value={enrollEmail}
                onChange={(e) => setEnrollEmail(e.target.value)}
                data-testid="enroll-username-input"
                aria-label="Subject email username"
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded"
              />
            </div>
            <div>
              <label htmlFor="enroll-password" className="block text-xs font-medium text-slate-700 mb-1">
                Initial Password (8+ chars)
              </label>
              <input
                id="enroll-password"
                type="password"
                required
                minLength={8}
                value={enrollPassword}
                onChange={(e) => setEnrollPassword(e.target.value)}
                data-testid="enroll-password-input"
                aria-label="Subject initial password"
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded"
              />
            </div>
            <div>
              <label htmlFor="enroll-pin" className="block text-xs font-medium text-slate-700 mb-1">
                Signing PIN (4-8 digits)
              </label>
              <input
                id="enroll-pin"
                type="password"
                required
                pattern="\d{4,8}"
                value={enrollPin}
                onChange={(e) => setEnrollPin(e.target.value)}
                data-testid="enroll-pin-input"
                aria-label="Subject signing PIN"
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowEnroll(false)}
              className="px-3 py-1.5 text-xs text-slate-700 border border-slate-300 rounded cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              data-testid="enroll-submit-btn"
              aria-label="Submit new subject enrollment"
              className="px-4 py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded cursor-pointer"
            >
              Enroll Subject
            </button>
          </div>
        </form>
      )}

      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse" data-testid="users-table">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                <th className="py-2.5 px-4">Name</th>
                <th className="py-2.5 px-4">Username</th>
                <th className="py-2.5 px-4">Role / Subject ID</th>
                <th className="py-2.5 px-4">Status</th>
                <th className="py-2.5 px-4 text-right">Failed Logins</th>
                <th className="py-2.5 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {loading ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-500">
                    Loading directory...
                  </td>
                </tr>
              ) : (
                users.map((u) => (
                  <tr key={u.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4 font-medium text-slate-900">{u.fullName}</td>
                    <td className="py-3 px-4 font-mono text-slate-700">{u.username}</td>
                    <td className="py-3 px-4 text-slate-700">
                      {u.subjectCode ? (
                        <span className="font-mono font-medium text-slate-900">{u.subjectCode}</span>
                      ) : (
                        ROLE_LABELS[u.role]
                      )}
                    </td>
                    <td className="py-3 px-4">
                      <StatusBadge
                        status={u.isLocked ? 'LOCKED' : 'UNLOCKED'}
                        testId={`user-status-${u.username}`}
                      />
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-right text-slate-700">
                      {u.failedLoginAttempts}
                    </td>
                    <td className="py-3 px-4 text-right">
                      {userRole === USER_ROLES.SPONSOR_ADMIN && u.isLocked && (
                        <button
                          type="button"
                          onClick={() => {
                            setUnlockTarget(u);
                            setUnlockReason('');
                          }}
                          data-testid={`unlock-user-btn-${u.username}`}
                          aria-label={`Unlock account ${u.username}`}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded whitespace-nowrap cursor-pointer"
                        >
                          <Unlock className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Unlock Account</span>
                        </button>
                      )}

                      {userRole === USER_ROLES.INVESTIGATOR && u.role === USER_ROLES.SUBJECT && (
                        <button
                          type="button"
                          onClick={() => void handleAssignActiveIcf(u)}
                          data-testid={`assign-icf-btn-${u.subjectCode ?? u.username}`}
                          aria-label={`Assign active ICF to ${u.subjectCode ?? u.username}`}
                          className="px-2.5 py-1 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded whitespace-nowrap cursor-pointer"
                        >
                          Assign Active ICF
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Unlock Account Modal */}
      {unlockTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Unlock Locked Account"
          data-testid="unlock-user-modal"
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
        >
          <form
            onSubmit={handleUnlockSubmit}
            className="bg-white border border-slate-200 rounded-lg max-w-md w-full p-6 space-y-4"
          >
            <h3 className="text-base font-bold text-slate-900">
              Unlock Account: {unlockTarget.username}
            </h3>
            <p className="text-xs text-slate-600">
              Per 21 CFR Part 11 security controls, unlocking a locked account requires a documented reason for change.
            </p>
            <div>
              <label htmlFor="unlock-reason" className="block text-xs font-medium text-slate-700 mb-1">
                Mandatory Reason For Change
              </label>
              <input
                id="unlock-reason"
                type="text"
                required
                value={unlockReason}
                onChange={(e) => setUnlockReason(e.target.value)}
                placeholder="e.g., Identity verified via site phone call"
                data-testid="unlock-reason-input"
                aria-label="Mandatory reason for unlocking account"
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setUnlockTarget(null)}
                className="px-3 py-1.5 text-xs text-slate-700 border border-slate-300 rounded cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                data-testid="unlock-confirm-btn"
                aria-label="Confirm unlock account"
                className="px-4 py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded cursor-pointer"
              >
                Unlock Account
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
