'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');

/** Starts the real application on a random port with its own empty storage folder. */
async function boot({ mode = 'demo' } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-test-'));
  Object.assign(process.env, { STORAGE_ROOT: path.join(dir, 'storage'), LOCAL_DIR: path.join(dir, 'local'), NODE_ENV: 'test', OPEN_BROWSER: 'false' });
  for (const k of Object.keys(process.env)) if (/_API_KEY$|^APP_SECRET$|^SESSION_SECRET$/.test(k)) delete process.env[k];
  const db = require('../src/models/db');
  require('../src/config/paths').ensure(); db.open(); require('../src/services/storage/settings').init();
  await require('../src/services/storage/workbooks').ensure(); require('../src/models/seed').refreshIfStale(); require('../src/services/automation/engine').seedDefaults();
  const server = await new Promise((ok) => { const s = require('../src/app').create().listen(0, '127.0.0.1', () => ok(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const admin = client(base);
  const page = await admin.raw('/setup'); admin.csrf = (await page.text()).match(/name="_csrf" value="([^"]+)"/)[1];
  const r = await admin.raw('/setup', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ _csrf: admin.csrf, company: 'Test', name: 'Admin', username: 'admin', password: 'Password-1234', password2: 'Password-1234', mode }) });
  if (r.status !== 302) throw new Error(`Setup failed: ${r.status}`);
  await admin.refresh();
  return { base, admin, db, dir, close: () => { require('../src/services/automation/engine').stop(); server.close(); server.closeAllConnections(); db.close(); fs.rmSync(dir, { recursive: true, force: true }); } };
}
function client(base) {
  const c = {
    cookie: '', csrf: '',
    async raw(url, o = {}) { const r = await fetch(base + url, { redirect: 'manual', ...o, headers: { cookie: c.cookie, ...o.headers } }); const s = r.headers.getSetCookie().find((x) => x.startsWith('hub.sid')); if (s) [c.cookie] = s.split(';'); return r; },
    async refresh() { c.csrf = (await (await c.raw('/')).text()).match(/name="csrf" content="([^"]+)"/)?.[1] || ''; },
    async login(username, password) { const t = (await (await c.raw('/login')).text()).match(/name="_csrf" value="([^"]+)"/)[1]; const r = await c.raw('/login', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ _csrf: t, username, password }) }); if (r.status === 302) await c.refresh(); return r; },
    async call(method, url, body, expect = [200, 201]) {
      const form = body instanceof FormData; const r = await c.raw(url, { method, headers: { 'x-csrf-token': c.csrf, accept: 'application/json', ...(body && !form && { 'content-type': 'application/json' }) }, body: form ? body : body && JSON.stringify(body) });
      const text = await r.text(); let j; try { j = JSON.parse(text); } catch { j = text; }
      if (![].concat(expect).includes(r.status)) throw new Error(`${method} ${url} -> ${r.status} ${text.slice(0, 300)}`); return j;
    },
    get: (u, e) => c.call('GET', u, undefined, e), post: (u, b = {}, e) => c.call('POST', u, b, e), put: (u, b, e) => c.call('PUT', u, b, e), patch: (u, b, e) => c.call('PATCH', u, b, e), del: (u, e) => c.call('DELETE', u, undefined, e),
    upload(u, file, name, extra = {}) { const f = new FormData(); for (const [k, v] of Object.entries(extra)) f.append(k, v); f.append('file', new Blob([file]), name); return c.call('POST', u, f); },
  };
  return c;
}
module.exports = { boot, client };
