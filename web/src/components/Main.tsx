import { useEffect, useLayoutEffect, useRef } from 'react';
import { tabTitle } from '../format';
import { navigate, useRoute } from '../router';
import { loadTab, tabAge } from '../store';
import type { UserProfile } from '../types';
import { RowDetail } from './RowDetail';
import { RowForm } from './RowForm';
import { RowList } from './RowList';

const STALE_MS = 60_000;

export function Main({ user, onSignOut }: { user: UserProfile; onSignOut: () => void }) {
  const route = useRoute();
  const tabNames = user.tabs.map((t) => t.name);
  const tab = route.tab && tabNames.includes(route.tab) ? route.tab : tabNames[0];

  useEffect(() => {
    if (tab && route.tab !== tab) navigate({ tab }, { replace: true });
  }, [tab, route.tab]);

  // Close the account menu when tapping anywhere else.
  useEffect(() => {
    const onPointer = (e: PointerEvent) => {
      document.querySelectorAll('details.account[open]').forEach((el) => {
        if (!el.contains(e.target as Node)) el.removeAttribute('open');
      });
    };
    document.addEventListener('pointerdown', onPointer);
    return () => document.removeEventListener('pointerdown', onPointer);
  }, []);

  // The detail pane stays on screen between rows, so start each row (or its form) at the top.
  const detailPane = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (detailPane.current) detailPane.current.scrollTop = 0;
  }, [route.tab, route.rowId, route.mode]);

  // Coming back to the app after a while: fetch fresh rows.
  useEffect(() => {
    if (!tab) return;
    const onVisible = () => {
      if (document.visibilityState === 'visible' && tabAge(tab) > STALE_MS) loadTab(tab);
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [tab]);

  if (!tab) {
    return (
      <div className="login">
        <div className="login-card">
          <h1>No tabs yet</h1>
          <p>You're signed in as {user.email}, but you don't have access to any tabs yet. Ask the admin.</p>
          <button className="btn" onClick={onSignOut}>
            Sign out
          </button>
        </div>
      </div>
    );
  }

  const detailOpen = !!route.rowId || route.mode === 'new';
  let detail = (
    <div className="detail-empty">
      <p>Select a row to see its details.</p>
    </div>
  );
  if (route.mode === 'new') detail = <RowForm key={`new-${tab}`} tab={tab} user={user} />;
  else if (route.rowId && route.mode === 'edit') detail = <RowForm key={`edit-${route.rowId}`} tab={tab} rowId={route.rowId} user={user} />;
  else if (route.rowId) detail = <RowDetail key={route.rowId} tab={tab} rowId={route.rowId} />;

  const tabButtons = user.tabs.map((t) => (
    <button
      key={t.name}
      type="button"
      className={t.name === tab ? 'tab active' : 'tab'}
      aria-current={t.name === tab ? 'page' : undefined}
      onClick={() => t.name !== tab && navigate({ tab: t.name }, { replace: true })}
    >
      {tabTitle(t.name)}
    </button>
  ));

  return (
    <div className={detailOpen ? 'shell detail-open' : 'shell'}>
      <header className="topbar">
        <div className="brand">
          <img src="./icon.svg" alt="" />
          <span>Readiness</span>
        </div>
        <nav className="tabs tabs-top" aria-label="Tabs">
          {tabButtons}
        </nav>
        <details className="account">
          <summary aria-label="Account">{(user.givenName || user.name || user.email).charAt(0).toUpperCase()}</summary>
          <div className="menu">
            <p className="menu-name">{user.name || user.email}</p>
            <p className="menu-email">{user.email}</p>
            {user.isAdmin && <p className="menu-role">Admin</p>}
            <p className="menu-version">Version {__APP_VERSION__}</p>
            <button type="button" className="btn" onClick={onSignOut}>
              Sign out
            </button>
          </div>
        </details>
      </header>
      <main className="panes">
        <section className="pane list-pane" aria-label={tabTitle(tab)}>
          <RowList key={tab} tab={tab} selectedId={route.rowId} />
        </section>
        <section className="pane detail-pane" ref={detailPane}>
          {detail}
        </section>
      </main>
      <nav className="tabs tabs-bottom" aria-label="Tabs">
        {tabButtons}
      </nav>
    </div>
  );
}
