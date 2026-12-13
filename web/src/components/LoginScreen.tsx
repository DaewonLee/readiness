import { useState } from 'react';
import { api } from '../api';
import { DEV_LOGIN, devIdToken, startGoogleSignIn } from '../auth';
import type { UserProfile } from '../types';

export function LoginScreen({
  message,
  onSignedIn,
}: {
  message?: string;
  onSignedIn: (user: UserProfile, session: string) => void;
}) {
  const [email, setEmail] = useState('admin@example.com');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(message || '');

  async function devSignIn(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const res = await api.login(devIdToken(email.trim()));
      onSignedIn(res.user, res.session);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <div className="login">
      <div className="login-card">
        <img src="./icon.svg" alt="" className="login-icon" />
        <h1>Readiness</h1>
        <p>Sign in with your Google account to view and update the lab's records.</p>
        {error && (
          <div className="alert" role="alert">
            {error}
          </div>
        )}
        {DEV_LOGIN ? (
          <form className="dev-login" onSubmit={devSignIn}>
            <label htmlFor="dev-email">Local test sign-in (no Google)</label>
            <input id="dev-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
            <button className="btn primary big" disabled={busy}>
              {busy ? 'Signing in…' : 'Sign in'}
            </button>
          </form>
        ) : (
          <button
            type="button"
            className="btn primary big"
            disabled={busy}
            onClick={() => {
              setBusy(true);
              startGoogleSignIn(location.hash);
            }}
          >
            {busy ? 'Opening Google…' : 'Sign in with Google'}
          </button>
        )}
        <p className="fine">Only people the admin has added can sign in.</p>
      </div>
    </div>
  );
}
