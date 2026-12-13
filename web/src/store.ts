import { useEffect, useSyncExternalStore } from 'react';
import { api, ApiError } from './api';
import type { Photo, Row, TabData } from './types';

// Keeps each tab's rows in memory (and in localStorage, so the app opens instantly with the
// last known data while it fetches fresh rows), plus photo thumbnails.

export interface TabState {
  data?: TabData;
  loading: boolean;
  error?: ApiError;
  fetchedAt?: number;
}

const CACHE_PREFIX = 'readiness.tab.';
const tabs = new Map<string, TabState>();
const inflight = new Map<string, Promise<TabData | undefined>>();
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((fn) => fn());
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};

function readCache(tab: string): TabData | undefined {
  try {
    const text = localStorage.getItem(CACHE_PREFIX + tab);
    return text ? (JSON.parse(text) as TabData) : undefined;
  } catch {
    return undefined;
  }
}

function writeCache(data: TabData) {
  try {
    localStorage.setItem(CACHE_PREFIX + data.tab, JSON.stringify(data));
  } catch {
    /* storage full or unavailable: the app still works, just without the offline copy */
  }
}

function getState(tab: string): TabState {
  let state = tabs.get(tab);
  if (!state) {
    state = { loading: false, data: readCache(tab) };
    tabs.set(tab, state);
  }
  return state;
}

function setState(tab: string, patch: Partial<TabState>) {
  const next = { ...getState(tab), ...patch };
  tabs.set(tab, next);
  if (patch.data) writeCache(patch.data);
  version++;
  notify();
}

let version = 0;

/** Re-renders the caller whenever any tab's data changes (e.g. a tab that feeds suggestions). */
export function useStoreVersion(): number {
  return useSyncExternalStore(subscribe, () => version);
}

export function loadTab(tab: string): Promise<TabData | undefined> {
  const running = inflight.get(tab);
  if (running) return running;
  setState(tab, { loading: true });
  const promise = api
    .getTab(tab)
    .then((data) => {
      setState(tab, { data, loading: false, error: undefined, fetchedAt: Date.now() });
      return data;
    })
    .catch((error: ApiError) => {
      setState(tab, { loading: false, error, fetchedAt: Date.now() });
      return undefined;
    })
    .finally(() => inflight.delete(tab));
  inflight.set(tab, promise);
  return promise;
}

/** Current state of a tab; fetches it the first time it's used in this session. */
export function useTab(tab: string): TabState {
  const state = useSyncExternalStore(subscribe, () => getState(tab));
  useEffect(() => {
    const s = getState(tab);
    if (!s.fetchedAt && !s.loading) loadTab(tab);
  }, [tab]);
  return state;
}

export function peekTab(tab: string): TabData | undefined {
  return getState(tab).data;
}

export function tabAge(tab: string): number {
  const at = getState(tab).fetchedAt;
  return at ? Date.now() - at : Infinity;
}

export function putRow(tab: string, row: Row) {
  const data = getState(tab).data;
  if (!data) return;
  const exists = data.rows.some((r) => r.id === row.id);
  const rows = exists ? data.rows.map((r) => (r.id === row.id ? row : r)) : [...data.rows, row];
  setState(tab, { data: { ...data, rows } });
}

export function putPhoto(tab: string, itemId: string, photo: Photo) {
  const data = getState(tab).data;
  if (!data) return;
  const photos = { ...data.photos, [itemId]: [...(data.photos[itemId] || []), photo] };
  setState(tab, { data: { ...data, photos } });
}

// ---- Photo thumbnails ----------------------------------------------------------------------

const thumbs = new Map<string, string | null>();
const thumbsLoading = new Set<string>();
let thumbVersion = 0;
const THUMB_BATCH = 12;

export function setThumb(id: string, dataUrl: string) {
  thumbs.set(id, dataUrl);
  thumbVersion++;
  notify();
}

/** Returns photoId -> data URL (null if missing, undefined while loading) for the given photos. */
export function useThumbs(ids: string[]): Map<string, string | null> {
  useSyncExternalStore(subscribe, () => thumbVersion);
  const key = ids.join(',');
  useEffect(() => {
    const missing = ids.filter((id) => !thumbs.has(id) && !thumbsLoading.has(id));
    for (let i = 0; i < missing.length; i += THUMB_BATCH) {
      const batch = missing.slice(i, i + THUMB_BATCH);
      batch.forEach((id) => thumbsLoading.add(id));
      api
        .getPhotos(batch, 'thumb')
        .then((result) => batch.forEach((id) => thumbs.set(id, result[id] ?? null)))
        .catch(() => batch.forEach((id) => thumbs.set(id, null)))
        .finally(() => {
          batch.forEach((id) => thumbsLoading.delete(id));
          thumbVersion++;
          notify();
        });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return thumbs;
}

/** Forgets everything (on sign-out), including the copies kept in localStorage. */
export function clearStore() {
  tabs.clear();
  thumbs.clear();
  Object.keys(localStorage)
    .filter((k) => k.startsWith(CACHE_PREFIX))
    .forEach((k) => localStorage.removeItem(k));
  thumbVersion++;
  notify();
}
