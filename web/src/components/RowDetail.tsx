import { useState } from 'react';
import { columnLabel, rowBadge, rowTitle } from '../format';
import { BackIcon, EditIcon } from '../icons';
import { goBack, navigate } from '../router';
import { loadTab, useTab } from '../store';
import { Photos } from './Photos';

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
  const filled = data.columns.filter((col) => row.v[col.c]);
  const empty = data.columns.filter((col) => !row.v[col.c]);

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
        <Photos tab={tab} itemId={row.id} photos={data.photos[row.id] || []} canEdit={canEdit} />
        <dl className="fields">
          {filled.map((col) => (
            <div className="field" key={col.c}>
              <dt>
                {columnLabel(col)}
                {row.f?.includes(col.c) && <span className="fx">formula</span>}
              </dt>
              <dd>{row.v[col.c]}</dd>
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
