// Runs apps-script/Code.gs locally against a fake, made-up spreadsheet so the app can be tried
// without Google: `node test/dev-server.mjs`, then `npm run dev` in web/.
// Sign in with admin@example.com (admin) or any email you add to the fake access tab below.
import http from 'node:http';
import { createEnv } from './fake-gas.mjs';
import { seedSpreadsheet } from './seed.mjs';

const PORT = Number(process.env.PORT || 8787);
const ss = seedSpreadsheet();
ss.addSheet('access', [
  ['email', 'name', 'samples', 'series', 'knives'],
  ['viewer@example.com', 'Vic Viewer', 'view', 'view', 'none'],
  ['editor@example.com', 'Edie Editor', 'edit', 'edit', 'view'],
]);
const env = createEnv({ ss });
env.execute('setup');

http
  .createServer((req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    if (req.method === 'OPTIONS') {
      res.writeHead(204, { 'Access-Control-Allow-Headers': 'content-type' }).end();
      return;
    }
    if (req.method === 'POST' && req.url === '/__test/insert-column') {
      // Test hook: act like the admin inserting a column in the sheet, e.g.
      // {"tab":"samples","after":12,"header":"new column"}
      let raw = '';
      req.on('data', (chunk) => (raw += chunk));
      req.on('end', () => {
        const { tab, after, header } = JSON.parse(raw);
        const sheet = ss.getSheetByName(tab);
        sheet.insertColumnsAfter(after, 1);
        sheet.put(1, after + 1, header);
        res.writeHead(200, { 'content-type': 'application/json' }).end('{"ok":true}');
      });
      return;
    }
    if (req.method !== 'POST') {
      res.writeHead(200, { 'content-type': 'application/json' }).end(env.execute('doGet').getContent());
      return;
    }
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      const delay = Number(process.env.DELAY_MS || 300); // Apps Script is not instant; neither is this
      setTimeout(() => {
        const out = env.execute('doPost', { postData: { contents: body } }).getContent();
        const parsed = JSON.parse(out);
        console.log(new Date().toISOString().slice(11, 19), JSON.parse(body).action, parsed.ok ? 'ok' : parsed.error);
        res.writeHead(200, { 'content-type': 'application/json' }).end(out);
      }, delay);
    });
  })
  .listen(PORT, () => console.log(`Fake Readiness server on http://localhost:${PORT}`));
