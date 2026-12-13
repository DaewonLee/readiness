import type { Change, Photo, Row, TabData, UserProfile } from './types';

export const API_URL = (import.meta.env.VITE_API_URL || '').trim();
const SESSION_KEY = 'readiness.session';

export class ApiError extends Error {
  constructor(public code: string, message: string) {
    super(message);
  }
}

let session: string | null = localStorage.getItem(SESSION_KEY);
const authLostListeners = new Set<(err: ApiError) => void>();

export function hasSession() {
  return !!session;
}

export function setSession(value: string | null) {
  session = value;
  if (value) localStorage.setItem(SESSION_KEY, value);
  else localStorage.removeItem(SESSION_KEY);
}

/** Called when the server says the session is no longer valid (expired, or access removed). */
export function onAuthLost(fn: (err: ApiError) => void) {
  authLostListeners.add(fn);
  return () => authLostListeners.delete(fn);
}

async function call<T>(action: string, body: Record<string, unknown> = {}): Promise<T> {
  if (!API_URL) throw new ApiError('not_configured', 'The app is not connected to its server yet.');
  let res: Response;
  try {
    // A plain-text body keeps this a "simple" request, which Apps Script web apps accept
    // from other sites without a CORS preflight.
    res = await fetch(API_URL, { method: 'POST', body: JSON.stringify({ action, session, ...body }) });
  } catch {
    throw new ApiError('network', "Can't reach the server. Check your internet connection and try again.");
  }
  let json: { ok: boolean; data?: T; error?: string; message?: string };
  try {
    json = await res.json();
  } catch {
    throw new ApiError('server_error', `The server sent an unexpected response (HTTP ${res.status}).`);
  }
  if (!json.ok) {
    const err = new ApiError(json.error || 'server_error', json.message || 'Something went wrong.');
    if (action !== 'login' && (err.code === 'auth_required' || err.code === 'no_access')) {
      authLostListeners.forEach((fn) => fn(err));
    }
    throw err;
  }
  return json.data as T;
}

export const api = {
  login: (idToken: string) => call<{ session: string; user: UserProfile }>('login', { idToken }),
  me: () => call<UserProfile>('me'),
  getTab: (tab: string) => call<TabData>('getTab', { tab }),
  addRow: (tab: string, values: Record<number, string>, names: Record<number, string>) =>
    call<Row>('addRow', { tab, values, names }),
  updateRow: (tab: string, id: string, changes: Change[]) => call<Row>('updateRow', { tab, id, changes }),
  getPhotos: (photoIds: string[], size: 'thumb' | 'full') =>
    call<Record<string, string | null>>('getPhotos', { photoIds, size }),
  uploadPhoto: (tab: string, itemId: string, image: string, thumb: string, caption: string) =>
    call<Photo>('uploadPhoto', { tab, itemId, image, thumb, caption }),
};
