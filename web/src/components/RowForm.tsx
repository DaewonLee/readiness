import { useEffect, useMemo, useRef, useState } from 'react';
import { api, ApiError } from '../api';
import { columnLabel, columnValues, rowTitle, tabSingular, todayText } from '../format';
import { isLinkColumn } from '../links';
import { goBack, navigate } from '../router';
import { loadTab, peekTab, putRow, useStoreVersion, useTab } from '../store';
import { toast } from '../toast';
import type { Change, Column, Row, TabData, UserProfile } from '../types';

/**
 * Columns whose values usually come from another tab: the form also suggests that tab's values.
 * Keys are lower-case column names.
 */
const REFERENCES: Record<string, Record<string, { tab: string; column: string }>> = {
  series: {
    'sample id': { tab: 'samples', column: 'sample id' },
    'knife id': { tab: 'knives', column: 'sn' },
  },
};

// A field to focus when the form next opens, by column name (set by "Add link" on a row).
let pendingFocus: string | null = null;
export function focusFieldOnOpen(columnName: string) {
  pendingFocus = columnName;
}

const clean = (s: string | undefined) => (s ?? '').replace(/\r\n?/g, '\n').trim();
const columnsKey = (cols: Column[]) => cols.map((c) => `${c.c}:${c.name}`).join('|');

function defaultsFor(data: TabData, user: UserProfile): Record<number, string> {
  const values: Record<number, string> = {};
  const firstName = user.givenName || user.name.split(' ')[0] || '';
  data.columns.forEach((col) => {
    const name = col.name.toLowerCase();
    if (/prepar/.test(name) && firstName) values[col.c] = firstName;
    if (name === 'date' || name === 'start') values[col.c] = todayText();
  });
  return values;
}

export function RowForm({ tab, rowId, user }: { tab: string; rowId?: string; user: UserProfile }) {
  const isNew = !rowId;
  const { data, error: loadError } = useTab(tab);
  useStoreVersion(); // so suggestions update when another tab's rows arrive
  const row = rowId ? data?.rows.find((r) => r.id === rowId) : undefined;

  // The form keeps its own copy of the columns, the row as it was when editing started
  // (`base`) and what's typed (`values`), all keyed by column number.
  const [formCols, setFormCols] = useState<Column[] | null>(null);
  const [base, setBase] = useState<Row | undefined>();
  const [values, setValues] = useState<Record<number, string> | null>(null);
  const [changedInSheet, setChangedInSheet] = useState<Record<number, string>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const errorBox = useRef<HTMLDivElement>(null);

  // The message sits at the top of the form; bring it into view when it appears.
  useEffect(() => {
    if (error) errorBox.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [error]);

  useEffect(() => {
    if (values || !data) return;
    if (isNew) {
      setFormCols(data.columns);
      setValues(defaultsFor(data, user));
    } else if (row) {
      setFormCols(data.columns);
      setBase(row);
      setValues({ ...row.v });
    }
  }, [data, row, isNew, values, user]);

  // "Add link": put the cursor on a new line at the end of that field.
  useEffect(() => {
    if (!pendingFocus || !formCols || !values) return;
    const col = formCols.find((c) => c.name === pendingFocus);
    pendingFocus = null;
    if (!col) return;
    const current = values[col.c] || '';
    if (current.trim()) setValues((prev) => ({ ...prev!, [col.c]: current.replace(/\s*$/, '\n') }));
    requestAnimationFrame(() => {
      const el = document.getElementById(`field-${col.c}`) as HTMLTextAreaElement | HTMLInputElement | null;
      if (!el) return;
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
      el.scrollIntoView({ block: 'center' });
    });
  }, [formCols, values]);

  // Load the tabs that feed suggestions (e.g. sample IDs while logging a series).
  useEffect(() => {
    Object.values(REFERENCES[tab] || {}).forEach((ref) => {
      if (user.tabs.some((t) => t.name === ref.tab) && !peekTab(ref.tab)) loadTab(ref.tab);
    });
  }, [tab, user.tabs]);

  const changes: Change[] = useMemo(() => {
    if (!formCols || !values) return [];
    return formCols
      .filter((col) => !base?.f?.includes(col.c))
      .filter((col) => clean(values[col.c]) !== (isNew ? '' : base?.v[col.c] || ''))
      .map((col) => ({ c: col.c, name: col.name, from: base?.v[col.c] || '', to: clean(values[col.c]) }));
  }, [formCols, values, base, isNew]);
  const dirty = changes.length > 0;

  /**
   * Columns were inserted, deleted or moved in the sheet while the form was open: rebuild the
   * form from the sheet's latest rows, carrying over what the user typed by column name.
   */
  function remap(fresh: TabData, oldCols: Column[], edits: Change[], message: string) {
    const latest = isNew ? undefined : fresh.rows.find((r) => r.id === rowId);
    if (!isNew && !latest) {
      setError('This row is no longer in the sheet. It may have been deleted.');
      return;
    }
    const next: Record<number, string> = isNew ? {} : { ...latest!.v };
    edits.forEach((ch) => {
      const old = oldCols.find((col) => col.c === ch.c);
      const target = old && fresh.columns.find((col) => (old.name ? col.name === old.name : !col.name && col.letter === old.letter));
      if (target) next[target.c] = ch.to;
    });
    setFormCols(fresh.columns);
    setBase(latest);
    setValues(next);
    setChangedInSheet({});
    setError(message);
  }

  const COLUMNS_MOVED = "The sheet's columns were changed while this form was open. The form now matches the sheet and your entries were kept; check them, then save.";

  // Fresh rows arrived with a different set of columns (e.g. the form opened from the saved copy).
  useEffect(() => {
    if (data && formCols && values && columnsKey(data.columns) !== columnsKey(formCols)) {
      remap(data, formCols, changes, COLUMNS_MOVED);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const back = isNew ? { tab } : { tab, rowId };
  function cancel() {
    if (dirty && !confirm('Discard your changes?')) return;
    goBack(back);
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!data || !values || !formCols || saving) return;
    setError('');
    if (!dirty) {
      if (isNew) setError('Fill in at least one field.');
      else goBack(back);
      return;
    }
    setSaving(true);
    try {
      if (isNew) {
        const entered: Record<number, string> = {};
        const names: Record<number, string> = {};
        changes.forEach((ch) => {
          entered[ch.c] = ch.to;
          names[ch.c] = ch.name;
        });
        const added = await api.addRow(tab, entered, names);
        putRow(tab, added);
        toast(`Added ${rowTitle(data, added)}`);
        navigate({ tab, rowId: added.id }, { replace: true });
      } else {
        const updated = await api.updateRow(tab, rowId!, changes);
        putRow(tab, updated);
        toast('Saved');
        goBack(back);
      }
    } catch (err) {
      const apiErr = err as ApiError;
      setSaving(false);
      if (apiErr.code === 'columns_changed') {
        const fresh = await loadTab(tab);
        if (fresh) remap(fresh, formCols, changes, COLUMNS_MOVED);
        else setError(apiErr.message);
      } else if (apiErr.code === 'conflict' && base) {
        await showLatest(apiErr.message);
      } else {
        setError(apiErr.message);
      }
    }
  }

  /** After a conflict: load the sheet's latest values, keeping what the user typed. */
  async function showLatest(message: string) {
    const fresh = await loadTab(tab);
    if (fresh && formCols && columnsKey(fresh.columns) !== columnsKey(formCols)) {
      remap(fresh, formCols, changes, `${message} ${COLUMNS_MOVED}`);
      return;
    }
    const latest = fresh?.rows.find((r) => r.id === rowId);
    if (!fresh || !latest || !base) {
      setError(`${message} This row could not be reloaded; it may have been deleted.`);
      return;
    }
    const moved: Record<number, string> = {};
    fresh.columns.forEach((col) => {
      if ((base.v[col.c] || '') !== (latest.v[col.c] || '')) moved[col.c] = latest.v[col.c] || '';
    });
    setValues((prev) => {
      const next = { ...prev };
      Object.keys(moved).forEach((key) => {
        const c = Number(key);
        if (clean(prev?.[c]) === (base.v[c] || '')) next[c] = moved[c]; // untouched field: take the new value
      });
      return next;
    });
    setBase(latest);
    setChangedInSheet(moved);
    setError(`${message} The form now has the latest values from the sheet; changed fields are marked. Check them, then save again.`);
  }

  if (!data || (!isNew && !row && !base)) {
    return (
      <div className="detail">
        <div className="detail-bar">
          <button type="button" className="btn ghost" onClick={() => goBack(back)}>
            Cancel
          </button>
        </div>
        <div className="detail-body">
          {loadError ? <div className="alert">{loadError.message}</div> : data ? <div className="alert">This row isn't in the sheet anymore.</div> : <div className="spinner" />}
        </div>
      </div>
    );
  }

  const title = isNew ? `New ${tabSingular(tab)}` : `Edit ${rowTitle(data, base || row!)}`;

  return (
    <form className="detail form" onSubmit={save} noValidate>
      <div className="detail-bar">
        <button type="button" className="btn ghost" onClick={cancel} disabled={saving}>
          Cancel
        </button>
        <div className="detail-title center">
          <h2>{title}</h2>
        </div>
        <button type="submit" className="btn primary" disabled={saving || (!dirty && !isNew)}>
          {saving ? 'Saving…' : isNew ? 'Add' : 'Save'}
        </button>
      </div>
      <div className="detail-body">
        {error && (
          <div className="alert" role="alert" ref={errorBox}>
            {error}
          </div>
        )}
        {values &&
          formCols &&
          formCols.map((col) => (
            <Field
              key={col.c}
              col={col}
              data={data}
              tab={tab}
              value={values[col.c] || ''}
              formula={!!base?.f?.includes(col.c)}
              changedTo={col.c in changedInSheet ? changedInSheet[col.c] : undefined}
              onChange={(v) => setValues((prev) => ({ ...prev, [col.c]: v }))}
              disabled={saving}
            />
          ))}
      </div>
    </form>
  );
}

function Field(props: {
  col: Column;
  data: TabData;
  tab: string;
  value: string;
  formula: boolean;
  changedTo?: string;
  onChange: (value: string) => void;
  disabled: boolean;
}) {
  const { col, data, tab, value, formula, changedTo, onChange, disabled } = props;
  const id = `field-${col.c}`;
  const isLabel = data.settings.label.includes(col.c);
  const links = isLinkColumn(col);
  const long = links || /note|comment/i.test(col.name) || value.length > 50 || value.includes('\n');

  const ref = REFERENCES[tab]?.[col.name.trim().toLowerCase()];
  const other = ref ? peekTab(ref.tab) : undefined;
  const suggestions = useMemo(() => {
    if (isLabel || links) return [];
    const own = columnValues(data, col.c);
    const otherCol = other?.columns.find((c) => c.name.trim().toLowerCase() === ref!.column);
    const extra = other && otherCol ? columnValues(other, otherCol.c, 200) : [];
    return [...new Set([...own, ...extra])];
  }, [data, col, ref, other, isLabel, links]);

  const placeholder = useMemo(() => {
    if (!isLabel) return undefined;
    const last = [...data.rows].reverse().find((r) => r.v[col.c]);
    return last ? `Last: ${last.v[col.c]}` : undefined;
  }, [data, col, isLabel]);

  return (
    <div className={changedTo !== undefined ? 'form-field changed' : 'form-field'}>
      <label htmlFor={id}>{columnLabel(col)}</label>
      {formula ? (
        <div className="readonly" id={id}>
          {value || '—'} <span className="fx">formula · change it in the sheet</span>
        </div>
      ) : links ? (
        <textarea
          id={id}
          value={value}
          rows={3}
          onChange={(e) => onChange(e.target.value)}
          placeholder={'https://…\naligned https://…'}
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          aria-describedby={`${id}-hint`}
          disabled={disabled}
        />
      ) : long ? (
        <textarea id={id} value={value} rows={3} onChange={(e) => onChange(e.target.value)} disabled={disabled} />
      ) : (
        <input
          id={id}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          list={suggestions.length ? `${id}-list` : undefined}
          placeholder={placeholder}
          autoComplete="off"
          disabled={disabled}
        />
      )}
      {links && !formula && (
        <p className="field-hint" id={`${id}-hint`}>
          One link per line. To name a link, type the name before it on the same line.
        </p>
      )}
      {suggestions.length > 0 && !formula && (
        <datalist id={`${id}-list`}>
          {suggestions.map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
      )}
      {changedTo !== undefined && <p className="field-note">Now in the sheet: “{changedTo || '(empty)'}”</p>}
    </div>
  );
}
