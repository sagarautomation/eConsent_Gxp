import { type FormEvent, useState } from 'react';
import { LockKeyhole, ShieldCheck } from 'lucide-react';
import type { SafeUser } from '../../shared/types.ts';
import { ApiError, api, setAuthToken } from '../api.ts';

interface LoginViewProps {
  sessionNotice: string | null;
  onAuthenticated: (payload: {
    user: SafeUser;
    inactivityTimeoutMs: number;
    lastActivityAt: string;
  }) => void;
}

const DEMO_ACCOUNTS = [
  {
    testId: 'demo-fill-sponsor',
    roleLabel: 'Sponsor / Admin',
    username: 'admin@demo.test',
    password: 'Admin@12345',
    pin: '1111',
  },
  {
    testId: 'demo-fill-investigator',
    roleLabel: 'Investigator (CRC)',
    username: 'investigator@demo.test',
    password: 'Invest@12345',
    pin: '2222',
  },
  {
    testId: 'demo-fill-subject1',
    roleLabel: 'Subject 1 (SUBJ-001)',
    username: 'subject1@demo.test',
    password: 'Subject@12345',
    pin: '3333',
  },
  {
    testId: 'demo-fill-subject2',
    roleLabel: 'Subject 2 (SUBJ-002)',
    username: 'subject2@demo.test',
    password: 'Subject@12345',
    pin: '4444',
  },
];

export function LoginView({ sessionNotice, onAuthenticated }: LoginViewProps) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await api.login(username, password);
      setAuthToken(res.token);
      onAuthenticated({
        user: res.user,
        inactivityTimeoutMs: res.inactivityTimeoutMs,
        lastActivityAt: res.lastActivityAt,
      });
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError('Unable to reach authentication service.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-center py-12 px-4 sm:px-6 lg:px-8">
      <div className="max-w-4xl w-full mx-auto grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-lg p-8 flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-2.5 text-blue-700 mb-6">
              <ShieldCheck className="w-6 h-6 shrink-0" aria-hidden="true" />
              <span className="font-display text-lg font-bold tracking-tight text-slate-900">
                VeriConsent
              </span>
            </div>

            <h1 className="text-2xl font-bold text-slate-900 tracking-tight mb-2">
              Electronic Informed Consent
            </h1>
            <p className="text-sm text-slate-600 mb-6">
              21 CFR Part 11 · ICH-GCP E6 (R3) · ALCOA+ Compliant Clinical Trial Portal
            </p>

            {sessionNotice && (
              <div
                role="alert"
                data-testid="session-expired-notice"
                aria-label="Session expiration notice"
                className="mb-4 p-3 text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded"
              >
                {sessionNotice}
              </div>
            )}

            {error && (
              <div
                role="alert"
                data-testid="login-error-alert"
                aria-label="Sign in error"
                className="mb-4 p-3 text-xs text-red-800 bg-red-50 border border-red-200 rounded"
              >
                {error}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label
                  htmlFor="login-username"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  Username (Email)
                </label>
                <input
                  id="login-username"
                  type="email"
                  required
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="user@demo.test"
                  data-testid="login-username-input"
                  aria-label="Username email address"
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
                />
              </div>

              <div>
                <label
                  htmlFor="login-password"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  Password
                </label>
                <input
                  id="login-password"
                  type="password"
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  data-testid="login-password-input"
                  aria-label="Account password"
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                data-testid="login-submit-btn"
                aria-label="Sign in to VeriConsent"
                className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded transition-colors flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
              >
                <LockKeyhole className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{submitting ? 'Authenticating...' : 'Sign In'}</span>
              </button>
            </form>
          </div>

          <p className="mt-6 pt-4 border-t border-slate-100 text-xs text-slate-500">
            Accounts lock automatically after 3 consecutive failed attempts. Sessions expire after 15 minutes of inactivity.
          </p>
        </div>

        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-lg p-8 flex flex-col justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-900 mb-1">
              Demo-Only Validation Credentials
            </h2>
            <p className="text-xs text-slate-600 mb-4">
              Active Protocol: <span className="font-mono font-medium text-slate-800">PROTO-ONCO-01</span> · Seed ICF <span className="font-mono font-medium text-slate-800">v1.0</span>. Select a role below to populate credentials.
            </p>

            <div className="border border-slate-200 rounded overflow-hidden">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-600">
                    <th className="py-2 px-3">Role</th>
                    <th className="py-2 px-3">Username</th>
                    <th className="py-2 px-3 text-right">PIN</th>
                    <th className="py-2 px-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-xs">
                  {DEMO_ACCOUNTS.map((acct) => (
                    <tr key={acct.username} className="hover:bg-slate-50">
                      <td className="py-2.5 px-3 font-medium text-slate-900">{acct.roleLabel}</td>
                      <td className="py-2.5 px-3 font-mono text-slate-700">{acct.username}</td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-right text-slate-700">
                        {acct.pin}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <button
                          type="button"
                          onClick={() => {
                            setUsername(acct.username);
                            setPassword(acct.password);
                            setError(null);
                          }}
                          data-testid={acct.testId}
                          aria-label={`Fill demo credentials for ${acct.roleLabel}`}
                          className="px-2.5 py-1 text-xs font-medium text-blue-700 hover:text-blue-900 hover:bg-blue-50 border border-blue-200 rounded whitespace-nowrap cursor-pointer"
                        >
                          Use Role
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="mt-6 pt-4 border-t border-slate-100 text-xs text-slate-500 space-y-1">
            <div className="font-medium text-slate-700">Separation of Duties Enforced</div>
            <p>
              Sponsor Admin manages ICF versions & global audit trails. Investigator enrolls subjects & countersigns. Trial Subjects review, pass 100% comprehension, and execute e-signatures.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
