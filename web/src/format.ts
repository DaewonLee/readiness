import type { Column, Row, TabData } from './types';

const TAB_NAMES: Record<string, { plural: string; singular: string }> = {
  samples: { plural: 'Samples', singular: 'sample' },
  series: { plural: 'Series', singular: 'series' },
  knives: { plural: 'Knives', singular: 'knife' },
};

export function tabTitle(tab: string) {
  return TAB_NAMES[tab]?.plural ?? tab.charAt(0).toUpperCase() + tab.slice(1);
}

export function tabSingular(tab: string) {
  return TAB_NAMES[tab]?.singular ?? tab;
}

export function columnLabel(col: Column) {
  return col.name || `Column ${col.letter}`;
}

/** The row's name in lists and headings, e.g. "S4", "#12" (series numbers), "Diatome hi 15159". */
export function rowTitle(data: TabData, row: Row) {
  const text = data.settings.label.map((c) => row.v[c]).filter(Boolean).join(' ');
  if (!text) return `Row ${row.r}`;
  return /^\d+$/.test(text) ? `#${text}` : text;
}

export function rowBadge(data: TabData, row: Row) {
  return data.settings.badge ? row.v[data.settings.badge] || '' : '';
}

export function rowSubtitle(data: TabData, row: Row) {
  return data.settings.subtitle.map((c) => row.v[c]).filter(Boolean).join(' · ');
}

/** Case-insensitive match of every word in the query against any value in the row. */
export function rowMatches(row: Row, query: string) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const text = Object.values(row.v).join(' \u0000 ').toLowerCase();
  return words.every((w) => text.includes(w));
}

/** Today as the sheet shows dates, e.g. 12/13/2026. */
export function todayText() {
  const d = new Date();
  return `${d.getMonth() + 1}/${d.getDate()}/${d.getFullYear()}`;
}

/** Distinct values in a column, most used first, for the form's suggestion list. */
export function columnValues(data: TabData, c: number, limit = 40): string[] {
  const counts = new Map<string, number>();
  data.rows.forEach((row) => {
    const value = row.v[c];
    if (value && value.length <= 60) counts.set(value, (counts.get(value) || 0) + 1);
  });
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([value]) => value);
}
