import type { Column } from './types';

/**
 * Columns whose name mentions "link" or "url" (such as "viewer links") hold links, one per line,
 * optionally with a name in front: "aligned stack https://...". The app shows them as buttons.
 */
export function isLinkColumn(col: Column): boolean {
  return /link|url/i.test(col.name);
}

export interface LinkLine {
  /** The text around the link, or '' when the line is only a link. */
  label: string;
  /** Only http(s) links are ever made clickable. */
  url?: string;
  host?: string;
}

// Stops at whitespace and at characters that can't appear unescaped in a URL.
const URL_RE = /https?:\/\/[^\s<>"'`]+/i;
// Punctuation that usually ends the sentence rather than the link.
const TRAILING = /[.,;:!?)\]}]+$/;

export function parseLinkLines(text: string): LinkLine[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const m = URL_RE.exec(line);
      if (!m) return { label: line };
      let url = m[0];
      const trail = TRAILING.exec(url);
      // Keep a closing bracket that belongs to the link, as in .../Foo_(bar).
      if (trail && !(trail[0] === ')' && url.includes('('))) url = url.slice(0, -trail[0].length);
      let host = '';
      try {
        const u = new URL(url);
        if (u.protocol !== 'http:' && u.protocol !== 'https:') return { label: line };
        host = u.host;
      } catch {
        return { label: line };
      }
      // Punctuation left over from the end of the link is not part of the name.
      const after = line.slice(m.index + url.length).replace(/^[.,;:!?)\]}]+/, '');
      const label = (line.slice(0, m.index) + ' ' + after)
        .replace(/\s+/g, ' ')
        .replace(/^[\s:|–—-]+|[\s:|–—-]+$/g, '')
        .trim();
      return { label, url, host };
    });
}

/** Splits text into plain parts and http(s) links, for showing URLs in any field as links. */
export function splitLinks(text: string): { text: string; url?: string }[] {
  const parts: { text: string; url?: string }[] = [];
  const re = new RegExp(URL_RE.source, 'gi');
  let last = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    let url = m[0];
    const trail = TRAILING.exec(url);
    if (trail && !(trail[0] === ')' && url.includes('('))) url = url.slice(0, -trail[0].length);
    if (m.index > last) parts.push({ text: text.slice(last, m.index) });
    parts.push({ text: url, url });
    last = m.index + url.length;
    re.lastIndex = last;
  }
  if (last < text.length) parts.push({ text: text.slice(last) });
  return parts;
}
