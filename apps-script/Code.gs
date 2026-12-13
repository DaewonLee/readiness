/**
 * Readiness app: server code.
 *
 * This file lives in the Google Sheet (Extensions > Apps Script) and runs as the admin who
 * deploys it. It is the only thing that reads or writes the sheet and the photo folder: app
 * users sign in with Google and never get direct access to either. Setup steps: README.md.
 */

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

/**
 * Tabs the app shows, in this order, and how each looks in the app's compact list.
 * Column names are matched ignoring upper/lower case and surrounding spaces.
 * Tabs not listed here are never sent to the app.
 *   label:    columns that name a row, joined with a space (e.g. "S4", "Diatome hi 15159")
 *   badge:    column shown on the right of each list row
 *   subtitle: columns shown on the second line of each list row
 */
const TABS = {
  samples: { label: ['Sample ID'], badge: 'Current location', subtitle: ['preparer', 'start', 'resin', 'geometry'] },
  series: { label: ['Series ID'], badge: 'sample ID', subtitle: ['start', 'knife ID', 'substrate', 'thickness', '# of sections'] },
  knives: { label: ['Maker', 'SN'], badge: 'Location', subtitle: ['Width', 'Ultra / Histo', 'Usage', 'cutting quality'] },
};

const ID_HEADER = 'app_id';           // hidden column the app adds to each tab above
const PHOTOS_TAB = 'photos';
const CHANGELOG_TAB = 'changelog';
const ACCESS_TAB = 'access';          // optional; see README.md
const PHOTO_HEADERS = ['photo_id', 'tab', 'item_id', 'item', 'caption', 'link', 'uploaded_by', 'uploaded_at', 'file_id', 'thumb_file_id'];
const CHANGELOG_HEADERS = ['when', 'who', 'action', 'tab', 'item_id', 'item', 'column', 'old_value', 'new_value'];
const PHOTO_FOLDER_NAME = 'Readiness app photos';
const SESSION_DAYS = 30;
const MAX_PHOTO_BYTES = 8 * 1024 * 1024;
const MAX_THUMB_BYTES = 400 * 1024;
const MAX_THUMBS_PER_REQUEST = 12;
const MAX_FULL_PHOTOS_PER_REQUEST = 2;
const MAX_CELL_CHARS = 5000;

// ---------------------------------------------------------------------------
// Entry points
// ---------------------------------------------------------------------------

function doGet() {
  return json_({ ok: true, data: { service: 'readiness-app' } });
}

function doPost(e) {
  let req;
  try {
    req = JSON.parse((e && e.postData && e.postData.contents) || '');
  } catch (err) {
    return json_({ ok: false, error: 'bad_request', message: 'The request was not valid JSON.' });
  }
  try {
    return json_({ ok: true, data: route_(req || {}) });
  } catch (err) {
    if (err instanceof AppError) return json_({ ok: false, error: err.code, message: err.message });
    console.error(err && err.stack ? err.stack : err);
    return json_({ ok: false, error: 'server_error', message: 'Something went wrong on the server: ' + (err && err.message ? err.message : err) });
  }
}

function route_(req) {
  if (req.action === 'login') return login_(req.idToken);
  const user = authenticate_(req.session);
  switch (req.action) {
    case 'me': return profile_(user);
    case 'getTab': return getTab_(user, req.tab);
    case 'addRow': return addRow_(user, req.tab, req.values, req.names);
    case 'updateRow': return updateRow_(user, req.tab, req.id, req.changes);
    case 'getPhotos': return getPhotos_(user, req.photoIds, req.size);
    case 'uploadPhoto': return uploadPhoto_(user, req.tab, req.itemId, req.image, req.thumb, req.caption);
    default: throw new AppError('bad_request', 'Unknown action: ' + req.action);
  }
}

/**
 * Run once from the Apps Script editor (choose "setup" next to Debug, then click Run) after
 * setting the script properties. Google asks you to authorize the script; then this adds the
 * hidden app_id column to each app tab, the photos and changelog tabs, and the photo folder.
 */
function setup() {
  const cfg = config_();
  if (!cfg.clientId) throw new Error('Set the GOOGLE_CLIENT_ID script property first (Project Settings > Script properties).');
  if (!cfg.admins.length) throw new Error('Set the ADMIN_EMAILS script property first (Project Settings > Script properties).');
  Object.keys(TABS).forEach(function (tab) { loadTab_(tab); });
  withLock_(function () {
    sheetWithHeaders_(PHOTOS_TAB, PHOTO_HEADERS);
    sheetWithHeaders_(CHANGELOG_TAB, CHANGELOG_HEADERS);
  });
  sessionSecret_();
  const folders = photoFolders_();
  console.log('Setup finished. Photos will be saved in: ' + folders.folder.getUrl());
}

// ---------------------------------------------------------------------------
// Sign-in and access
// ---------------------------------------------------------------------------

class AppError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

let CONFIG_ = null;
function config_() {
  if (!CONFIG_) {
    const props = PropertiesService.getScriptProperties();
    CONFIG_ = {
      clientId: String(props.getProperty('GOOGLE_CLIENT_ID') || '').trim(),
      admins: String(props.getProperty('ADMIN_EMAILS') || '').split(',')
        .map(function (s) { return s.trim().toLowerCase(); })
        .filter(Boolean),
      spreadsheetId: String(props.getProperty('SPREADSHEET_ID') || '').trim(),
    };
  }
  return CONFIG_;
}

/** Exchanges a Google ID token (from "Sign in with Google") for an app session. */
function login_(idToken) {
  const cfg = config_();
  if (!cfg.clientId) throw new AppError('not_configured', 'The server is not set up yet: GOOGLE_CLIENT_ID is missing.');
  if (typeof idToken !== 'string' || !idToken) throw new AppError('bad_request', 'Missing Google sign-in token.');
  const res = UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(idToken), { muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) throw new AppError('auth_failed', 'Google sign-in could not be verified. Please try again.');
  const info = JSON.parse(res.getContentText());
  const issuerOk = info.iss === 'accounts.google.com' || info.iss === 'https://accounts.google.com';
  const fresh = Number(info.exp) * 1000 > Date.now();
  if (info.aud !== cfg.clientId || !issuerOk || String(info.email_verified) !== 'true' || !fresh) {
    throw new AppError('auth_failed', 'Google sign-in could not be verified. Please try again.');
  }
  const email = String(info.email || '').toLowerCase();
  const access = accessFor_(email);
  if (!access) throw new AppError('no_access', email + ' does not have access to this app yet. Ask the admin to add you.');
  const user = { email: email, name: String(info.name || ''), givenName: String(info.given_name || ''), access: access };
  return { session: makeSession_(user), user: profile_(user) };
}

/** Checks the session on every request; access is re-read each time, so removal is immediate. */
function authenticate_(token) {
  const data = readSession_(token);
  const access = accessFor_(data.e);
  if (!access) throw new AppError('no_access', 'You no longer have access to this app. Ask the admin if this is a mistake.');
  return { email: data.e, name: data.n || '', givenName: data.g || '', access: access };
}

function makeSession_(user) {
  const payload = Utilities.base64EncodeWebSafe(JSON.stringify({
    e: user.email, n: user.name, g: user.givenName, x: Date.now() + SESSION_DAYS * 86400000,
  }), Utilities.Charset.UTF_8);
  return payload + '.' + sign_(payload);
}

function readSession_(token) {
  const parts = typeof token === 'string' ? token.split('.') : [];
  if (parts.length !== 2 || !parts[0] || sign_(parts[0]) !== parts[1]) {
    throw new AppError('auth_required', 'Please sign in.');
  }
  const data = JSON.parse(Utilities.newBlob(Utilities.base64DecodeWebSafe(parts[0], Utilities.Charset.UTF_8)).getDataAsString('UTF-8'));
  if (!data.e || !(data.x > Date.now())) throw new AppError('auth_required', 'Your sign-in expired. Please sign in again.');
  return data;
}

function sign_(text) {
  return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(text, sessionSecret_()));
}

/** Deleting the SESSION_SECRET script property signs everyone out. */
function sessionSecret_() {
  const props = PropertiesService.getScriptProperties();
  let secret = props.getProperty('SESSION_SECRET');
  if (!secret) {
    withLock_(function () {
      secret = props.getProperty('SESSION_SECRET');
      if (!secret) {
        secret = Utilities.getUuid() + Utilities.getUuid();
        props.setProperty('SESSION_SECRET', secret);
      }
    });
  }
  return secret;
}

/**
 * Returns { isAdmin, tabs: { tabName: 'none' | 'view' | 'edit' } }, or null for no access.
 * Admins (ADMIN_EMAILS script property) can edit every tab. Everyone else needs a row in the
 * optional "access" tab: an "email" column plus one column per app tab holding view or edit.
 */
function accessFor_(email) {
  if (!email) return null;
  const tabs = {};
  if (config_().admins.indexOf(email) >= 0) {
    Object.keys(TABS).forEach(function (t) { tabs[t] = 'edit'; });
    return { isAdmin: true, tabs: tabs };
  }
  const sheet = spreadsheet_().getSheetByName(ACCESS_TAB);
  if (!sheet || sheet.getLastRow() < 2 || sheet.getLastColumn() < 1) return null;
  const values = sheet.getRange(1, 1, sheet.getLastRow(), sheet.getLastColumn()).getDisplayValues();
  const headers = values[0].map(function (h) { return String(h).trim().toLowerCase(); });
  const emailCol = headers.indexOf('email');
  if (emailCol < 0) return null;
  const row = values.slice(1).find(function (r) { return String(r[emailCol]).trim().toLowerCase() === email; });
  if (!row) return null;
  let any = false;
  Object.keys(TABS).forEach(function (t) {
    const c = headers.indexOf(t.toLowerCase());
    const level = c >= 0 ? String(row[c]).trim().toLowerCase() : '';
    tabs[t] = level === 'edit' || level === 'view' ? level : 'none';
    if (tabs[t] !== 'none') any = true;
  });
  return any ? { isAdmin: false, tabs: tabs } : null;
}

function profile_(user) {
  return {
    email: user.email,
    name: user.name,
    givenName: user.givenName,
    isAdmin: user.access.isAdmin,
    tabs: Object.keys(TABS)
      .filter(function (t) { return user.access.tabs[t] !== 'none'; })
      .map(function (t) { return { name: t, access: user.access.tabs[t] }; }),
  };
}

function requireAccess_(user, tab, level) {
  if (typeof tab !== 'string' || !Object.prototype.hasOwnProperty.call(TABS, tab)) {
    throw new AppError('not_found', 'Unknown tab: ' + tab);
  }
  const have = user.access.tabs[tab] || 'none';
  const ok = level === 'view' ? have === 'view' || have === 'edit' : have === 'edit';
  if (!ok) throw new AppError('forbidden', 'You do not have ' + level + ' access to ' + tab + '.');
}

// ---------------------------------------------------------------------------
// Rows
// ---------------------------------------------------------------------------

function getTab_(user, tab) {
  requireAccess_(user, tab, 'view');
  const snap = loadTab_(tab);
  const photos = {};
  readPhotos_().forEach(function (p) {
    if (p.tab !== tab) return;
    (photos[p.item_id] = photos[p.item_id] || []).push(publicPhoto_(p));
  });
  return {
    tab: tab,
    access: user.access.tabs[tab],
    settings: tabSettings_(snap),
    columns: snap.columns,
    rows: snap.rows.map(publicRow_),
    photos: photos,
  };
}

/** values: { column number: text }; names: { column number: header the app saw } */
function addRow_(user, tab, values, names) {
  requireAccess_(user, tab, 'edit');
  if (!values || typeof values !== 'object') throw new AppError('bad_request', 'Nothing to save.');
  return withLock_(function () {
    const snap = loadTab_(tab);
    const valid = validColumns_(snap);
    const cells = [];
    for (let c = 1; c <= Math.max(snap.lastCol, snap.idCol); c++) cells.push('');
    const entered = [];
    Object.keys(values).forEach(function (key) {
      const c = Number(key);
      if (!valid[c]) throw new AppError('bad_request', 'Unknown column ' + key + '. Reload and try again.');
      checkColumnName_(snap, c, names && names[key]);
      const text = cleanInput_(values[key]);
      if (text === '') return;
      cells[c - 1] = toCell_(text);
      entered.push(c);
    });
    if (!entered.length) throw new AppError('bad_request', 'Fill in at least one field.');
    const id = newId_('r', takenIds_(snap));
    cells[snap.idCol - 1] = id;
    snap.sheet.appendRow(cells);

    const fresh = snapshot_(snap.sheet, tab);
    const row = fresh.rows.find(function (r) { return r.id === id; });
    if (!row) throw new AppError('server_error', 'The row was added but could not be read back. Reload to check.');
    const item = itemLabel_(fresh, row);
    log_(user, entered.map(function (c) {
      return ['add row', tab, id, item, columnName_(fresh, c), '', row.v[c] || ''];
    }));
    return publicRow_(row);
  });
}

/** changes: [{ c: column number, name: its header as the app saw it, from: value the user saw, to: new value }] */
function updateRow_(user, tab, id, changes) {
  requireAccess_(user, tab, 'edit');
  if (!Array.isArray(changes) || !changes.length) throw new AppError('bad_request', 'Nothing to save.');
  return withLock_(function () {
    const snap = loadTab_(tab);
    const row = snap.rows.find(function (r) { return r.id === id; });
    if (!row) throw new AppError('not_found', 'This row is no longer in the sheet. Reload to see the latest data.');
    const valid = validColumns_(snap);
    const conflicts = [];
    const edits = changes.map(function (ch) {
      const c = Number(ch && ch.c);
      if (!valid[c]) throw new AppError('bad_request', 'Unknown column ' + (ch && ch.c) + '. Reload and try again.');
      checkColumnName_(snap, c, ch.name);
      if (row.f && row.f.indexOf(c) >= 0) {
        throw new AppError('formula_cell', '"' + columnName_(snap, c) + '" is calculated by a formula, so it can only be changed in the sheet.');
      }
      const current = row.v[c] || '';
      if (String(ch.from == null ? '' : ch.from) !== current) conflicts.push(c);
      return { c: c, from: current, to: cleanInput_(ch.to) };
    });
    if (conflicts.length) {
      const names = conflicts.map(function (c) { return '"' + columnName_(snap, c) + '"'; }).join(', ');
      throw new AppError('conflict', 'Someone else changed ' + names + ' since you opened this row.');
    }
    edits.forEach(function (e) {
      if (e.to !== e.from) snap.sheet.getRange(row.r, e.c).setValue(toCell_(e.to));
    });

    const fresh = snapshot_(snap.sheet, tab);
    const updated = fresh.rows.find(function (r) { return r.id === id; });
    if (!updated) throw new AppError('server_error', 'The row was saved but could not be read back. Reload to check.');
    const item = itemLabel_(fresh, updated);
    log_(user, edits
      .filter(function (e) { return (updated.v[e.c] || '') !== e.from; })
      .map(function (e) { return ['edit', tab, id, item, columnName_(fresh, e.c), e.from, updated.v[e.c] || '']; }));
    return publicRow_(updated);
  });
}

/** Reads a tab, adding the hidden app_id column and filling in missing row ids if needed. */
function loadTab_(tab) {
  const sheet = spreadsheet_().getSheetByName(tab);
  if (!sheet) throw new AppError('not_found', 'The "' + tab + '" tab is missing from the spreadsheet.');
  let snap = snapshot_(sheet, tab);
  if (snap.lastRow < 1) throw new AppError('not_found', 'The "' + tab + '" tab has no header row.');
  if (!snap.idCol || snap.missing.length) {
    withLock_(function () {
      snap = snapshot_(sheet, tab);
      if (!snap.idCol) {
        addIdColumn_(sheet, snap.lastCol + 1);
        snap = snapshot_(sheet, tab);
      }
      if (snap.missing.length) {
        fillIds_(sheet, snap);
        snap = snapshot_(sheet, tab);
      }
    });
  }
  return snap;
}

/**
 * Reads the whole tab once. Rows with nothing in them (other than an app_id) are skipped.
 * Each row: { r: sheet row number, id, v: { column number: displayed text }, f: [formula columns] }.
 */
function snapshot_(sheet, tab) {
  const lastRow = sheet.getLastRow();
  const lastCol = sheet.getLastColumn();
  const snap = { sheet: sheet, tab: tab, lastRow: lastRow, lastCol: lastCol, idCol: 0, headers: [], columns: [], rows: [], missing: [] };
  if (lastRow < 1 || lastCol < 1) return snap;
  const range = sheet.getRange(1, 1, lastRow, lastCol);
  const display = range.getDisplayValues();
  const formulas = range.getFormulas();
  snap.headers = display[0].map(function (h) { return String(h).trim(); });
  snap.idCol = snap.headers.map(function (h) { return h.toLowerCase(); }).indexOf(ID_HEADER) + 1;
  const used = {};
  const seen = {};
  for (let r = 2; r <= lastRow; r++) {
    const vals = display[r - 1];
    const v = {};
    const f = [];
    let any = false;
    for (let c = 1; c <= lastCol; c++) {
      if (c === snap.idCol) continue;
      if (vals[c - 1] !== '') { v[c] = vals[c - 1]; any = true; used[c] = true; }
      if (formulas[r - 1][c - 1]) f.push(c);
    }
    if (!any) continue;
    let id = snap.idCol ? String(vals[snap.idCol - 1]).trim() : '';
    if (id && seen[id]) id = '';  // a copied row brought its id along; give it a new one
    if (id) seen[id] = true;
    const row = { r: r, id: id, v: v };
    if (f.length) row.f = f;
    snap.rows.push(row);
    if (!id) snap.missing.push(row);
  }
  for (let c = 1; c <= lastCol; c++) {
    if (c === snap.idCol) continue;
    if (snap.headers[c - 1] || used[c]) snap.columns.push({ c: c, name: snap.headers[c - 1], letter: columnLetter_(c) });
  }
  return snap;
}

function addIdColumn_(sheet, col) {
  const max = sheet.getMaxColumns();
  if (max < col) sheet.insertColumnsAfter(max, col - max);
  sheet.getRange(1, col).setValue(ID_HEADER);
  sheet.hideColumns(col);
}

function fillIds_(sheet, snap) {
  const range = sheet.getRange(2, snap.idCol, snap.lastRow - 1, 1);
  const ids = range.getValues();
  const taken = takenIds_(snap);
  snap.missing.forEach(function (row) {
    const id = newId_('r', taken);
    taken[id] = true;
    ids[row.r - 2][0] = id;
  });
  range.setValues(ids);
}

function takenIds_(snap) {
  const taken = {};
  snap.rows.forEach(function (r) { if (r.id) taken[r.id] = true; });
  return taken;
}

/**
 * The app sends each column's header along with its number. If they no longer match, columns
 * were inserted, deleted or moved in the sheet after the app loaded the tab, and the number
 * would point at the wrong column, so nothing is written.
 */
function checkColumnName_(snap, c, name) {
  if (name === undefined || name === null) return;
  if (String(name).trim() !== (snap.headers[c - 1] || '')) {
    throw new AppError('columns_changed', "The sheet's columns were changed since you opened this.");
  }
}

function validColumns_(snap) {
  const valid = {};
  snap.columns.forEach(function (col) { valid[col.c] = true; });
  return valid;
}

function tabSettings_(snap) {
  const s = TABS[snap.tab];
  const find = function (name) {
    const col = findColumn_(snap, name);
    return col ? col.c : 0;
  };
  let label = (s.label || []).map(find).filter(Boolean);
  if (!label.length && snap.columns.length) label = [snap.columns[0].c];
  return { label: label, badge: s.badge ? find(s.badge) : 0, subtitle: (s.subtitle || []).map(find).filter(Boolean) };
}

function findColumn_(snap, name) {
  const want = String(name).trim().toLowerCase();
  return snap.columns.find(function (col) { return col.name.toLowerCase() === want; }) || null;
}

function columnName_(snap, c) {
  return snap.headers[c - 1] || 'Column ' + columnLetter_(c);
}

function itemLabel_(snap, row) {
  const text = tabSettings_(snap).label.map(function (c) { return row.v[c] || ''; }).filter(Boolean).join(' ');
  return text || 'row ' + row.r;
}

function publicRow_(row) {
  const out = { id: row.id, r: row.r, v: row.v };
  if (row.f) out.f = row.f;
  return out;
}

// ---------------------------------------------------------------------------
// Photos
// ---------------------------------------------------------------------------

function uploadPhoto_(user, tab, itemId, image, thumb, caption) {
  requireAccess_(user, tab, 'edit');
  const imageBytes = jpegBytes_(image, MAX_PHOTO_BYTES, 'photo');
  const thumbBytes = jpegBytes_(thumb, MAX_THUMB_BYTES, 'thumbnail');
  const snap = loadTab_(tab);
  const row = snap.rows.find(function (r) { return r.id === itemId; });
  if (!row) throw new AppError('not_found', 'This row is no longer in the sheet. Reload to see the latest data.');
  const item = itemLabel_(snap, row);
  const text = cleanInput_(caption).slice(0, 500);
  const tz = spreadsheet_().getSpreadsheetTimeZone();
  const photoId = newId_('p', {});
  const base = safeFileName_(tab + ' ' + item + ' ' + Utilities.formatDate(new Date(), tz, 'yyyyMMdd-HHmmss') + ' ' + photoId);
  const folders = photoFolders_();
  const file = folders.folder.createFile(Utilities.newBlob(imageBytes, 'image/jpeg', base + '.jpg'));
  const thumbFile = folders.thumbs.createFile(Utilities.newBlob(thumbBytes, 'image/jpeg', base + ' thumb.jpg'));
  const photo = {
    photo_id: photoId, tab: tab, item_id: itemId, item: item, caption: text, link: file.getUrl(),
    uploaded_by: user.email, uploaded_at: now_(), file_id: file.getId(), thumb_file_id: thumbFile.getId(),
  };
  withLock_(function () {
    const sheet = sheetWithHeaders_(PHOTOS_TAB, PHOTO_HEADERS);
    appendByHeader_(sheet, photo);
    log_(user, [['add photo', tab, itemId, item, 'photo', '', text ? file.getUrl() + ' (' + text + ')' : file.getUrl()]]);
  });
  return publicPhoto_(photo);
}

/** Returns { photoId: "data:image/jpeg;base64,..." or null }. size: "thumb" (default) or "full". */
function getPhotos_(user, photoIds, size) {
  const full = size === 'full';
  if (!Array.isArray(photoIds) || !photoIds.length) return {};
  if (photoIds.length > (full ? MAX_FULL_PHOTOS_PER_REQUEST : MAX_THUMBS_PER_REQUEST)) {
    throw new AppError('bad_request', 'Too many photos in one request.');
  }
  const byId = {};
  readPhotos_().forEach(function (p) { byId[p.photo_id] = p; });
  const out = {};
  photoIds.forEach(function (id) {
    const p = byId[id];
    out[id] = null;
    if (!p || !Object.prototype.hasOwnProperty.call(TABS, p.tab)) return;
    requireAccess_(user, p.tab, 'view');
    try {
      const file = DriveApp.getFileById(full ? p.file_id : p.thumb_file_id || p.file_id);
      out[id] = 'data:image/jpeg;base64,' + Utilities.base64Encode(file.getBlob().getBytes());
    } catch (err) {
      console.warn('Photo ' + id + ' could not be read: ' + err);
    }
  });
  return out;
}

function readPhotos_() {
  const sheet = spreadsheet_().getSheetByName(PHOTOS_TAB);
  if (!sheet || sheet.getLastRow() < 2) return [];
  const values = sheet.getRange(1, 1, sheet.getLastRow(), sheet.getLastColumn()).getDisplayValues();
  const headers = values[0].map(function (h) { return String(h).trim().toLowerCase(); });
  return values.slice(1).map(function (row) {
    const p = {};
    headers.forEach(function (h, i) { if (h) p[h] = row[i]; });
    return p;
  }).filter(function (p) { return p.photo_id; });
}

function publicPhoto_(p) {
  return { id: p.photo_id, caption: p.caption || '', uploadedBy: p.uploaded_by || '', uploadedAt: p.uploaded_at || '' };
}

function photoFolders_() {
  const props = PropertiesService.getScriptProperties();
  let folder = folderById_(props.getProperty('PHOTO_FOLDER_ID'));
  if (!folder) {
    folder = DriveApp.createFolder(PHOTO_FOLDER_NAME);
    props.setProperty('PHOTO_FOLDER_ID', folder.getId());
    props.deleteProperty('THUMB_FOLDER_ID');
  }
  let thumbs = folderById_(props.getProperty('THUMB_FOLDER_ID'));
  if (!thumbs) {
    thumbs = folder.createFolder('thumbnails');
    props.setProperty('THUMB_FOLDER_ID', thumbs.getId());
  }
  return { folder: folder, thumbs: thumbs };
}

function folderById_(id) {
  if (!id) return null;
  try {
    const folder = DriveApp.getFolderById(id);
    return folder.isTrashed() ? null : folder;
  } catch (err) {
    return null;
  }
}

function jpegBytes_(dataUrl, maxBytes, what) {
  const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/]+=*)$/.exec(String(dataUrl || ''));
  if (!m) throw new AppError('bad_request', 'The ' + what + ' must be a JPEG image.');
  const bytes = Utilities.base64Decode(m[1]);
  if (bytes.length > maxBytes) throw new AppError('too_large', 'The ' + what + ' is too large.');
  if (bytes.length < 3 || (bytes[0] & 255) !== 0xff || (bytes[1] & 255) !== 0xd8) {
    throw new AppError('bad_request', 'The ' + what + ' must be a JPEG image.');
  }
  return bytes;
}

// ---------------------------------------------------------------------------
// Change log
// ---------------------------------------------------------------------------

/** entries: [[action, tab, item_id, item, column, old_value, new_value]] */
function log_(user, entries) {
  if (!entries.length) return;
  withLock_(function () {
    const sheet = sheetWithHeaders_(CHANGELOG_TAB, CHANGELOG_HEADERS);
    const when = now_();
    entries.forEach(function (e) {
      appendByHeader_(sheet, {
        when: when, who: user.email, action: e[0], tab: e[1], item_id: e[2], item: e[3],
        column: e[4], old_value: e[5], new_value: e[6],
      });
    });
  });
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

let SPREADSHEET_ = null;
function spreadsheet_() {
  if (!SPREADSHEET_) {
    const id = config_().spreadsheetId;
    SPREADSHEET_ = id ? SpreadsheetApp.openById(id) : SpreadsheetApp.getActiveSpreadsheet();
  }
  return SPREADSHEET_;
}

let LOCK_HELD_ = false;
function withLock_(fn) {
  if (LOCK_HELD_) return fn();
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) throw new AppError('busy', 'The sheet is busy. Please try again in a moment.');
  LOCK_HELD_ = true;
  try {
    return fn();
  } finally {
    SpreadsheetApp.flush();
    LOCK_HELD_ = false;
    lock.releaseLock();
  }
}

/** Returns the tab, creating it with a bold, frozen header row if it doesn't exist. */
function sheetWithHeaders_(name, headers) {
  const ss = spreadsheet_();
  let sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name, ss.getSheets().length);
  }
  if (sheet.getLastRow() < 1) {
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold');
    sheet.setFrozenRows(1);
  }
  return sheet;
}

/**
 * Appends a row, putting each value under the header with the same name, so it keeps working
 * if the admin reorders those columns. Missing headers are added at the end. Values are stored
 * as plain text, except "uploaded_at" and "when", which stay real date-times for sorting.
 */
function appendByHeader_(sheet, obj) {
  const lastCol = Math.max(sheet.getLastColumn(), 1);
  const headers = sheet.getRange(1, 1, 1, lastCol).getDisplayValues()[0].map(function (h) { return String(h).trim().toLowerCase(); });
  Object.keys(obj).forEach(function (key) {
    if (headers.indexOf(key) < 0) {
      headers.push(key);
      sheet.getRange(1, headers.length).setValue(key).setFontWeight('bold');
    }
  });
  const row = headers.map(function (h) {
    if (!Object.prototype.hasOwnProperty.call(obj, h)) return '';
    const value = String(obj[h] == null ? '' : obj[h]);
    return h === 'uploaded_at' || h === 'when' ? value : asText_(value);
  });
  sheet.appendRow(row);
}

/** Normalizes what a user typed: string, no surrounding spaces, Unix newlines, capped length. */
function cleanInput_(value) {
  if (value == null) return '';
  return String(value).replace(/\r\n?/g, '\n').trim().slice(0, MAX_CELL_CHARS);
}

/**
 * Prepares user text for a cell. Numbers and dates are still recognized the way they are when
 * typing into the sheet, but text that would start a formula is stored as plain text, so app
 * users can never run formulas (which could read tabs they are not allowed to see).
 */
function toCell_(text) {
  if (text === '') return '';
  if (/^[=+@']/.test(text) || (/^-/.test(text) && isNaN(Number(text)))) return "'" + text;
  return text;
}

function asText_(text) {
  return text === '' ? '' : "'" + text;
}

function now_() {
  return Utilities.formatDate(new Date(), spreadsheet_().getSpreadsheetTimeZone(), 'yyyy-MM-dd HH:mm:ss');
}

function newId_(prefix, taken) {
  for (;;) {
    // A letter prefix plus hex digits never reads as a number or date in the sheet.
    const id = prefix + Utilities.getUuid().replace(/-/g, '').slice(0, 9);
    if (!taken[id]) return id;
  }
}

function columnLetter_(c) {
  let s = '';
  for (let n = c; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

function safeFileName_(text) {
  return String(text).replace(/[^\w.\- ]+/g, '_').replace(/\s+/g, ' ').trim().slice(0, 150);
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
