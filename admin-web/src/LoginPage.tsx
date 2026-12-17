import { useState, type FormEvent } from 'react';
import { PRODUCT_NAME, TAGLINE_LONG } from '@swasthyaiq/shared';

/** DIG-74: Admin sign-in. Errors name the problem only, never echo the password. */
export default function LoginPage({
  onSignIn,
  notice,
}: {
  onSignIn: (username: string, password: string) => Promise<void>;
  notice?: string | null;
}) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!username.trim() || !password) {
      setError('Enter the user ID and password');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onSignIn(username, password);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed. Try again');
      setPassword('');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="login">
      <form className="card login-card" onSubmit={submit} noValidate>
        <img
          className="login-logo"
          src={`${import.meta.env.BASE_URL}logo.svg`}
          alt={`${PRODUCT_NAME} logo`}
        />
        <p className="tagline">{TAGLINE_LONG}</p>
        <h1>{PRODUCT_NAME} Admin</h1>
        <p className="muted">Arihant Clinic, Surat · synthetic data only</p>
        {notice ? <p className="notice">{notice}</p> : null}
        <label>
          User ID
          <input
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            disabled={busy}
            autoFocus
          />
        </label>
        <label>
          Password
          <input
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            disabled={busy}
          />
        </label>
        {error ? (
          <p className="error" role="alert">
            {error}
          </p>
        ) : null}
        <button type="submit" className="primary" disabled={busy}>
          {busy ? 'Signing in…' : 'Sign in'}
        </button>
        <p className="muted small">For the clinic admin only. Doctors use the Android app.</p>
      </form>
    </main>
  );
}
