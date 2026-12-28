'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const http = require('http');
const path = require('path');
const ExcelJS = require('exceljs');
const { boot, client } = require('./helpers');

let app; let a; let mock; let mockBase; const seen = []; let failOpenAI = false;
const sample = (n) => fs.readFileSync(path.join(__dirname, '../samples', n));
/** Stand-in for OpenAI-style, Ollama and Gemini servers: checks our request format, not a real provider. */
function startMock() {
  return new Promise((ok) => {
    const s = http.createServer((req, res) => {
      let raw = ''; req.on('data', (c) => { raw += c; }); req.on('end', () => {
        let body = {}; try { body = JSON.parse(raw); } catch { /* empty */ } seen.push({ url: req.url, headers: req.headers, body });
        const send = (o, code = 200) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
        if (req.url === '/openai/models') return send({ data: [{ id: 'mock-large' }, { id: 'mock-small' }] });
        if (req.url === '/openai/chat/completions') {
          if (failOpenAI) return send({ error: { message: 'quota exceeded' } }, 429);
          const wantsTool = body.tools && !body.messages.some((m) => m.role === 'tool');
          if (wantsTool) return send({ choices: [{ message: { role: 'assistant', content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name: 'sales_summary', arguments: '{}' } }] } }], usage: { prompt_tokens: 100, completion_tokens: 10 } });
          const tool = body.messages.find((m) => m.role === 'tool');
          return send({ choices: [{ message: { role: 'assistant', content: tool ? `TOOL:${tool.content}` : body.response_format ? '{"variations":[{"title":"T1","body":"AI tekst"}]}' : 'OK' } }], usage: { prompt_tokens: 100, completion_tokens: 50 } });
        }
        if (req.url === '/openai/images/generations') return send({ data: [{ b64_json: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==' }] });
        if (req.url === '/ollama/api/chat') return send({ message: { role: 'assistant', content: 'OK nga Ollama' }, prompt_eval_count: 5, eval_count: 3 });
        if (req.url.includes(':generateContent')) return send({ candidates: [{ content: { role: 'model', parts: [{ text: 'OK Gemini' }] } }], usageMetadata: { promptTokenCount: 4, candidatesTokenCount: 2 } });
        return send({ error: 'not found' }, 404);
      });
    }); s.listen(0, '127.0.0.1', () => ok(s));
  });
}
before(async () => { app = await boot(); a = app.admin; mock = await startMock(); mockBase = `http://127.0.0.1:${mock.address().port}`; });
after(() => { app.close(); mock.close(); mock.closeAllConnections(); });

test('security: login, CSRF, host check and headers', async () => {
  const guest = client(app.base);
  assert.equal((await guest.raw('/')).status, 302); await guest.get('/api/dashboard', 401);
  assert.equal((await a.raw('/setup')).status, 302, 'setup closes after the first account');
  const r = await a.raw('/api/workflows', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }); assert.equal(r.status, 403, 'a request without the token is refused');
  const h = (await a.raw('/')).headers; assert.match(h.get('content-security-policy'), /script-src 'self'/); assert.doesNotMatch(h.get('content-security-policy'), /script-src[^;]*unsafe-inline/);
  const status = await new Promise((ok) => { http.get({ host: '127.0.0.1', port: new URL(app.base).port, path: '/', headers: { host: 'evil.example' } }, (x) => { x.resume(); ok(x.statusCode); }); }); assert.ok(status >= 400);
  assert.equal((await client(app.base).login('admin', 'wrong-password')).status, 401);
  assert.doesNotMatch(app.db.get('SELECT password_hash h FROM users').h, /Password/);
});

test('every navigation route renders', async () => {
  for (const g of require('../src/config/navigation')) for (const i of g.items) { const r = await a.raw(i.href); assert.equal(r.status, 200, i.href); const html = await r.text(); assert.doesNotMatch(html, /\sstyle="[^"]*url\(|<script>(?!\s*<)/, i.href); }
  for (const p of ['/marketing/images', '/marketing/video', '/marketing/calendar', '/marketing/library', '/campaigns/1', '/widget']) assert.equal((await a.raw(p)).status, 200, p);
  assert.equal((await a.raw('/missing')).status, 404);
});

test('demo analytics are consistent and labelled', async () => {
  const d = await a.get('/api/kpi?range=30'); assert.ok(d.sales.now.revenue > 0); assert.ok(d.anomalies.drops.length > 0); assert.ok(d.anomalies.drops[0].evidence.every((e) => e.fact && e.hypothesis));
  const sum = d.branches.reduce((x, b) => x + b.revenue, 0); assert.ok(Math.abs(sum - d.sales.now.revenue) < 1, 'branches add up to the total');
  const f = await a.get('/api/forecast?horizon=14&method=auto'); assert.equal(f.points.length, 14); assert.ok(f.points.every((p) => p.low <= p.value && p.value <= p.high));
  assert.match(await (await a.raw('/')).text(), /demo/i);
});

test('business questions are answered without an AI provider', async () => {
  const sq = require('../locales/sq.json');
  for (const q of ['Which products are declining?', 'Which products are growing?', 'Which campaigns have the best ROI?', 'Which branches are performing best?', 'Where are marketing costs increasing?', 'What should we promote next month?', 'What business risks should we investigate?']) for (const text of [q, sq[q]]) { const r = await a.post('/api/advisor', { question: text, range: '30' }); assert.ok(r.answer?.length > 40, text); }
  const r = await a.post('/api/assistant/send', { text: 'Cilat produkte janë në rënie?' }); assert.equal(r.message.engine, 'local');
  const g = await a.post('/api/marketing/generate', { kind: 'facebook_post', product: 'Kafe', language: 'sq' }); assert.equal(g.source, 'template', 'templates are not presented as AI');
  await a.post('/api/marketing/images/generate', { prompt: 'x' }, 409); await a.post('/api/marketing/video', { prompt: 'x' }, 409);
});

test('AI providers: configuration, encryption, tools, costs and fallback', async () => {
  const key = 'sk-test-SECRET-123';
  let c = await a.put('/api/ai/providers/openai', { enabled: true, endpoint: `${mockBase}/openai`, model: 'mock-large', imageModel: 'mock-image', apiKey: key, priceIn: 1, priceOut: 2 });
  assert.ok(!JSON.stringify(c).includes(key)); assert.ok(!fs.readFileSync(path.join(app.dir, 'storage/database', fs.readdirSync(path.join(app.dir, 'storage/database'))[0])).includes(key)); assert.ok(!JSON.stringify(app.db.all('SELECT * FROM secrets')).includes(key));
  assert.equal(c.providers.find((p) => p.id === 'openai').status, 'untested', 'not shown as connected before a real test');
  assert.deepEqual((await a.get('/api/ai/providers/openai/models')).models, ['mock-large', 'mock-small']);
  const t = await a.post('/api/ai/providers/openai/test'); assert.equal(t.result.ok, true); assert.equal(t.config.providers.find((p) => p.id === 'openai').status, 'connected'); assert.equal(seen.at(-1).headers.authorization, `Bearer ${key}`);
  await a.put('/api/ai/providers/ollama', { enabled: true, endpoint: `${mockBase}/ollama`, model: 'llama' }); assert.equal((await a.post('/api/ai/providers/ollama/test')).result.ok, true);
  await a.put('/api/ai/providers/gemini', { enabled: true, endpoint: `${mockBase}/gemini`, model: 'g', apiKey: 'gk' }); assert.equal((await a.post('/api/ai/providers/gemini/test')).result.ok, true); assert.equal(seen.at(-1).headers['x-goog-api-key'], 'gk');
  await a.put('/api/ai/routing', { default: 'openai', fallback: ['ollama'], tasks: {} });
  const r = await a.post('/api/assistant/send', { text: 'Si janë shitjet?' }); assert.match(r.message.body, /TOOL:.*revenue/s, 'the model receives database figures through tools');
  const g = await a.post('/api/marketing/generate', { kind: 'facebook_post', product: 'Kafe' }); assert.equal(g.source, 'ai');
  assert.ok((await a.post('/api/marketing/images/generate', { prompt: 'Kafe në tavolinë' })));
  failOpenAI = true; const fb = await a.post('/api/assistant/send', { text: 'Përshëndetje' }); assert.match(fb.message.body, /Ollama/); failOpenAI = false;
  const u = await a.get('/api/ai/usage'); const o = u.byProvider.find((x) => x.model === 'mock-large'); assert.ok(o.cost > 0 && o.errors >= 1);
  await a.del('/api/ai/providers/openai/key'); c = await a.get('/api/ai/config'); assert.equal(c.providers.find((p) => p.id === 'openai').hasKey, false);
  for (const id of ['openai', 'ollama', 'gemini']) await a.put(`/api/ai/providers/${id}`, { enabled: false, endpoint: `${mockBase}/x`, model: 'm' });
});

test('imports: mapping, decimals, duplicates, errors; then live mode, Excel round trip, backup and restore', async () => {
  const imp = async (n, opts = {}) => { const w = await a.upload('/api/data/import', sample(n), n); const r = await a.post(`/api/data/import/${w.id}/commit`, { type: w.type, mapping: w.mapping, sheet: w.sheet, filename: n, ...opts }); return { w, r }; };
  const s = await imp('shitjet.csv'); assert.equal(s.w.type, 'sales'); assert.equal(s.r.inserted, s.w.total); assert.equal(s.r.errors, 0);
  assert.equal((await imp('shitjet.csv')).r.duplicates, s.w.total, 'the same file twice adds nothing');
  const expect = sample('shitjet.csv').toString().trim().split(/\r?\n/).slice(1).reduce((x, l) => x + Number(l.split(';')[8].replace(',', '.')), 0);
  assert.ok(Math.abs(app.db.get('SELECT SUM(revenue) r FROM sales WHERE is_demo=0').r - expect) < 0.01, 'decimal commas are read correctly');
  for (const [n, type] of [['produktet.xlsx', 'products'], ['stoku.xlsx', 'inventory'], ['deget.xlsx', 'branches'], ['marketingu.csv', 'marketing'], ['fushatat.csv', 'campaigns'], ['rrjetet-sociale.csv', 'social'], ['konkurrentet.xlsx', 'competitors']]) { const x = await imp(n); assert.equal(x.w.type, type, n); assert.equal(x.r.errors, 0, `${n} ${JSON.stringify(x.r.errorRows)}`); assert.ok(x.r.inserted + x.r.updated > 0, n); }
  const bad = await a.upload('/api/data/import', Buffer.from('Data;Produkti;Sasia;Vlera\n31.02.2026;X;1;2\n01.02.2026;X;abc;2\n02.02.2026;X;1;2\n'), 'keq.csv'); const br = await a.post(`/api/data/import/${bad.id}/commit`, { type: 'sales', mapping: bad.mapping, filename: 'keq.csv' }); assert.equal(br.errors, 2); assert.equal(br.inserted, 1);
  await a.upload('/api/data/import', Buffer.from('x'), 'virus.exe').then(() => assert.fail(), (e) => assert.match(e.message, /415/));

  await a.put('/api/data/mode', { mode: 'live' }); const live = await a.get('/api/kpi?range=90'); assert.ok(live.sales.now.revenue > 0 && live.sales.now.revenue < expect + 1); assert.ok(!live.branches.some((b) => /Demo/.test(b.name)), 'sample rows never mix with company rows');
  const real = app.db.get('SELECT COUNT(*) n FROM sales WHERE is_demo=0').n; assert.equal((await a.post('/api/data/workbooks/sales.xlsx/export')).rows, real);
  const wb = new ExcelJS.Workbook(); await wb.xlsx.load(Buffer.from(await (await a.raw('/api/data/workbooks/sales.xlsx')).arrayBuffer())); const ws = wb.worksheets[0]; assert.equal(ws.actualRowCount - 1, real);
  const back = await a.post('/api/data/workbooks/sales.xlsx/import'); assert.equal(back.inserted, 0); assert.equal(back.duplicates, real);

  const b = await a.post('/api/data/backups'); app.db.run('DELETE FROM sales WHERE is_demo=0'); await a.post(`/api/data/backups/${b.name}/restore`); assert.equal(app.db.get('SELECT COUNT(*) n FROM sales WHERE is_demo=0').n, real);
  await a.get('/api/data/backups/..%2f..%2fmaster.key', [400, 404]);
  await a.put('/api/data/mode', { mode: 'demo' });
});

test('reports in every format', async () => {
  const sig = { pdf: '%PDF', xlsx: 'PK', csv: '\ufeff', json: '{' };
  for (const type of Object.keys(require('../src/services/reports/builder').TYPES)) for (const format of Object.keys(sig)) { const { report } = await a.post('/api/reports', { type, format, range: '30' }); const buf = Buffer.from(await (await a.raw(`/api/reports/${report.id}/file`)).arrayBuffer()); assert.ok(buf.toString('utf8').startsWith(sig[format]), `${type}.${format}`); assert.ok(buf.length > 200); }
  assert.equal((await a.raw('/api/sales/export?format=xlsx&dim=branch&range=30')).status, 200);
});

test('customer support: only approved knowledge, human approval and handoff', async () => {
  const doc = (await a.upload('/api/support/knowledge', sample('pyetje-te-shpeshta.txt'), 'faq.txt')).doc; const q = { text: 'Sa kartonë duhen për porosi me shumicë?' };
  assert.equal((await a.post('/api/support/ask', q)).known, false, 'unapproved documents are ignored');
  await a.patch(`/api/support/knowledge/${doc.id}`, { approved: true }); const r = await a.post('/api/support/ask', q); assert.equal(r.known, true); assert.match(r.body, /10 karton/);
  const g = client(app.base); const { session } = await g.post('/api/public/chat', { text: q.text }); let m; const until = Date.now() + 4000;
  let conv; do { conv = (await a.get('/api/support/conversations')).items.find((x) => !x.is_demo); await new Promise((ok) => { setTimeout(ok, 50); }); } while (!conv?.pending && Date.now() < until);
  assert.equal((await g.get(`/api/public/chat?session=${session}`)).messages.length, 1, 'the draft is hidden from the customer');
  m = (await a.get(`/api/support/conversations/${conv.id}`)).messages.find((x) => x.status === 'suggested'); await a.post(`/api/support/messages/${m.id}/review`, { approve: true, body: 'Po, nga 10 karton.' });
  assert.equal((await g.get(`/api/public/chat?session=${session}`)).messages[1].body, 'Po, nga 10 karton.');
  assert.equal((await a.post('/api/support/ask', { text: 'Sa kushton një biletë avioni për në Tokio?' })).known, false);
});

test('campaigns, calendar, automation and competitors', async () => {
  const { id } = await a.post('/api/campaigns', { name: 'Prova', budget: 100, status: 'active', platforms: ['Facebook'], creatives: [{ variant: 'A', title: 'x' }] }); await a.post(`/api/campaigns/${id}/results`, { date: '2026-01-05', variant: 'A', impressions: 100, clicks: 10, cost: 5, revenue: 15 }); const c = await a.get(`/api/campaigns/${id}`); assert.equal(c.actual.roi, 200); assert.ok(c.tests.every((t) => t.verdict !== 'significant'), 'no verdict from a tiny sample');
  await a.post(`/api/campaigns/${id}/results`, { date: '2026-01-05', impressions: 1, clicks: 10 }, 422); assert.ok((await a.post('/api/campaigns/propose', { name: 'P', budget: 500, platforms: ['Facebook'] })).plan.summary); await a.del(`/api/campaigns/${id}`);
  const it = await a.post('/api/marketing/calendar', { title: 'Postim', scheduled_at: '2030-01-05 10:00', platform: 'facebook', status: 'scheduled' }); await a.patch(`/api/marketing/calendar/${it.id}`, { scheduled_at: '2030-01-06 10:00' }); assert.equal((await a.get('/api/marketing/calendar?from=2030-01-06&to=2030-01-06')).items.length, 1);
  await a.post('/api/workflows', { name: 'x', task: 'backup', cron: 'gabim' }, 422);
  for (const w of (await a.get('/api/workflows')).items) { const { run } = await a.post(`/api/workflows/${w.id}/run`); assert.equal(run.status, 'success', `${w.task}: ${run.message}`); } assert.ok((await a.get('/api/workflows')).runs.length >= 7);
  await a.post('/api/competitors/watches', { competitor_id: 1, label: 'x', url: 'http://127.0.0.1/' }).then(async (w) => { const r = await a.post(`/api/competitors/watches/${w.id}/check`, {}, [400, 403, 409, 422, 502]); assert.match(JSON.stringify(r), /brendshme|Internal/, 'internal addresses are not fetched'); }, (e) => assert.match(e.message, /422|400/));
});

test('roles limit what a user can do', async () => {
  await a.post('/api/users', { name: 'Shikues', username: 'viewer', role: 'viewer', password: 'Password-5678' }); const v = client(app.base); assert.equal((await v.login('viewer', 'Password-5678')).status, 302);
  await v.get('/api/dashboard'); await v.get('/api/ai/config', 403); await v.post('/api/data/backups', {}, 403); await v.post('/api/campaigns', { name: 'x' }, 403); await v.get('/api/users', 403); await v.post('/api/assistant/send', { text: 'x' }, 403);
});

test('all interface texts have an Albanian translation', () => { const sq = require('../locales/sq.json'); const missing = [...require('../scripts/check-i18n').keys].filter((k) => /[a-z]{2}/.test(k) && !(k in sq)); assert.deepEqual(missing, []); });
