import { useMemo, useState } from 'react';
import { rowBadge, rowMatches, rowSubtitle, rowTitle, tabSingular, tabTitle } from '../format';
import { EyeIcon, ImageIcon, PlusIcon, RefreshIcon, SearchIcon, SortIcon } from '../icons';
import { navigate, routeHash } from '../router';
import { loadTab, useTab } from '../store';

const SORT_KEY = 'readiness.newestFirst';

export function RowList({ tab, selectedId }: { tab: string; selectedId?: string }) {
  const { data, loading, error } = useTab(tab);
  const [query, setQuery] = useState('');
  const [newestFirst, setNewestFirst] = useState(() => localStorage.getItem(SORT_KEY) !== '0');

  const rows = useMemo(() => {
    if (!data) return [];
    const list = data.rows.filter((row) => rowMatches(row, query));
    return newestFirst ? list.reverse() : list;
  }, [data, query, newestFirst]);

  const canEdit = data?.access === 'edit';
  let status = '';
  if (loading) status = 'Updating…';
  else if (error && data) status = "Couldn't update. Showing saved copy.";
  else if (data) status = query ? `${rows.length} of ${data.rows.length}` : `${data.rows.length} rows`;

  function toggleSort() {
    setNewestFirst((v) => {
      localStorage.setItem(SORT_KEY, v ? '0' : '1');
      return !v;
    });
  }

  return (
    <div className="list">
      <div className="list-head">
        <div className="title-row">
          <h1>{tabTitle(tab)}</h1>
          {data?.access === 'view' && (
            <span className="chip">
              <EyeIcon /> View only
            </span>
          )}
          <span className="spacer" />
          {canEdit && (
            <button type="button" className="btn primary desktop-only" onClick={() => navigate({ tab, mode: 'new' })}>
              <PlusIcon /> New {tabSingular(tab)}
            </button>
          )}
          <button type="button" className="icon-btn" onClick={() => loadTab(tab)} disabled={loading} aria-label="Refresh">
            <span className={loading ? 'spin' : ''}>
              <RefreshIcon />
            </span>
          </button>
        </div>
        <label className="search">
          <SearchIcon />
          <input
            type="search"
            placeholder={`Search ${tabTitle(tab).toLowerCase()}`}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            enterKeyHint="search"
          />
        </label>
        <div className="list-meta">
          <span>{status}</span>
          <button type="button" className="link-btn" onClick={toggleSort}>
            <SortIcon /> {newestFirst ? 'Newest first' : 'Sheet order'}
          </button>
        </div>
      </div>

      {error && !data && (
        <div className="alert">
          {error.message}{' '}
          <button type="button" className="link-btn" onClick={() => loadTab(tab)}>
            Try again
          </button>
        </div>
      )}
      {!data && loading && (
        <ul className="rows" aria-hidden="true">
          {Array.from({ length: 8 }, (_, i) => (
            <li key={i} className="row-item skeleton">
              <span className="row-main">
                <span className="bar w40" />
                <span className="bar w70" />
              </span>
            </li>
          ))}
        </ul>
      )}
      {data && (
        <ul className="rows">
          {rows.map((row) => {
            const badge = rowBadge(data, row);
            const sub = rowSubtitle(data, row);
            const photos = data.photos[row.id]?.length || 0;
            return (
              <li key={row.id}>
                <a
                  href={routeHash({ tab, rowId: row.id })}
                  className={row.id === selectedId ? 'row-item selected' : 'row-item'}
                  onClick={(e) => {
                    e.preventDefault();
                    navigate({ tab, rowId: row.id }, { replace: !!selectedId });
                  }}
                >
                  <span className="row-main">
                    <span className="row-title">{rowTitle(data, row)}</span>
                    {sub && <span className="row-sub">{sub}</span>}
                  </span>
                  <span className="row-side">
                    {badge && <span className="badge">{badge}</span>}
                    {photos > 0 && (
                      <span className="photo-count" title={`${photos} photo${photos === 1 ? '' : 's'}`}>
                        <ImageIcon /> {photos}
                      </span>
                    )}
                  </span>
                </a>
              </li>
            );
          })}
        </ul>
      )}
      {data && !rows.length && <p className="empty">{query ? 'Nothing matches your search.' : 'No rows yet.'}</p>}

      {canEdit && (
        <button
          type="button"
          className="fab mobile-only"
          onClick={() => navigate({ tab, mode: 'new' })}
          aria-label={`New ${tabSingular(tab)}`}
        >
          <PlusIcon />
        </button>
      )}
    </div>
  );
}
