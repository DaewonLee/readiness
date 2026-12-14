import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { test } from 'node:test';
import { createEnv, testIdToken, parseInput } from './fake-gas.mjs';
import { seedSpreadsheet } from './seed.mjs';

const ADMIN = 'admin@example.com';

function setup(opts = {}) {
  return createEnv({ ss: seedSpreadsheet(), ...opts });
}

function call(env, session, action, body = {}) {
  return env.post({ action, session, ...body });
}

function ok(res) {
  assert.equal(res.ok, true, `expected ok, got ${res.error}: ${res.message}`);
  return res.data;
}

function fails(res, code) {
  assert.equal(res.ok, false, `expected ${code}, but the request succeeded`);
  assert.equal(res.error, code, res.message);
  return res;
}

function jpeg(size = 64) {
  const body = crypto.randomBytes(size);
  return 'data:image/jpeg;base64,' + Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), body, Buffer.from([0xff, 0xd9])]).toString('base64');
}

function addAccessTab(env, rows) {
  env.ss.addSheet('access', [['email', 'name', 'samples', 'series', 'knives'], ...rows]);
}

const colOf = (tab, name) => tab.columns.find((c) => c.name === name).c;

// ---- Sign-in -------------------------------------------------------------------------------

test('sign-in is refused until GOOGLE_CLIENT_ID is set', () => {
  const env = setup({ clientId: null });
  fails(env.post({ action: 'login', idToken: testIdToken({ email: ADMIN }) }), 'not_configured');
});

test('sign-in rejects bad Google tokens', () => {
  const env = setup();
  fails(env.post({ action: 'login', idToken: 'not-a-real-token' }), 'auth_failed');
  fails(env.post({ action: 'login', idToken: testIdToken({ email: ADMIN, aud: 'someone-elses-app' }) }), 'auth_failed');
  fails(env.post({ action: 'login', idToken: testIdToken({ email: ADMIN, email_verified: 'false' }) }), 'auth_failed');
  fails(env.post({ action: 'login', idToken: testIdToken({ email: ADMIN, exp: String(Math.floor(Date.now() / 1000) - 10) }) }), 'auth_failed');
  fails(env.post({ action: 'login', idToken: testIdToken({ email: ADMIN, iss: 'https://evil.example.com' }) }), 'auth_failed');
  fails(env.post({ action: 'login' }), 'bad_request');
});

test('only admins can sign in while there is no access tab', () => {
  const env = setup();
  fails(env.post({ action: 'login', idToken: testIdToken({ email: 'someone@example.com' }) }), 'no_access');
  const res = ok(env.post({ action: 'login', idToken: testIdToken({ email: 'Admin@Example.com', name: 'Ada Admin', given_name: 'Ada' }) }));
  assert.equal(res.user.email, ADMIN);
  assert.equal(res.user.givenName, 'Ada');
  assert.equal(res.user.isAdmin, true);
  assert.deepEqual(res.user.tabs, [
    { name: 'samples', access: 'edit' },
    { name: 'series', access: 'edit' },
    { name: 'knives', access: 'edit' },
  ]);
  const me = ok(call(env, res.session, 'me'));
  assert.equal(me.email, ADMIN);
  assert.equal(me.name, 'Ada Admin');
});

test('requests without a valid session are refused', () => {
  const env = setup();
  const session = env.login(ADMIN);
  fails(call(env, undefined, 'me'), 'auth_required');
  fails(call(env, 'garbage', 'me'), 'auth_required');
  const [payload, sig] = session.split('.');
  const forged = Buffer.from(JSON.stringify({ e: 'admin@example.com', x: Date.now() + 1e9, n: 'x' })).toString('base64url');
  fails(call(env, `${forged}.${sig}`, 'me'), 'auth_required');
  fails(call(env, `${payload}.${sig.slice(0, -2)}AA`, 'me'), 'auth_required');
  ok(call(env, session, 'me'));
});

test('expired sessions are refused, and changing SESSION_SECRET signs everyone out', () => {
  const env = setup();
  const session = env.login(ADMIN);
  const secret = env.props.get('SESSION_SECRET');
  const payload = Buffer.from(JSON.stringify({ e: ADMIN, n: '', g: '', x: Date.now() - 1000 })).toString('base64');
  const webSafe = payload.replace(/\+/g, '-').replace(/\//g, '_');
  const sig = crypto.createHmac('sha256', secret).update(webSafe).digest('base64').replace(/\+/g, '-').replace(/\//g, '_');
  fails(call(env, `${webSafe}.${sig}`, 'me'), 'auth_required');

  env.props.set('SESSION_SECRET', 'rotated');
  fails(call(env, session, 'me'), 'auth_required');
});

// ---- Access tab ----------------------------------------------------------------------------

test('the access tab gives per-tab view or edit access', () => {
  const env = setup();
  addAccessTab(env, [
    ['viewer@example.com', 'Vi', 'view', 'none', ''],
    ['editor@example.com', 'Ed', 'edit', 'View', 'edit'],
    ['nobody@example.com', 'No', 'none', '', 'nonsense'],
  ]);
  fails(env.post({ action: 'login', idToken: testIdToken({ email: 'nobody@example.com' }) }), 'no_access');
  fails(env.post({ action: 'login', idToken: testIdToken({ email: 'stranger@example.com' }) }), 'no_access');

  const viewerLogin = ok(env.post({ action: 'login', idToken: testIdToken({ email: 'VIEWER@example.com' }) }));
  assert.deepEqual(viewerLogin.user.tabs, [{ name: 'samples', access: 'view' }]);
  const viewer = viewerLogin.session;
  const samples = ok(call(env, viewer, 'getTab', { tab: 'samples' }));
  assert.equal(samples.access, 'view');
  fails(call(env, viewer, 'getTab', { tab: 'series' }), 'forbidden');
  fails(call(env, viewer, 'getTab', { tab: 'knives' }), 'forbidden');
  fails(call(env, viewer, 'addRow', { tab: 'samples', values: { 1: 'X1' } }), 'forbidden');
  fails(call(env, viewer, 'updateRow', { tab: 'samples', id: samples.rows[0].id, changes: [{ c: 1, from: 'T1', to: 'X' }] }), 'forbidden');
  fails(call(env, viewer, 'uploadPhoto', { tab: 'samples', itemId: samples.rows[0].id, image: jpeg(), thumb: jpeg() }), 'forbidden');

  const editor = env.login('editor@example.com');
  ok(call(env, editor, 'addRow', { tab: 'knives', values: { 1: 'Diatome' } }));
  fails(call(env, editor, 'addRow', { tab: 'series', values: { 1: '9' } }), 'forbidden');
  ok(call(env, editor, 'getTab', { tab: 'series' }));
});

test('tabs outside the app are never served', () => {
  const env = setup();
  const s = env.login(ADMIN);
  for (const tab of ['Syntek/Diatome', 'access', 'photos', 'changelog', 'collections', '__proto__', 'constructor', undefined]) {
    fails(call(env, s, 'getTab', { tab }), 'not_found');
  }
});

test('removing someone from the access tab cuts off their existing session', () => {
  const env = setup();
  addAccessTab(env, [['viewer@example.com', 'Vi', 'view', 'view', 'view']]);
  const s = env.login('viewer@example.com');
  ok(call(env, s, 'getTab', { tab: 'samples' }));
  env.ss.getSheetByName('access').put(2, 1, 'someone-else@example.com');
  fails(call(env, s, 'getTab', { tab: 'samples' }), 'no_access');
});

// ---- Reading tabs --------------------------------------------------------------------------

test('first read adds a hidden app_id column after the last used column and ids every non-empty row', () => {
  const env = setup();
  const s = env.login(ADMIN);

  const samples = ok(call(env, s, 'getTab', { tab: 'samples' }));
  const sheet = env.ss.getSheetByName('samples');
  assert.equal(sheet.header()[17], 'app_id'); // column R, right after "Current location"
  assert.ok(sheet.hidden.has(18));
  assert.equal(samples.rows.length, 5, 'the blank spacer row is skipped');
  assert.deepEqual(samples.rows.map((r) => r.r), [2, 3, 4, 6, 7]);
  assert.equal(sheet.cell(5, 18).v, '', 'blank rows get no id');
  for (const row of samples.rows) assert.match(row.id, /^r[0-9a-f]{9}$/);
  assert.equal(new Set(samples.rows.map((r) => r.id)).size, 5);
  assert.equal(samples.columns.length, 17);
  assert.ok(!samples.columns.some((c) => c.name === 'app_id'));
  assert.equal(samples.rows[0].v[colOf(samples, 'notes')], 'Cracked during trimming');
  assert.equal(samples.rows[0].v[colOf(samples, 'dehydration')], undefined, 'empty cells are left out');
  assert.equal(samples.rows[0].v[colOf(samples, 'start')], '9/2/2026');
  assert.deepEqual(samples.settings, { label: [1], badge: 17, subtitle: [4, 2, 8, 5] });

  // Ids stay put on the next read, and the ids in the sheet stay text.
  const again = ok(call(env, s, 'getTab', { tab: 'samples' }));
  assert.deepEqual(again.rows.map((r) => r.id), samples.rows.map((r) => r.id));
  for (const row of samples.rows) assert.equal(typeof sheet.cell(row.r, 18).v, 'string');
});

test('placeholder rows count as rows, and unlabeled data columns are kept', () => {
  const env = setup();
  const s = env.login(ADMIN);
  const series = ok(call(env, s, 'getTab', { tab: 'series' }));
  assert.deepEqual(series.rows.map((r) => r.v[1]), ['1', '1', '2', '3', '4']);
  assert.deepEqual(series.settings.label, [1]);

  const knives = ok(call(env, s, 'getTab', { tab: 'knives' }));
  const sheet = env.ss.getSheetByName('knives');
  assert.equal(sheet.header()[10], 'app_id', 'id column goes after column J, which has data but no header');
  const unlabeled = knives.columns.find((c) => c.c === 10);
  assert.deepEqual(unlabeled, { c: 10, name: '', letter: 'J' });
  assert.equal(knives.rows[3].v[10], 'second-hand');
  assert.deepEqual(knives.settings.label, [1, 2]);
});

test('rows added or pasted in the sheet get ids on the next read, and copied ids are replaced', () => {
  const env = setup();
  const s = env.login(ADMIN);
  const before = ok(call(env, s, 'getTab', { tab: 'series' }));
  const sheet = env.ss.getSheetByName('series');
  // Admin copies a whole row (including its hidden id) to a new row, and types another row.
  const idCol = sheet.header().indexOf('app_id') + 1;
  const copiedId = sheet.cell(4, idCol).v;
  sheet.put(9, 1, '5');
  sheet.put(9, idCol, copiedId);
  sheet.put(10, 1, '6');
  const after = ok(call(env, s, 'getTab', { tab: 'series' }));
  assert.equal(after.rows.length, before.rows.length + 2);
  const ids = after.rows.map((r) => r.id);
  assert.equal(new Set(ids).size, ids.length, 'ids are unique');
  assert.equal(after.rows.find((r) => r.r === 4).id, copiedId, 'the original row keeps its id');
});

test('formula cells are flagged and cannot be edited from the app', () => {
  const env = setup();
  const s = env.login(ADMIN);
  env.ss.getSheetByName('knives').put(3, 6, '=1+1');
  const knives = ok(call(env, s, 'getTab', { tab: 'knives' }));
  const row = knives.rows.find((r) => r.r === 3);
  assert.deepEqual(row.f, [6]);
  fails(call(env, s, 'updateRow', { tab: 'knives', id: row.id, changes: [{ c: 6, from: row.v[6], to: '5' }] }), 'formula_cell');
});

// ---- Writing -------------------------------------------------------------------------------

test('adding a row appends it after the last row and logs it', () => {
  const env = setup();
  const s = env.login(ADMIN);
  const tab = ok(call(env, s, 'getTab', { tab: 'samples' }));
  const row = ok(call(env, s, 'addRow', {
    tab: 'samples',
    values: { 1: 'U3', 2: '12/13/2026', 4: 'Jordan', 16: '  multi\r\nline  ', 17: '' },
  }));
  assert.equal(row.r, 8);
  assert.match(row.id, /^r[0-9a-f]{9}$/);
  assert.deepEqual(row.v, { 1: 'U3', 2: '12/13/2026', 4: 'Jordan', 16: 'multi\nline' });
  const sheet = env.ss.getSheetByName('samples');
  assert.ok(sheet.cell(8, 2).v instanceof Date, 'dates are still recognized as dates');
  assert.equal(sheet.cell(8, 18).v, row.id);

  const after = ok(call(env, s, 'getTab', { tab: 'samples' }));
  assert.equal(after.rows.length, tab.rows.length + 1);

  const log = env.ss.getSheetByName('changelog').displayRows();
  assert.deepEqual(log[0], ['when', 'who', 'action', 'tab', 'item_id', 'item', 'column', 'old_value', 'new_value']);
  assert.equal(log.length, 1 + 4);
  assert.deepEqual(log.slice(1).map((r) => [r[1], r[2], r[3], r[4], r[5], r[6], r[7], r[8]]), [
    [ADMIN, 'add row', 'samples', row.id, 'U3', 'Sample ID', '', 'U3'],
    [ADMIN, 'add row', 'samples', row.id, 'U3', 'start', '', '12/13/2026'],
    [ADMIN, 'add row', 'samples', row.id, 'U3', 'preparer', '', 'Jordan'],
    [ADMIN, 'add row', 'samples', row.id, 'U3', 'notes', '', 'multi\nline'],
  ]);
  assert.match(log[1][0], /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/);
});

test('adding a row validates its input', () => {
  const env = setup();
  const s = env.login(ADMIN);
  ok(call(env, s, 'getTab', { tab: 'samples' }));
  fails(call(env, s, 'addRow', { tab: 'samples', values: {} }), 'bad_request');
  fails(call(env, s, 'addRow', { tab: 'samples', values: { 1: '   ' } }), 'bad_request');
  fails(call(env, s, 'addRow', { tab: 'samples', values: { 18: 'my-own-id' } }), 'bad_request');
  fails(call(env, s, 'addRow', { tab: 'samples', values: { 99: 'x' } }), 'bad_request');
  fails(call(env, s, 'addRow', { tab: 'samples' }), 'bad_request');
});

test('text that looks like a formula is stored exactly as typed, never run', () => {
  const env = setup();
  const s = env.login(ADMIN);
  const inputs = ['=IMPORTRANGE("x","y")', "=samples!A1", '+abc', '@who', '-abc', "'quoted", '-12.5', '1e5x'];
  const values = Object.fromEntries(inputs.map((x, i) => [i + 1, x]));
  const row = ok(call(env, s, 'addRow', { tab: 'series', values }));
  inputs.forEach((x, i) => assert.equal(row.v[i + 1], x, `column ${i + 1}`));
  const sheet = env.ss.getSheetByName('series');
  for (let c = 1; c <= inputs.length; c++) assert.equal(sheet.cell(row.r, c).f, '', `column ${c} has no formula`);
  assert.equal(sheet.cell(row.r, 7).v, -12.5, 'negative numbers stay numbers');
});

test('editing a row writes only what changed and logs old and new values', () => {
  const env = setup();
  const s = env.login(ADMIN);
  const tab = ok(call(env, s, 'getTab', { tab: 'samples' }));
  const t2 = tab.rows.find((r) => r.v[1] === 'T2');
  const loc = colOf(tab, 'Current location');
  const notes = colOf(tab, 'notes');
  const updated = ok(call(env, s, 'updateRow', {
    tab: 'samples',
    id: t2.id,
    changes: [
      { c: loc, from: 'Lab B', to: 'HQ' },
      { c: notes, from: 're-embedded', to: '' },
      { c: 13, from: '', to: '100% EtOH' },
      { c: 4, from: 'Alex', to: 'Alex' },
    ],
  }));
  assert.equal(updated.id, t2.id);
  assert.equal(updated.v[loc], 'HQ');
  assert.equal(updated.v[notes], undefined);
  assert.equal(updated.v[13], '100% EtOH');
  const log = env.ss.getSheetByName('changelog').displayRows().slice(1);
  assert.deepEqual(log.map((r) => [r[2], r[5], r[6], r[7], r[8]]), [
    ['edit', 'T2', 'Current location', 'Lab B', 'HQ'],
    ['edit', 'T2', 'notes', 're-embedded', ''],
    ['edit', 'T2', 'dehydration', '', '100% EtOH'],
  ]);
});

test('an edit based on stale values is refused and nothing is written', () => {
  const env = setup();
  const s = env.login(ADMIN);
  const tab = ok(call(env, s, 'getTab', { tab: 'samples' }));
  const t3 = tab.rows.find((r) => r.v[1] === 'T3');
  const loc = colOf(tab, 'Current location');
  env.ss.getSheetByName('samples').put(t3.r, loc, 'Lab C'); // someone edits the sheet meanwhile
  const res = fails(call(env, s, 'updateRow', {
    tab: 'samples', id: t3.id, changes: [{ c: loc, from: 'HQ', to: 'Lab B' }, { c: 16, from: '', to: 'note' }],
  }), 'conflict');
  assert.match(res.message, /"Current location"/);
  assert.equal(env.ss.getSheetByName('samples').cell(t3.r, loc).v, 'Lab C');
  assert.equal(env.ss.getSheetByName('samples').cell(t3.r, 16).v, '');
});

test('edits follow the row even after rows are inserted above it', () => {
  const env = setup();
  const s = env.login(ADMIN);
  const tab = ok(call(env, s, 'getTab', { tab: 'samples' }));
  const u2 = tab.rows.find((r) => r.v[1] === 'U2');
  const sheet = env.ss.getSheetByName('samples');
  sheet.data.splice(1, 0, [{ v: 'NEW', f: '' }]); // admin inserts a row near the top
  const updated = ok(call(env, s, 'updateRow', { tab: 'samples', id: u2.id, changes: [{ c: 17, from: 'Lab B', to: 'HQ' }] }));
  assert.equal(updated.r, u2.r + 1);
  assert.equal(sheet.cell(u2.r + 1, 17).v, 'HQ');
  assert.equal(sheet.cell(u2.r + 1, 1).v, 'U2');
});

test('writes are refused if columns were inserted or moved after the app loaded the tab', () => {
  const env = setup();
  const s = env.login(ADMIN);
  const tab = ok(call(env, s, 'getTab', { tab: 'samples' }));
  const t3 = tab.rows.find((r) => r.v[1] === 'T3');
  const dehydration = colOf(tab, 'dehydration'); // column 13, empty for T3
  const sheet = env.ss.getSheetByName('samples');
  sheet.insertColumnsAfter(12, 1); // admin inserts an empty column before "dehydration"
  sheet.put(1, 13, 'new column');

  // Without the header check, this edit would land in the new, equally empty column 13.
  fails(call(env, s, 'updateRow', {
    tab: 'samples', id: t3.id, changes: [{ c: dehydration, name: 'dehydration', from: '', to: '100% EtOH' }],
  }), 'columns_changed');
  fails(call(env, s, 'addRow', {
    tab: 'samples', values: { 1: 'U9', [dehydration]: 'x' }, names: { 1: 'Sample ID', [dehydration]: 'dehydration' },
  }), 'columns_changed');
  assert.equal(sheet.cell(t3.r, 13).v, '');
  assert.equal(sheet.cell(t3.r, 14).v, '');
  assert.equal(sheet.getLastRow(), 7, 'no row was added');

  // After reloading the tab, the same edit goes to the right column.
  const fresh = ok(call(env, s, 'getTab', { tab: 'samples' }));
  const c = colOf(fresh, 'dehydration');
  assert.equal(c, 14);
  ok(call(env, s, 'updateRow', { tab: 'samples', id: t3.id, changes: [{ c, name: 'dehydration', from: '', to: '100% EtOH' }] }));
  assert.equal(sheet.cell(t3.r, 14).v, '100% EtOH');
  ok(call(env, s, 'addRow', { tab: 'samples', values: { 1: 'U9' }, names: { 1: 'Sample ID' } }));
});

test('editing a row that was deleted, or with bad input, is refused', () => {
  const env = setup();
  const s = env.login(ADMIN);
  ok(call(env, s, 'getTab', { tab: 'samples' }));
  fails(call(env, s, 'updateRow', { tab: 'samples', id: 'rdeadbeef0', changes: [{ c: 1, from: '', to: 'x' }] }), 'not_found');
  const row = ok(call(env, s, 'getTab', { tab: 'samples' })).rows[0];
  fails(call(env, s, 'updateRow', { tab: 'samples', id: row.id, changes: [] }), 'bad_request');
  fails(call(env, s, 'updateRow', { tab: 'samples', id: row.id, changes: [{ c: 18, from: row.id, to: 'x' }] }), 'bad_request');
  fails(call(env, s, 'updateRow', { tab: 'samples', id: row.id, changes: [null] }), 'bad_request');
});

// ---- Photos --------------------------------------------------------------------------------

test('photos are saved to Drive, listed with the row, and served only to people who can see the tab', () => {
  const env = setup();
  addAccessTab(env, [
    ['knife-viewer@example.com', 'K', 'none', 'none', 'view'],
    ['sample-editor@example.com', 'S', 'edit', 'none', 'none'],
  ]);
  const admin = env.login(ADMIN);
  const editor = env.login('sample-editor@example.com');
  const tab = ok(call(env, editor, 'getTab', { tab: 'samples' }));
  const t1 = tab.rows[0];

  fails(call(env, editor, 'uploadPhoto', { tab: 'samples', itemId: t1.id, image: 'data:image/png;base64,iVBORw0KGgo=', thumb: jpeg() }), 'bad_request');
  fails(call(env, editor, 'uploadPhoto', { tab: 'samples', itemId: t1.id, image: 'data:image/jpeg;base64,' + Buffer.from('not a jpeg').toString('base64'), thumb: jpeg() }), 'bad_request');
  fails(call(env, editor, 'uploadPhoto', { tab: 'samples', itemId: 'rmissing00', image: jpeg(), thumb: jpeg() }), 'not_found');

  const image = jpeg(2000);
  const thumb = jpeg(100);
  const photo = ok(call(env, editor, 'uploadPhoto', { tab: 'samples', itemId: t1.id, image, thumb, caption: '=after trimming' }));
  assert.match(photo.id, /^p[0-9a-f]{9}$/);
  assert.equal(photo.caption, '=after trimming');
  assert.equal(photo.uploadedBy, 'sample-editor@example.com');

  // Drive: one folder with a thumbnails subfolder.
  const folders = [...env.drive.folders.values()];
  assert.deepEqual(folders.map((f) => f.name), ['Readiness app photos', 'thumbnails']);
  const files = [...env.drive.files.values()];
  assert.equal(files.length, 2);
  assert.match(files[0].name, /^samples T1 \d{8}-\d{6} p[0-9a-f]{9}\.jpg$/);

  // Photos tab: text cells, and the photo shows up with its row.
  const photos = env.ss.getSheetByName('photos').displayRows();
  assert.deepEqual(photos[0], ['photo_id', 'tab', 'item_id', 'item', 'caption', 'link', 'uploaded_by', 'uploaded_at', 'file_id', 'thumb_file_id']);
  assert.equal(photos[1][4], '=after trimming');
  assert.equal(env.ss.getSheetByName('photos').cell(2, 5).f, '');
  const listed = ok(call(env, editor, 'getTab', { tab: 'samples' })).photos[t1.id];
  assert.deepEqual(listed, [photo]);

  const thumbs = ok(call(env, editor, 'getPhotos', { photoIds: [photo.id, 'pnope00000'] }));
  assert.equal(thumbs[photo.id], thumb);
  assert.equal(thumbs.pnope00000, null);
  const full = ok(call(env, admin, 'getPhotos', { photoIds: [photo.id], size: 'full' }));
  assert.equal(full[photo.id], image);

  const knifeViewer = env.login('knife-viewer@example.com');
  fails(call(env, knifeViewer, 'getPhotos', { photoIds: [photo.id] }), 'forbidden');
  fails(call(env, admin, 'getPhotos', { photoIds: Array(13).fill(photo.id) }), 'bad_request');
  fails(call(env, admin, 'getPhotos', { photoIds: [photo.id, photo.id, photo.id], size: 'full' }), 'bad_request');

  const log = env.ss.getSheetByName('changelog').displayRows().slice(1);
  assert.equal(log.length, 1);
  assert.equal(log[0][2], 'add photo');
  assert.match(log[0][8], /^https:\/\/drive\.google\.com\/file\/d\/.+ \(=after trimming\)$/);
});

test('a trashed photo folder is replaced on the next upload', () => {
  const env = setup();
  const s = env.login(ADMIN);
  const row = ok(call(env, s, 'getTab', { tab: 'knives' })).rows[0];
  ok(call(env, s, 'uploadPhoto', { tab: 'knives', itemId: row.id, image: jpeg(), thumb: jpeg() }));
  env.drive.folders.get(env.props.get('PHOTO_FOLDER_ID')).trashed = true;
  ok(call(env, s, 'uploadPhoto', { tab: 'knives', itemId: row.id, image: jpeg(), thumb: jpeg() }));
  const live = [...env.drive.folders.values()].filter((f) => !f.trashed);
  assert.equal(live.filter((f) => f.name === 'Readiness app photos').length, 1);
  assert.equal(env.drive.folders.get(env.props.get('THUMB_FOLDER_ID')).parent, env.props.get('PHOTO_FOLDER_ID'));
});

// ---- Setup and odds and ends ---------------------------------------------------------------

test('setup() prepares the sheet and Drive, and needs the script properties first', () => {
  assert.throws(() => setup({ clientId: null }).execute('setup'), /GOOGLE_CLIENT_ID/);
  assert.throws(() => setup({ admins: null }).execute('setup'), /ADMIN_EMAILS/);

  const env = setup();
  env.execute('setup');
  for (const tab of ['samples', 'series', 'knives']) {
    assert.ok(env.ss.getSheetByName(tab).header().includes('app_id'), tab);
  }
  assert.equal(env.ss.getSheetByName('Syntek/Diatome').header().includes('app_id'), false);
  assert.deepEqual(env.ss.getSheets().map((s) => s.name), ['samples', 'series', 'knives', 'Syntek/Diatome', 'photos', 'changelog']);
  assert.equal(env.ss.getSheetByName('photos').frozenRows, 1);
  assert.ok(env.props.get('SESSION_SECRET'));
  assert.ok(env.props.get('PHOTO_FOLDER_ID'));

  // Running it again changes nothing.
  const before = JSON.stringify(env.ss.sheets.map((s) => s.displayRows()));
  env.execute('setup');
  assert.equal(JSON.stringify(env.ss.sheets.map((s) => s.displayRows())), before);
  assert.equal(env.drive.folders.size, 2);
});

test('bad requests get a clear error instead of a crash', () => {
  const env = setup();
  const s = env.login(ADMIN);
  const raw = JSON.parse(env.execute('doPost', { postData: { contents: 'not json' } }).getContent());
  assert.equal(raw.error, 'bad_request');
  fails(call(env, s, 'dance'), 'bad_request');
  const get = JSON.parse(env.execute('doGet').getContent());
  assert.deepEqual(get, { ok: true, data: { service: 'readiness-app' } });
});

test('the fake sheet behaves like Sheets for the cases the server relies on', () => {
  assert.equal(parseInput('r1e4567890').v, 'r1e4567890');
  assert.equal(parseInput('1e5').v, 100000);
  assert.equal(parseInput("'=x").v, '=x');
  assert.equal(parseInput('=x').f, '=x');
});
