import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ClipboardList,
  FileText,
  LogOut,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { ROLE_LABELS, type SafeUser, USER_ROLES } from './shared/types.ts';
import { api, setAuthToken, setSessionExpiredHandler } from './client/api.ts';
import { AuditTrailView } from './client/components/AuditTrailView.tsx';
import { ConsentsListView } from './client/components/ConsentsListView.tsx';
import { IcfManagerView } from './client/components/IcfManagerView.tsx';
import { LoginView } from './client/components/LoginView.tsx';
import { UsersAccessView } from './client/components/UsersAccessView.tsx';

type ActiveTab = 'consents' | 'icfs' | 'audit' | 'users';

export default function App() {
  const [user, setUser] = useState<SafeUser | null>(null);
  const [activeTab, setActiveTab] = useState<ActiveTab>('consents');
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);

  const [inactivityTimeoutMs, setInactivityTimeoutMs] = useState(15 * 60 * 1000);
  const [showTimeoutWarning, setShowTimeoutWarning] = useState(false);
  const [secondsRemaining, setSecondsRemaining] = useState(60);

  const lastClientInteractionRef = useRef<number>(Date.now());

  const handleForcedLogout = useCallback((notice: string) => {
    setAuthToken(null);
    setUser(null);
    setShowTimeoutWarning(false);
    setSessionNotice(notice);
  }, []);

  useEffect(() => {
    setSessionExpiredHandler(() => {
      handleForcedLogout('Your session expired after 15 minutes of inactivity. Please sign in again.');
    });
    return () => setSessionExpiredHandler(null);
  }, [handleForcedLogout]);

  useEffect(() => {
    if (!user) return;

    const markActivity = () => {
      if (!showTimeoutWarning) {
        lastClientInteractionRef.current = Date.now();
      }
    };

    window.addEventListener('pointerdown', markActivity);
    window.addEventListener('keydown', markActivity);

    const interval = window.setInterval(() => {
      const elapsed = Date.now() - lastClientInteractionRef.current;
      const warningThreshold = Math.max(0, inactivityTimeoutMs - 60 * 1000);

      if (elapsed >= inactivityTimeoutMs) {
        handleForcedLogout('Signed out automatically after 15 minutes of inactivity.');
      } else if (elapsed >= warningThreshold) {
        setShowTimeoutWarning(true);
        setSecondsRemaining(Math.max(1, Math.ceil((inactivityTimeoutMs - elapsed) / 1000)));
      }
    }, 1000);

    return () => {
      window.removeEventListener('pointerdown', markActivity);
      window.removeEventListener('keydown', markActivity);
      window.clearInterval(interval);
    };
  }, [user, inactivityTimeoutMs, showTimeoutWarning, handleForcedLogout]);

  async function handleKeepAlive() {
    try {
      await api.keepalive();
      lastClientInteractionRef.current = Date.now();
      setShowTimeoutWarning(false);
    } catch {
      handleForcedLogout('Session expired. Please sign in again.');
    }
  }

  async function handleSignOut() {
    try {
      await api.logout();
    } catch {
      // ignore if already expired
    }
    setAuthToken(null);
    setUser(null);
    setShowTimeoutWarning(false);
    setSessionNotice(null);
  }

  if (!user) {
    return (
      <LoginView
        sessionNotice={sessionNotice}
        onAuthenticated={({ user: authedUser, inactivityTimeoutMs: timeoutMs }) => {
          setUser(authedUser);
          setInactivityTimeoutMs(timeoutMs);
          lastClientInteractionRef.current = Date.now();
          setSessionNotice(null);
          setShowTimeoutWarning(false);
          if (authedUser.role === USER_ROLES.SPONSOR_ADMIN) {
            setActiveTab('icfs');
          } else {
            setActiveTab('consents');
          }
        }}
      />
    );
  }

  const navItems: Array<{ id: ActiveTab; label: string; testId: string; Icon: typeof FileText }> =
    user.role === USER_ROLES.SPONSOR_ADMIN
      ? [
          { id: 'icfs', label: 'ICF Versions', testId: 'nav-tab-icfs', Icon: FileText },
          { id: 'consents', label: 'Consent Oversight', testId: 'nav-tab-consents', Icon: ClipboardList },
          { id: 'audit', label: 'Audit Trail', testId: 'nav-tab-audit', Icon: ShieldCheck },
          { id: 'users', label: 'User Access', testId: 'nav-tab-users', Icon: Users },
        ]
      : user.role === USER_ROLES.INVESTIGATOR
      ? [
          { id: 'consents', label: 'Subject Consents', testId: 'nav-tab-consents', Icon: ClipboardList },
          { id: 'users', label: 'Subjects & Enrollment', testId: 'nav-tab-users', Icon: Users },
          { id: 'icfs', label: 'Protocol ICFs', testId: 'nav-tab-icfs', Icon: FileText },
        ]
      : [{ id: 'consents', label: 'My Consents', testId: 'nav-tab-consents', Icon: ClipboardList }];

  const currentTabTitle = navItems.find((item) => item.id === activeTab)?.label ?? 'Workspace';

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      {/* Three-Zone Top Header */}
      <header className="bg-white border-b border-slate-200 px-6 py-3 flex items-center justify-between gap-8">
        <span className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
          VeriConsent
        </span>

        <nav
          aria-label="Workspace navigation"
          className="hidden md:flex items-center gap-6 text-xs font-medium text-slate-600"
        >
          <span className="text-slate-900 font-semibold whitespace-nowrap shrink-0">
            PROTO-ONCO-01
          </span>
          <span aria-hidden="true">/</span>
          <span className="whitespace-nowrap shrink-0">{currentTabTitle}</span>
          <span aria-hidden="true">·</span>
          <span className="whitespace-nowrap shrink-0">
            {user.fullName} ({ROLE_LABELS[user.role]})
          </span>
        </nav>

        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => void handleSignOut()}
            data-testid="logout-btn"
            aria-label="Sign out of VeriConsent"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded whitespace-nowrap shrink-0 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Sign Out</span>
          </button>
        </div>
      </header>

      <div className="flex-1 flex flex-col lg:flex-row">
        {/* Sidebar Navigation (240px desktop) */}
        <aside className="lg:w-60 bg-white border-b lg:border-b-0 lg:border-r border-slate-200 p-4 shrink-0">
          <div className="mb-4 pb-3 border-b border-slate-100">
            <div className="text-xs font-semibold text-slate-900 truncate">{user.fullName}</div>
            <div className="text-[11px] text-slate-500 font-mono truncate">{user.username}</div>
            <div className="text-[11px] text-blue-700 font-medium mt-0.5">
              {user.subjectCode ? `${ROLE_LABELS[user.role]} · ${user.subjectCode}` : ROLE_LABELS[user.role]}
            </div>
          </div>

          <nav aria-label="Primary sections" className="flex lg:flex-col gap-1 overflow-x-auto">
            {navItems.map(({ id, label, testId, Icon }) => {
              const active = activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setActiveTab(id)}
                  data-testid={testId}
                  aria-label={label}
                  aria-current={active ? 'page' : undefined}
                  className={`flex items-center gap-2.5 px-3 py-2 text-xs font-medium rounded whitespace-nowrap shrink-0 transition-colors cursor-pointer text-left ${
                    active
                      ? 'bg-blue-700 text-white'
                      : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>{label}</span>
                </button>
              );
            })}
          </nav>
        </aside>

        {/* Main Viewport */}
        <main className="flex-1 p-6 lg:p-8 max-w-6xl w-full">
          {activeTab === 'consents' && <ConsentsListView userRole={user.role} />}

          {activeTab === 'icfs' && (user.role === USER_ROLES.SPONSOR_ADMIN || user.role === USER_ROLES.INVESTIGATOR) && (
            <IcfManagerView readOnly={user.role !== USER_ROLES.SPONSOR_ADMIN} />
          )}

          {activeTab === 'audit' && user.role === USER_ROLES.SPONSOR_ADMIN && <AuditTrailView />}

          {activeTab === 'users' && (user.role === USER_ROLES.SPONSOR_ADMIN || user.role === USER_ROLES.INVESTIGATOR) && (
            <UsersAccessView
              userRole={user.role}
              onConsentAssigned={() => setActiveTab('consents')}
            />
          )}
        </main>
      </div>

      {/* 14-Minute Inactivity Warning Modal */}
      {showTimeoutWarning && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Session Inactivity Warning"
          data-testid="session-timeout-modal"
          className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4"
        >
          <div className="bg-white border border-slate-200 rounded-lg max-w-md w-full p-6 space-y-4">
            <h2 className="text-base font-bold text-slate-900">
              Session Timeout Warning
            </h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              For 21 CFR Part 11 security compliance, your session will automatically lock and sign out in{' '}
              <span className="font-mono font-bold text-slate-900 tabular-nums">
                {secondsRemaining}s
              </span>{' '}
              due to inactivity.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => void handleSignOut()}
                data-testid="session-logout-btn"
                aria-label="Sign out now"
                className="px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 rounded cursor-pointer"
              >
                Sign Out
              </button>
              <button
                type="button"
                onClick={() => void handleKeepAlive()}
                data-testid="session-keepalive-btn"
                aria-label="Stay signed in and extend session"
                className="px-4 py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded cursor-pointer"
              >
                Stay Signed In
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
