import { useEffect, useState } from 'react';

// Phones keep a home-screen app running, and browsers keep pages for a few minutes, so an open
// copy of the app can be older than the one on GitHub. Check now and then, and offer a reload.

const CHECK_EVERY_MS = 60_000;

/** Returns the newer published version, once there is one; null otherwise. */
export function useNewerVersion(): string | null {
  const [newer, setNewer] = useState<string | null>(null);
  useEffect(() => {
    if (__APP_VERSION__ === 'dev') return;
    let lastCheck = 0;
    const check = async () => {
      if (document.visibilityState !== 'visible' || Date.now() - lastCheck < CHECK_EVERY_MS) return;
      lastCheck = Date.now();
      try {
        const res = await fetch(`./version.json?t=${Date.now()}`, { cache: 'no-store' });
        if (!res.ok) return;
        const { version } = (await res.json()) as { version?: string };
        if (version && version !== __APP_VERSION__) setNewer(version);
      } catch {
        // Offline or GitHub unreachable: try again later.
      }
    };
    const first = setTimeout(check, 2000);
    const timer = setInterval(check, CHECK_EVERY_MS);
    document.addEventListener('visibilitychange', check);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
    };
  }, []);
  return newer;
}

/** Loads the newest version. The ?v= makes it a new address, so no saved copy is reused. */
export function reloadToVersion(version: string) {
  location.replace(`${location.pathname}?v=${encodeURIComponent(version)}${location.hash}`);
}

/** After reloadToVersion, tidy the address back to normal (the app routes on the #hash only). */
export function tidyVersionParam() {
  if (/[?&]v=/.test(location.search)) history.replaceState(history.state, '', location.pathname + location.hash);
}
