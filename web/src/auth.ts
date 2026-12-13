// "Sign in with Google" by redirect (OpenID Connect). A redirect, rather than a popup, works
// the same in Safari, Chrome, and apps added to the home screen on iPhone and Android.

export const GOOGLE_CLIENT_ID = (import.meta.env.VITE_GOOGLE_CLIENT_ID || '').trim();
export const DEV_LOGIN = import.meta.env.VITE_DEV_LOGIN === '1';
const PENDING_KEY = 'readiness.signin';

/** The app's own address, e.g. https://user.github.io/repo/ (must be registered in Google Cloud). */
export function appUrl() {
  return location.origin + location.pathname.replace(/[^/]*$/, '');
}

function randomString() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function startGoogleSignIn(returnTo: string) {
  const nonce = randomString();
  const state = randomString();
  localStorage.setItem(PENDING_KEY, JSON.stringify({ nonce, state, returnTo }));
  const params = new URLSearchParams({
    client_id: GOOGLE_CLIENT_ID,
    redirect_uri: appUrl(),
    response_type: 'id_token',
    scope: 'openid email profile',
    nonce,
    state,
    prompt: 'select_account',
  });
  location.assign('https://accounts.google.com/o/oauth2/v2/auth?' + params.toString());
}

export type RedirectResult = { idToken: string; returnTo: string } | { error: string; returnTo: string } | null;

/** If Google just sent the user back here, reads the result and cleans the address bar. */
export function takeRedirectResult(): RedirectResult {
  const hash = location.hash.replace(/^#/, '');
  if (!/(^|&)(id_token|error)=/.test(hash)) return null;
  const params = new URLSearchParams(hash);
  let pending: { nonce?: string; state?: string; returnTo?: string } = {};
  try {
    pending = JSON.parse(localStorage.getItem(PENDING_KEY) || '{}');
  } catch {
    /* ignore */
  }
  localStorage.removeItem(PENDING_KEY);
  const returnTo = pending.returnTo || '';
  history.replaceState(null, '', appUrl() + returnTo);

  if (params.get('error')) {
    const error = params.get('error') === 'access_denied' ? 'Sign-in was cancelled.' : `Google sign-in failed (${params.get('error')}).`;
    return { error, returnTo };
  }
  const idToken = params.get('id_token') || '';
  if (!pending.state || params.get('state') !== pending.state || tokenNonce(idToken) !== pending.nonce) {
    return { error: 'Sign-in could not be completed. Please try again.', returnTo };
  }
  return { idToken, returnTo };
}

function tokenNonce(idToken: string): string | undefined {
  try {
    const payload = idToken.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const json = decodeURIComponent(
      Array.from(atob(payload), (ch) => '%' + ch.charCodeAt(0).toString(16).padStart(2, '0')).join(''),
    );
    return JSON.parse(json).nonce;
  } catch {
    return undefined;
  }
}

/** Local development only: a token the fake server (test/dev-server.mjs) accepts. */
export function devIdToken(email: string) {
  const name = email.split('@')[0].replace(/[._-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  const claims = { email, name, given_name: name.split(' ')[0] };
  const json = new TextEncoder().encode(JSON.stringify(claims));
  const b64 = btoa(String.fromCharCode(...json)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return 'test.' + b64;
}
