import { useCallback, useEffect, useMemo, useState } from 'react';
import type { UserSummary } from '@swasthyaiq/shared';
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

  const get = useCallback(
    async <T,>(path: string): Promise<T> => {
      try {
        return await apiRequest<T>(settings.apiBaseUrl, await session.accessToken(), path);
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

  const ctx = useMemo(() => ({ user, get, filters, setFilters }), [user, get, filters, setFilters]);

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
        <a className="tab selected" aria-current="page" href={window.location.search || '?'}>
          Overview
        </a>
      </nav>
      <main className="page">
        <FilterBar />
        <OverviewPage />
      </main>
    </AdminContext.Provider>
  );
}
