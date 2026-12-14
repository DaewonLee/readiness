import { useCallback, useEffect, useRef, useState } from 'react';
import { api, API_URL, hasSession, onAuthLost, setSession } from './api';
import { DEV_LOGIN, GOOGLE_CLIENT_ID, takeRedirectResult } from './auth';
import { LoginScreen } from './components/LoginScreen';
import { Main } from './components/Main';
import { clearStore } from './store';
import { Toasts } from './toast';
import type { UserProfile } from './types';
import { reloadToVersion, useNewerVersion } from './update';

// Read Google's sign-in result once, before React renders (and before any effect runs twice).
const redirect = takeRedirectResult();
const PROFILE_KEY = 'readiness.profile';

type Auth =
  | { state: 'checking' }
  | { state: 'signed-out'; message?: string }
  | { state: 'signed-in'; user: UserProfile };

function readProfile(): UserProfile | null {
  try {
    return JSON.parse(localStorage.getItem(PROFILE_KEY) || 'null');
  } catch {
    return null;
  }
}

function initialAuth(): Auth {
  if (redirect && 'error' in redirect) return { state: 'signed-out', message: redirect.error };
  if (redirect) return { state: 'checking' };
  if (!hasSession()) return { state: 'signed-out' };
  const user = readProfile();
  return user ? { state: 'signed-in', user } : { state: 'checking' };
}

export default function App() {
  const [auth, setAuth] = useState<Auth>(initialAuth);
  const started = useRef(false);

  const signedIn = useCallback((user: UserProfile, session?: string) => {
    if (session) setSession(session);
    localStorage.setItem(PROFILE_KEY, JSON.stringify(user));
    setAuth({ state: 'signed-in', user });
  }, []);

  const signOut = useCallback((message?: string) => {
    setSession(null);
    localStorage.removeItem(PROFILE_KEY);
    clearStore();
    setAuth({ state: 'signed-out', message });
  }, []);

  useEffect(() => {
    const off = onAuthLost((err) => signOut(err.message));
    return () => {
      off();
    };
  }, [signOut]);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    if (redirect && 'idToken' in redirect) {
      api.login(redirect.idToken).then((r) => signedIn(r.user, r.session), (err) => signOut(err.message));
    } else if (hasSession()) {
      // Refresh the profile (access may have changed); keep the saved one if offline.
      api.me().then(
        (user) => signedIn(user),
        (err) => {
          if (!readProfile()) signOut(err.message);
        },
      );
    }
  }, [signedIn, signOut]);

  if (!API_URL || (!GOOGLE_CLIENT_ID && !DEV_LOGIN)) return <NotConfigured />;

  return (
    <>
      {auth.state === 'signed-in' ? (
        <Main user={auth.user} onSignOut={() => signOut()} />
      ) : auth.state === 'checking' ? (
        <div className="splash">
          <div className="spinner" />
          <p>Signing in…</p>
        </div>
      ) : (
        <LoginScreen message={auth.message} onSignedIn={signedIn} />
      )}
      <UpdateBar />
      <Toasts />
    </>
  );
}

function UpdateBar() {
  const newer = useNewerVersion();
  if (!newer) return null;
  return (
    <div className="update-bar" role="status">
      <span>A new version of the app is ready.</span>
      <button type="button" className="btn primary" onClick={() => reloadToVersion(newer)}>
        Reload
      </button>
    </div>
  );
}

function NotConfigured() {
  return (
    <div className="login">
      <div className="login-card">
        <img src="./icon.svg" alt="" className="login-icon" />
        <h1>Readiness</h1>
        <p>This app isn't connected to its server yet.</p>
        <p className="fine">
          Set <code>VITE_API_URL</code> and <code>VITE_GOOGLE_CLIENT_ID</code> in <code>web/.env.production</code>, as
          described in the README, then publish again.
        </p>
      </div>
    </div>
  );
}
