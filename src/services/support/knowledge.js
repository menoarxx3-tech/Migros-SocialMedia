'use strict';
const fs = require('fs');
const path = require('path');
const db = require('../../models/db');
const paths = require('../../config/paths');
const settings = require('../storage/settings');
const gateway = require('../ai/gateway');
const logger = require('../../utils/logger');
const { readTable } = require('../storage/table-reader');
const { AppError, fold, round } = require('../../utils');

async function extract(file, ext) {
  const buf = fs.readFileSync(file);
  switch (ext) {
    case 'txt': return buf.toString('utf8');
    case 'pdf': { const { extractText, getDocumentProxy } = await import('unpdf'); const { text } = await extractText(await getDocumentProxy(new Uint8Array(buf)), { mergePages: true }); return text; }
    case 'docx': return (await require('mammoth').extractRawText({ buffer: buf })).value;
    case 'csv': case 'xlsx': { const t = await readTable(file, ext); return t.rows.map((r) => t.headers.map((h, i) => (r[i] === null || r[i] === '' ? null : `${h}: ${r[i] instanceof Date ? r[i].toISOString().slice(0, 10) : r[i]}`)).filter(Boolean).join('; ')).join('\n'); }
    default: throw new AppError('Supported files: PDF, DOCX, TXT, CSV, XLSX.', 415, 'BAD_FILE');
  }
}
/** Splits on paragraphs/sentences into ~700 character chunks. */
function chunk(text, size = 700) {
  const parts = text.replace(/\r/g, '').split(/\n{1,}|(?<=[.!?])\s+/).map((s) => s.trim()).filter(Boolean).flatMap((s) => (s.length > size ? s.match(new RegExp(`[\\s\\S]{1,${size}}`, 'g')) : [s]));
  const out = []; let cur = '';
  for (const p of parts) { if (cur && cur.length + p.length > size) { out.push(cur); cur = ''; } cur += (cur ? '\n' : '') + p; }
  if (cur) out.push(cur);
  return out;
}
const pack = (v) => Buffer.from(new Float32Array(v).buffer);
const unpack = (b) => { const u = new Uint8Array(b); return new Float32Array(u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength)); };
const cosine = (a, b) => { let d = 0; let x = 0; let y = 0; for (let i = 0; i < a.length; i += 1) { d += a[i] * b[i]; x += a[i] ** 2; y += b[i] ** 2; } return x && y ? d / Math.sqrt(x * y) : 0; };

async function embedDocument(id) {
  if (!gateway.embeddingsAvailable()) return false;
  const rows = db.all('SELECT id,text FROM kb_chunks WHERE document_id=? ORDER BY idx', id);
  let engine = null;
  for (let i = 0; i < rows.length; i += 32) {
    const batch = rows.slice(i, i + 32);
    const r = await gateway.embed(batch.map((b) => b.text));
    if (engine && r.id !== engine) throw new Error('Embedding provider changed during indexing');
    engine = r.id;
    db.tx(() => batch.forEach((b, k) => db.run('UPDATE kb_chunks SET embedding=? WHERE id=?', [pack(r.vectors[k]), b.id])));
  }
  db.update('kb_documents', id, { embedded: engine });
  return true;
}
async function addText({ name, text, type, file = null, size = null, approved = 0, is_demo = 0 }) {
  const chunks = chunk(text);
  if (!chunks.length) throw new AppError('No readable text was found. Scanned PDFs need OCR first.', 422, 'EMPTY_FILE');
  const id = db.tx(() => {
    const d = db.insert('kb_documents', { name, type, file, size, approved, chunks: chunks.length, is_demo }).id;
    chunks.forEach((c, i) => db.insert('kb_chunks', { document_id: d, idx: i, text: c }));
    return d;
  });
  if (!is_demo) await embedDocument(id).catch((e) => { logger.warn('Embedding failed; keyword search is used', { error: e.message }); db.update('kb_documents', id, { error: e.message }); });
  return db.byId('kb_documents', id);
}
async function addFile(file, original) {
  const ext = path.extname(original).slice(1).toLowerCase();
  return addText({ name: original, text: await extract(file, ext), type: ext, file: paths.relative(file), size: fs.statSync(file).size });
}
function remove(id) {
  const d = db.byId('kb_documents', Number(id));
  if (!d) throw new AppError('Document not found', 404);
  if (d.file) fs.rmSync(paths.resolve(d.file), { force: true });
  db.remove('kb_documents', d.id);
}
const list = () => db.all('SELECT * FROM kb_documents WHERE is_demo<=? ORDER BY id DESC', settings.isDemo());

const STOP = new Set('a e i o te ne nga me per dhe apo ose qe se si ku kur cili cila cfare sa jam eshte jane ka kam keni kemi mund nje ky kjo ju ti une the is are do does you your have has what when where which how can and or of to in on for an it my me i we there this that with a jeni behet duhet dua jam lutem pershendetje hello hi ndonje any sot today'.split(' '));
/** Word stems: endings are cut so Albanian inflections (orari/orarin/oraret) match. */
const stems = (s) => [...new Set(fold(s).split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !STOP.has(w)).map((w) => (w.length <= 4 ? w : w.slice(0, Math.max(4, w.length - 2)))))];
const SYN = [['orar', 'hour', 'hapu', 'open', 'mbyll', 'clos'], ['adre', 'loca', 'vend', 'ndod', 'addr', 'stor', 'dyqa'], ['cmim', 'cmimi', 'pric', 'kush', 'cost'], ['ofer', 'prom', 'zbri', 'disc'], ['kthi', 'retu', 'refu', 'kthe'], ['derg', 'deli', 'tran', 'ship'], ['tele', 'phon', 'cont', 'kont']];
const expand = (w) => { const s = SYN.find((g) => g.some((x) => w.startsWith(x) || x.startsWith(w))); return s ? [w, ...s] : [w]; };

/** Branches, products and active campaigns are always-approved structured sources. */
function structured(t) {
  const demo = settings.isDemo();
  const out = [];
  for (const b of db.all('SELECT * FROM branches WHERE is_demo=?', demo)) {
    if (b.address || b.hours || b.phone) out.push({ source: t('Branches'), text: `${b.name}${b.city ? ` (${b.city})` : ''}${b.address ? ` – ${t('Address')}: ${b.address}` : ''}${b.hours ? ` – ${t('Opening hours')}: ${b.hours}` : ''}${b.phone ? ` – ${t('Phone')}: ${b.phone}` : ''}` });
  }
  for (const p of db.all('SELECT * FROM products WHERE is_demo=?', demo)) out.push({ source: t('Product catalogue'), text: `${p.name}${p.brand ? ` (${p.brand})` : ''}${p.category ? ` – ${p.category}` : ''}${p.price ? ` – ${t('Price')}: ${t.money(p.price, 2)}` : ''}${p.description ? ` – ${p.description}` : ''}` });
  for (const c of db.all("SELECT * FROM campaigns WHERE is_demo<=? AND status='active' AND message IS NOT NULL AND message<>''", demo)) out.push({ source: t('Active promotions'), text: `${t('Promotion')}: ${c.name} – ${c.message}${c.end_date ? ` (${t('until')} ${c.end_date})` : ''}` });
  return out;
}

/** Hybrid retrieval: keyword coverage always, embeddings when available. Only approved documents are searched. */
async function search(question, t, limit = 5) {
  const words = stems(question);
  if (!words.length) return [];
  const groups = words.map(expand);
  const cover = (text) => { const toks = fold(text).split(/[^a-z0-9]+/); return groups.filter((g) => g.some((x) => toks.some((k) => k.startsWith(x)))).length / groups.length; };
  const hits = structured(t).map((s) => ({ ...s, score: cover(s.text) })).filter((s) => s.score > 0);
  const demo = settings.isDemo();
  const q = [...new Set(groups.flat())].map((w) => `"${w}"*`).join(' OR ');
  const kw = db.all(`SELECT c.id, c.text, d.name source FROM kb_fts f JOIN kb_chunks c ON c.id=f.rowid JOIN kb_documents d ON d.id=c.document_id WHERE kb_fts MATCH ? AND d.approved=1 AND d.is_demo<=? ORDER BY bm25(kb_fts) LIMIT 25`, [q, demo]);
  const found = new Map(kw.map((k) => [k.id, { ...k, score: cover(k.text) }]));
  if (gateway.embeddingsAvailable()) {
    try {
      const { vectors, id } = await gateway.embed([question]);
      for (const c of db.all('SELECT c.id, c.text, c.embedding, d.name source FROM kb_chunks c JOIN kb_documents d ON d.id=c.document_id WHERE d.approved=1 AND d.is_demo<=? AND d.embedded=? AND c.embedding IS NOT NULL', [demo, id])) {
        const s = cosine(vectors[0], unpack(c.embedding));
        const old = found.get(c.id);
        if (s > 0.45) found.set(c.id, { id: c.id, text: c.text, source: c.source, score: Math.max(old?.score || 0, Math.min(1, s + 0.1)) });
      }
    } catch (e) { logger.warn('Semantic search failed; keyword search only', { error: e.message }); }
  }
  return [...hits, ...found.values()].sort((a, b) => b.score - a.score).slice(0, limit).map((h) => ({ source: h.source, text: h.text, score: round(h.score) }));
}
module.exports = { addFile, addText, remove, list, search, extract, chunk, embedDocument, stems };
