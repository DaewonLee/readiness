// A small in-memory stand-in for the Google Apps Script services that apps-script/Code.gs uses,
// so the server code can be tested and run locally. Each request runs Code.gs in a fresh VM
// context (like a real Apps Script execution), sharing the fake spreadsheet, Drive and
// properties between requests.
import crypto from 'node:crypto';
import fs from 'node:fs';
import vm from 'node:vm';

const CODE_PATH = new URL('../apps-script/Code.gs', import.meta.url);

// ---- Cell parsing, roughly as Google Sheets treats a value written by Apps Script ----------

const NUMBER_RE = /^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/;
const DATE_RE = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/;

export function parseInput(x) {
  if (x === null || x === undefined || x === '') return { v: '', f: '' };
  if (typeof x === 'number' || typeof x === 'boolean' || x instanceof Date) return { v: x, f: '' };
  const s = String(x);
  if (s.startsWith("'")) return { v: s.slice(1), f: '' };
  if (s.startsWith('=')) return { v: '#FORMULA', f: s };
  if (NUMBER_RE.test(s.trim())) return { v: Number(s), f: '' };
  const m = DATE_RE.exec(s.trim());
  if (m) return { v: new Date(Date.UTC(+m[3], +m[1] - 1, +m[2])), f: '' };
  if (/^[+@-]/.test(s)) return { v: '#ERROR!', f: '=' + s.slice(1) }; // Sheets reads these as formulas
  return { v: s, f: '' };
}

function display(v) {
  if (v === '' || v === null || v === undefined) return '';
  if (v instanceof Date) return `${v.getUTCMonth() + 1}/${v.getUTCDate()}/${v.getUTCFullYear()}`;
  return String(v);
}

// ---- Spreadsheet ---------------------------------------------------------------------------

class FakeRange {
  constructor(sheet, row, col, nr, nc) {
    Object.assign(this, { sheet, row, col, nr, nc });
  }
  cells(fn) {
    const out = [];
    for (let r = 0; r < this.nr; r++) {
      const line = [];
      for (let c = 0; c < this.nc; c++) line.push(fn(this.sheet.cell(this.row + r, this.col + c)));
      out.push(line);
    }
    return out;
  }
  getValues() { return this.cells((cell) => (cell.v instanceof Date ? new Date(cell.v) : cell.v)); }
  getDisplayValues() { return this.cells((cell) => display(cell.v)); }
  getFormulas() { return this.cells((cell) => cell.f); }
  setValues(values) {
    if (values.length !== this.nr || values.some((line) => line.length !== this.nc)) {
      throw new Error(`setValues: data has ${values.length} rows but the range has ${this.nr}`);
    }
    values.forEach((line, r) => line.forEach((x, c) => this.sheet.put(this.row + r, this.col + c, x)));
    return this;
  }
  setValue(x) {
    for (let r = 0; r < this.nr; r++) for (let c = 0; c < this.nc; c++) this.sheet.put(this.row + r, this.col + c, x);
    return this;
  }
  setFontWeight() { return this; }
}

export class FakeSheet {
  constructor(name, maxRows = 1000, maxCols = 26) {
    Object.assign(this, { name, maxRows, maxCols, data: [], hidden: new Set(), frozenRows: 0 });
  }
  cell(r, c) { return (this.data[r - 1] && this.data[r - 1][c - 1]) || { v: '', f: '' }; }
  put(r, c, x) {
    if (r > this.maxRows || c > this.maxCols) throw new Error(`put outside sheet ${this.name}: ${r},${c}`);
    while (this.data.length < r) this.data.push([]);
    const line = this.data[r - 1];
    while (line.length < c) line.push({ v: '', f: '' });
    line[c - 1] = parseInput(x);
  }
  filled(cell) { return cell.v !== '' || cell.f !== ''; }
  getName() { return this.name; }
  getLastRow() {
    for (let r = this.data.length; r >= 1; r--) if (this.data[r - 1].some((cell) => this.filled(cell))) return r;
    return 0;
  }
  getLastColumn() {
    let last = 0;
    this.data.forEach((line) => line.forEach((cell, i) => { if (this.filled(cell)) last = Math.max(last, i + 1); }));
    return last;
  }
  getMaxRows() { return this.maxRows; }
  getMaxColumns() { return this.maxCols; }
  insertColumnsAfter(after, n) {
    this.data.forEach((line) => {
      if (line.length > after) line.splice(after, 0, ...Array.from({ length: n }, () => ({ v: '', f: '' })));
    });
    this.maxCols += n;
  }
  hideColumns(c, n = 1) { for (let i = 0; i < n; i++) this.hidden.add(c + i); }
  setFrozenRows(n) { this.frozenRows = n; }
  getRange(row, col, nr = 1, nc = 1) {
    if (row < 1 || col < 1 || nr < 1 || nc < 1 || row + nr - 1 > this.maxRows || col + nc - 1 > this.maxCols) {
      throw new Error(`The coordinates of the range are outside the dimensions of the sheet (${this.name}: ${row},${col},${nr},${nc}).`);
    }
    return new FakeRange(this, row, col, nr, nc);
  }
  appendRow(values) {
    const r = this.getLastRow() + 1;
    if (r > this.maxRows) this.maxRows = r;
    if (values.length > this.maxCols) this.maxCols = values.length;
    values.forEach((x, i) => this.put(r, i + 1, x));
    return this;
  }
  // Test helpers
  displayRows() { return this.getRange(1, 1, Math.max(this.getLastRow(), 1), Math.max(this.getLastColumn(), 1)).getDisplayValues(); }
  header() { return this.displayRows()[0]; }
}

export class FakeSpreadsheet {
  constructor(timeZone = 'America/Chicago') {
    this.sheets = [];
    this.timeZone = timeZone;
  }
  addSheet(name, rows = [], maxCols = 26) {
    const sheet = new FakeSheet(name, Math.max(1000, rows.length), Math.max(maxCols, ...rows.map((r) => r.length)));
    rows.forEach((line, r) => line.forEach((x, c) => { if (x !== '') sheet.put(r + 1, c + 1, x); }));
    this.sheets.push(sheet);
    return sheet;
  }
  getSheetByName(name) { return this.sheets.find((s) => s.name === name) || null; }
  getSheets() { return [...this.sheets]; }
  insertSheet(name, index) {
    if (this.getSheetByName(name)) throw new Error(`A sheet with the name "${name}" already exists.`);
    const sheet = new FakeSheet(name);
    this.sheets.splice(index ?? this.sheets.length, 0, sheet);
    return sheet;
  }
  deleteSheet(sheet) { this.sheets = this.sheets.filter((s) => s !== sheet); }
  getSpreadsheetTimeZone() { return this.timeZone; }
}

// ---- Drive ---------------------------------------------------------------------------------

export class FakeDrive {
  constructor() {
    this.folders = new Map();
    this.files = new Map();
    this.n = 0;
  }
  id(prefix) { return `${prefix}${++this.n}AbCdEfGh`; }
  folderApi(id) {
    const drive = this;
    const rec = this.folders.get(id);
    return {
      getId: () => id,
      getName: () => rec.name,
      getUrl: () => `https://drive.google.com/drive/folders/${id}`,
      isTrashed: () => rec.trashed,
      createFolder: (name) => drive.createFolder(name, id),
      createFile: (blob) => {
        const fid = drive.id('1file');
        drive.files.set(fid, { name: blob.getName(), bytes: blob.getBytes(), parent: id, mime: blob.getContentType() });
        return drive.fileApi(fid);
      },
    };
  }
  fileApi(id) {
    const rec = this.files.get(id);
    return {
      getId: () => id,
      getName: () => rec.name,
      getUrl: () => `https://drive.google.com/file/d/${id}/view?usp=drivesdk`,
      getBlob: () => makeBlob(rec.bytes, rec.mime, rec.name),
    };
  }
  createFolder(name, parent = 'root') {
    const id = this.id('1fold');
    this.folders.set(id, { name, parent, trashed: false });
    return this.folderApi(id);
  }
  getFolderById(id) {
    if (!this.folders.has(id)) throw new Error(`No item with the given ID could be found: ${id}`);
    return this.folderApi(id);
  }
  getFileById(id) {
    if (!this.files.has(id)) throw new Error(`No item with the given ID could be found: ${id}`);
    return this.fileApi(id);
  }
}

// ---- Utilities -----------------------------------------------------------------------------

const toSigned = (buf) => Array.from(new Int8Array(buf.buffer, buf.byteOffset, buf.length));
const toBuffer = (data) => (typeof data === 'string' ? Buffer.from(data, 'utf8') : Buffer.from(data.map((b) => b & 255)));

function makeBlob(data, contentType = 'application/octet-stream', name = '') {
  const buf = toBuffer(data ?? '');
  return {
    getBytes: () => toSigned(buf),
    getDataAsString: () => buf.toString('utf8'),
    getContentType: () => contentType,
    getName: () => name,
    setName(n) { name = n; return this; },
  };
}

const webSafe = (b64) => b64.replace(/\+/g, '-').replace(/\//g, '_');
const fromWebSafe = (s) => s.replace(/-/g, '+').replace(/_/g, '/');

function formatDate(date, _tz, fmt) {
  const p = (n, w = 2) => String(n).padStart(w, '0');
  return fmt
    .replace('yyyy', date.getUTCFullYear())
    .replace('MM', p(date.getUTCMonth() + 1))
    .replace('dd', p(date.getUTCDate()))
    .replace('HH', p(date.getUTCHours()))
    .replace('mm', p(date.getUTCMinutes()))
    .replace('ss', p(date.getUTCSeconds()));
}

// ---- Test sign-in tokens -------------------------------------------------------------------

/** Makes a fake Google ID token that the fake tokeninfo endpoint accepts. */
export function testIdToken(claims) {
  return 'test.' + Buffer.from(JSON.stringify(claims)).toString('base64url');
}

// ---- Environment ---------------------------------------------------------------------------

export function createEnv({ clientId = 'test-client.apps.googleusercontent.com', admins = 'admin@example.com', props = {}, ss } = {}) {
  const env = {
    ss: ss || new FakeSpreadsheet(),
    drive: new FakeDrive(),
    props: new Map(Object.entries({ GOOGLE_CLIENT_ID: clientId, ADMIN_EMAILS: admins, ...props }).filter(([, v]) => v != null)),
    lock: { held: false },
    fetches: [],
    logs: [],
    clientId,
  };
  const code = fs.readFileSync(CODE_PATH, 'utf8');

  const services = () => ({
    SpreadsheetApp: {
      getActiveSpreadsheet: () => env.ss,
      openById: () => env.ss,
      flush: () => {},
    },
    DriveApp: {
      createFolder: (name) => env.drive.createFolder(name),
      getFolderById: (id) => env.drive.getFolderById(id),
      getFileById: (id) => env.drive.getFileById(id),
    },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (k) => (env.props.has(k) ? env.props.get(k) : null),
        setProperty(k, v) { env.props.set(k, String(v)); return this; },
        deleteProperty(k) { env.props.delete(k); return this; },
      }),
    },
    LockService: {
      getScriptLock: () => ({
        tryLock: () => {
          if (env.lock.held) throw new Error('Lock acquired twice in one execution');
          env.lock.held = true;
          return true;
        },
        releaseLock: () => { env.lock.held = false; },
      }),
    },
    Utilities: {
      Charset: { UTF_8: 'UTF-8', US_ASCII: 'US-ASCII' },
      getUuid: () => crypto.randomUUID(),
      computeHmacSha256Signature: (value, key) => toSigned(crypto.createHmac('sha256', key).update(value).digest()),
      base64Encode: (data) => toBuffer(data).toString('base64'),
      base64Decode: (s) => toSigned(Buffer.from(s, 'base64')),
      base64EncodeWebSafe: (data) => webSafe(toBuffer(data).toString('base64')),
      base64DecodeWebSafe: (s) => toSigned(Buffer.from(fromWebSafe(s), 'base64')),
      newBlob: makeBlob,
      formatDate,
    },
    UrlFetchApp: {
      fetch: (url) => {
        env.fetches.push(url);
        const u = new URL(url);
        const token = u.searchParams.get('id_token') || '';
        if (u.origin + u.pathname !== 'https://oauth2.googleapis.com/tokeninfo' || !token.startsWith('test.')) {
          return { getResponseCode: () => 400, getContentText: () => '{"error":"invalid_token"}' };
        }
        const claims = {
          aud: env.clientId,
          iss: 'https://accounts.google.com',
          email_verified: 'true',
          exp: String(Math.floor(Date.now() / 1000) + 3600),
          ...JSON.parse(Buffer.from(token.slice(5), 'base64url').toString('utf8')),
        };
        return { getResponseCode: () => 200, getContentText: () => JSON.stringify(claims) };
      },
    },
    ContentService: {
      MimeType: { JSON: 'application/json' },
      createTextOutput: (text) => ({ setMimeType() { return this; }, getContent: () => text }),
    },
    console: {
      log: (...a) => env.logs.push(['log', ...a]),
      warn: (...a) => env.logs.push(['warn', ...a]),
      error: (...a) => env.logs.push(['error', ...a]),
    },
  });

  /** Runs one "execution": a fresh copy of Code.gs, like Apps Script does per request. */
  env.execute = (fnName, ...args) => {
    const ctx = vm.createContext(services());
    vm.runInContext(code, ctx, { filename: 'Code.gs' });
    try {
      return ctx[fnName](...args);
    } finally {
      if (env.lock.held) throw new Error(`${fnName} left the script lock held`);
    }
  };

  /** Sends one request body to doPost and returns the parsed JSON response. */
  env.post = (body) => JSON.parse(env.execute('doPost', { postData: { contents: JSON.stringify(body) } }).getContent());

  /** Signs in through the fake Google token and returns the session token (throws on failure). */
  env.login = (email, extra = {}) => {
    const res = env.post({ action: 'login', idToken: testIdToken({ email, name: extra.name ?? email.split('@')[0], given_name: extra.given_name ?? '', ...extra }) });
    if (!res.ok) throw Object.assign(new Error(res.message), { code: res.error });
    return res.data.session;
  };

  return env;
}
