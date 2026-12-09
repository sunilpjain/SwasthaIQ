import { useCallback, useEffect, useMemo, useState } from 'react';
import type { AdminView, UserSummary } from '@swasthyaiq/shared';
import { PRODUCT_NAME, PRODUCT_NAME_DEVANAGARI, PROTOTYPE_BANNER } from '@swasthyaiq/shared';
import { AdminContext } from './AdminContext';
import { ApiError, apiRequest, loadMe } from './api';
import { CognitoClient, CognitoError } from './auth/cognito';
import { Session } from './auth/session';
import { resolveSettings } from './config';
import FilterBar from './FilterBar';
import LoginPage from './LoginPage';
import OverviewPage from './OverviewPage';
import { useFilters } from './useFilters';
import { useQueryParam } from './useQueryParam';
import ViewPage from './ViewPage';
import ControlsPage from './ControlsPage';
import CostPage from './CostPage';

/** DIG-75: the dashboard tabs; the chosen one is kept in the address (?view=…). */
const TABS: { id: 'overview' | 'feedback' | 'controls' | AdminView; label: string }[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'activity', label: 'Activity' },
  { id: 'capture', label: 'Capture modes' },
  { id: 'labs-rx', label: 'Labs & Rx' },
  { id: 'engines', label: 'Engines' },
  { id: 'cost', label: 'Cost' },
  { id: 'feedback', label: 'Feedback' },
  { id: 'errors', label: 'Errors' },
  { id: 'audit', label: 'Audit log' },
  { id: 'controls', label: 'Controls' },
];

function FeedbackPage() {
  return (
    <section>
      <h2>Feedback</h2>
      <p className="notice">
        Doctors' feedback arrives with the in-app feedback button (DIG-78) and the after-consult "worked /
        didn't work" question (DIG-92). It will show here, with CSV export, once those are built.
      </p>
    </section>
  );
}

const settings = resolveSettings(
  window.location.hostname,
  import.meta.env.VITE_API_URL as string | undefined,
);
const session = new Session(
  new CognitoClient(settings.cognito),
  loadMe(settings.apiBaseUrl),
  window.sessionStorage,
);

type State =
  | { status: 'checking' }
  | { status: 'signedOut'; notice: string | null }
  | { status: 'signedIn'; user: UserSummary };

/** DIG-74: Admin web app: sign-in (admin role only), then the dashboard shell. */
export default function App() {
  const [state, setState] = useState<State>({ status: 'checking' });

  useEffect(() => {
    void session
      .resume()
      .then((user) => setState(user ? { status: 'signedIn', user } : { status: 'signedOut', notice: null }));
  }, []);

  const signIn = useCallback(async (username: string, password: string) => {
    const user = await session.signIn(username, password);
    setState({ status: 'signedIn', user });
  }, []);

  const signOut = useCallback(async (notice: string | null = null) => {
    await session.signOut();
    setState({ status: 'signedOut', notice });
  }, []);

  return (
    <>
      <div className="banner">{PROTOTYPE_BANNER}</div>
      {state.status === 'checking' ? (
        <p className="muted center">Loading…</p>
      ) : state.status === 'signedOut' ? (
        <LoginPage onSignIn={signIn} notice={state.notice} />
      ) : (
        <Shell user={state.user} onSignOut={signOut} />
      )}
    </>
  );
}

function Shell({
  user,
  onSignOut,
}: {
  user: UserSummary;
  onSignOut: (notice?: string | null) => Promise<void>;
}) {
  const [filters, setFilters] = useFilters();
  const [view, setView] = useQueryParam('view');
  const [patient, setPatient] = useQueryParam('patient');
  const tab = TABS.find((t) => t.id === view) ?? TABS[0]!;

  const send = useCallback(
    async <T,>(method: 'GET' | 'POST' | 'PUT', path: string, body?: unknown): Promise<T> => {
      try {
        return await apiRequest<T>(settings.apiBaseUrl, await session.accessToken(), path, {
          method,
          body,
        });
      } catch (e) {
        const ended =
          (e instanceof ApiError && e.status === 401) ||
          (e instanceof CognitoError && e.code === 'session_ended');
        if (ended) void onSignOut('Your session ended. Sign in again.');
        throw e;
      }
    },
    [onSignOut],
  );
  const get = useCallback(<T,>(path: string) => send<T>('GET', path), [send]);

  const ctx = useMemo(
    () => ({ user, get, send, filters, setFilters }),
    [user, get, send, filters, setFilters],
  );

  return (
    <AdminContext.Provider value={ctx}>
      <header className="top">
        <div>
          <span className="brand">{PRODUCT_NAME} Admin</span>{' '}
          <span className="muted">({PRODUCT_NAME_DEVANAGARI}) · Arihant Clinic</span>
          {settings.env === 'dev' ? <span className="env">dev</span> : null}
        </div>
        <div className="who">
          <span>{user.displayName}</span>
          <button type="button" onClick={() => void onSignOut()}>
            Sign out
          </button>
        </div>
      </header>
      <nav className="tabs" aria-label="Views">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            className={tab.id === t.id ? 'tab selected' : 'tab'}
            aria-current={tab.id === t.id ? 'page' : undefined}
            onClick={() => setView(t.id === 'overview' ? null : t.id)}
          >
            {t.label}
          </button>
        ))}
      </nav>
      <main className="page">
        {tab.id === 'controls' ? null : <FilterBar />}
        {tab.id === 'controls' ? (
          <ControlsPage />
        ) : tab.id === 'overview' ? (
          <OverviewPage />
        ) : tab.id === 'feedback' ? (
          <FeedbackPage />
        ) : tab.id === 'cost' ? (
          <CostPage />
        ) : (
          <ViewPage view={tab.id} {...(tab.id === 'audit' ? { patient, onPatient: setPatient } : {})} />
        )}
      </main>
    </AdminContext.Provider>
  );
}
