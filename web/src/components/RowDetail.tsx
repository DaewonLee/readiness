import { useState } from 'react';
import { columnLabel, rowBadge, rowTitle } from '../format';
import { BackIcon, EditIcon, ExternalIcon, PlusIcon } from '../icons';
import { isLinkColumn, parseLinkLines, splitLinks } from '../links';
import { goBack, navigate } from '../router';
import { loadTab, useTab } from '../store';
import { Photos } from './Photos';
import { focusFieldOnOpen } from './RowForm';

export function RowDetail({ tab, rowId }: { tab: string; rowId: string }) {
  const { data, error } = useTab(tab);
  const [showEmpty, setShowEmpty] = useState(false);
  const row = data?.rows.find((r) => r.id === rowId);

  const backButton = (
    <button type="button" className="icon-btn back" onClick={() => goBack({ tab })} aria-label="Back to list">
      <BackIcon />
    </button>
  );

  if (!data || !row) {
    return (
      <div className="detail">
        <div className="detail-bar">{backButton}</div>
        <div className="detail-body">
          {!data && !error && <div className="spinner" />}
          {!data && error && <div className="alert">{error.message}</div>}
          {data && (
            <div className="alert">
              This row isn't in the sheet anymore. It may have been deleted.{' '}
              <button type="button" className="link-btn" onClick={() => loadTab(tab)}>
                Reload
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  const title = rowTitle(data, row);
  const badge = rowBadge(data, row);
  const canEdit = data.access === 'edit';
  // Link columns always show, even when empty, so it's clear where links go.
  const linkCols = data.columns.filter(isLinkColumn);
  const filled = data.columns.filter((col) => row.v[col.c] && !isLinkColumn(col));
  const empty = data.columns.filter((col) => !row.v[col.c] && !isLinkColumn(col));
  const addLink = (name: string) => {
    focusFieldOnOpen(name);
    navigate({ tab, rowId, mode: 'edit' });
  };

  return (
    <div className="detail">
      <div className="detail-bar">
        {backButton}
        <div className="detail-title">
          <h2>{title}</h2>
          {badge && <span className="badge">{badge}</span>}
        </div>
        {canEdit && (
          <button type="button" className="btn" onClick={() => navigate({ tab, rowId, mode: 'edit' })}>
            <EditIcon /> Edit
          </button>
        )}
      </div>
      <div className="detail-body">
        {linkCols.map((col) => (
          <LinkList
            key={col.c}
            title={columnLabel(col)}
            text={row.v[col.c] || ''}
            onAdd={canEdit && !row.f?.includes(col.c) ? () => addLink(col.name) : undefined}
          />
        ))}
        <Photos tab={tab} itemId={row.id} photos={data.photos[row.id] || []} canEdit={canEdit} />
        <dl className="fields">
          {filled.map((col) => (
            <div className="field" key={col.c}>
              <dt>
                {columnLabel(col)}
                {row.f?.includes(col.c) && <span className="fx">formula</span>}
              </dt>
              <dd>
                <Linkified text={row.v[col.c]} />
              </dd>
            </div>
          ))}
        </dl>
        {empty.length > 0 && (
          <button type="button" className="link-btn more" onClick={() => setShowEmpty((v) => !v)}>
            {showEmpty ? 'Hide' : 'Show'} {empty.length} empty field{empty.length === 1 ? '' : 's'}
          </button>
        )}
        {showEmpty && (
          <dl className="fields muted">
            {empty.map((col) => (
              <div className="field" key={col.c}>
                <dt>{columnLabel(col)}</dt>
                <dd>—</dd>
              </div>
            ))}
          </dl>
        )}
        <p className="footnote">
          Row {row.r} of the “{tab}” tab
        </p>
      </div>
    </div>
  );
}

/** A links column, shown as one button per link. Lines without a link show as plain text. */
function LinkList({ title, text, onAdd }: { title: string; text: string; onAdd?: () => void }) {
  const lines = parseLinkLines(text);
  return (
    <section className="links" aria-label={title}>
      <div className="links-head">
        <h3>{title}</h3>
        {onAdd && (
          <button type="button" className="link-btn" onClick={onAdd}>
            <PlusIcon /> Add link
          </button>
        )}
      </div>
      {lines.length === 0 && <p className="links-empty">No links yet.</p>}
      <ul>
        {lines.map((line, i) =>
          line.url ? (
            <li key={i}>
              <a className="link-card" href={line.url} target="_blank" rel="noopener noreferrer">
                <span className="link-text">
                  <span className="link-label">{line.label || line.host}</span>
                  <span className="link-url">{line.label ? line.host : line.url.replace(/^https?:\/\//i, '')}</span>
                </span>
                <ExternalIcon />
              </a>
            </li>
          ) : (
            <li key={i} className="link-plain">
              {line.label}
            </li>
          ),
        )}
      </ul>
    </section>
  );
}

/** Shows text with any http(s) addresses in it as links. */
function Linkified({ text }: { text: string }) {
  const parts = splitLinks(text);
  if (parts.length === 1 && !parts[0].url) return <>{text}</>;
  return (
    <>
      {parts.map((p, i) =>
        p.url ? (
          <a key={i} href={p.url} target="_blank" rel="noopener noreferrer">
            {p.text}
          </a>
        ) : (
          <span key={i}>{p.text}</span>
        ),
      )}
    </>
  );
}
