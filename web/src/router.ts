import { useSyncExternalStore } from 'react';

// Screens live in the address's #fragment, e.g. #/t/samples/r/<row id>/edit, so the phone's
// back gesture and the browser's back button move between them.

export interface Route {
  tab?: string;
  rowId?: string;
  mode?: 'view' | 'edit' | 'new';
}

export function parseRoute(hash: string): Route {
  const parts = hash.replace(/^#\/?/, '').split('/').filter(Boolean).map((p) => {
    try {
      return decodeURIComponent(p);
    } catch {
      return p;
    }
  });
  if (parts[0] !== 't' || !parts[1]) return {};
  const tab = parts[1];
  if (parts[2] === 'new') return { tab, mode: 'new' };
  if (parts[2] === 'r' && parts[3]) return { tab, rowId: parts[3], mode: parts[4] === 'edit' ? 'edit' : 'view' };
  return { tab };
}

export function routeHash(route: Route): string {
  if (!route.tab) return '#/';
  let hash = '#/t/' + encodeURIComponent(route.tab);
  if (route.mode === 'new') return hash + '/new';
  if (route.rowId) {
    hash += '/r/' + encodeURIComponent(route.rowId);
    if (route.mode === 'edit') hash += '/edit';
  }
  return hash;
}

const listeners = new Set<() => void>();
const notify = () => listeners.forEach((fn) => fn());
window.addEventListener('popstate', notify);
window.addEventListener('hashchange', notify);

let lastHash: string | null = null;
let lastRoute: Route = {};
function snapshot() {
  if (location.hash !== lastHash) {
    lastHash = location.hash;
    lastRoute = parseRoute(lastHash);
  }
  return lastRoute;
}

export function useRoute(): Route {
  return useSyncExternalStore((fn) => {
    listeners.add(fn);
    return () => listeners.delete(fn);
  }, snapshot);
}

function depth(): number {
  return (history.state && typeof history.state.depth === 'number' && history.state.depth) || 0;
}

export function navigate(route: Route, opts: { replace?: boolean } = {}) {
  const hash = routeHash(route);
  if (opts.replace) history.replaceState({ depth: depth() }, '', hash);
  else history.pushState({ depth: depth() + 1 }, '', hash);
  notify();
}

/** Goes back when the previous screen is in the app; otherwise (e.g. opened from a link) to `fallback`. */
export function goBack(fallback: Route) {
  if (depth() > 0) history.back();
  else navigate(fallback, { replace: true });
}
