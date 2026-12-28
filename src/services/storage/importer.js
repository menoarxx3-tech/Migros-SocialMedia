'use strict';
const fs = require('fs');
const path = require('path');
const db = require('../../models/db');
const paths = require('../../config/paths');
const { readTable } = require('./table-reader');
const { addPrice } = require('../competitors/competitors');
const { AppError, fold, hash, isoDate, isoDateTime, token } = require('../../utils');

// Standard fields per dataset. `syn` are header fragments (English + Albanian, without diacritics).
const F = {
  date: { label: 'Date', type: 'date', syn: ['date', 'data', 'dita', 'day', 'dt'] },
  sku: { label: 'Product code (SKU)', type: 'text', syn: ['sku', 'kodi', 'code', 'barkod', 'barcode', 'ean', 'artikull id', 'item no'] },
  product: { label: 'Product name', type: 'text', syn: ['product', 'produkt', 'artikull', 'emertim', 'item', 'pershkrim', 'emri'] },
  brand: { label: 'Brand', type: 'text', syn: ['brand', 'marka', 'marke', 'brendi'] },
  category: { label: 'Category', type: 'text', syn: ['category', 'kategori', 'grupi', 'group'] },
  branch: { label: 'Branch', type: 'text', syn: ['branch', 'dega', 'dege', 'dyqan', 'store', 'filial', 'market', 'magazin', 'warehouse'] },
  quantity: { label: 'Quantity', type: 'number', syn: ['quantity', 'qty', 'sasi', 'units', 'cope', 'njesi'] },
  revenue: { label: 'Revenue', type: 'number', syn: ['revenue', 'total', 'vlera', 'xhiro', 'te ardhura', 'amount', 'shuma', 'sales', 'turnover', 'shitje'] },
  price: { label: 'Unit price', type: 'number', syn: ['unit price', 'price', 'cmimi', 'cmim'] },
  cost: { label: 'Cost', type: 'number', syn: ['cost', 'kosto', 'blerje', 'purchase'] },
  doc_no: { label: 'Document number', type: 'text', syn: ['invoice', 'fature', 'document', 'dokument', 'nr fature', 'receipt', 'kupon'] },
  campaign: { label: 'Campaign', type: 'text', syn: ['campaign', 'fushata', 'fushate'] },
  channel: { label: 'Channel', type: 'text', syn: ['channel', 'kanali', 'kanal', 'media', 'platform'] },
};
const num = (label, syn) => ({ label, type: 'number', syn });
const TYPES = {
  sales: { label: 'Sales', fields: { date: { ...F.date, required: true }, sku: F.sku, product: F.product, brand: F.brand, category: F.category, branch: F.branch, quantity: { ...F.quantity, required: true }, revenue: F.revenue, price: F.price, doc_no: F.doc_no }, oneOf: [['sku', 'product'], ['revenue', 'price']] },
  products: { label: 'Products', fields: { sku: F.sku, product: { ...F.product, required: true }, brand: F.brand, category: F.category, price: F.price, cost: F.cost, description: { label: 'Description', type: 'text', syn: ['description', 'pershkrim'] } } },
  inventory: { label: 'Stock', fields: { sku: F.sku, product: F.product, branch: F.branch, quantity: { ...F.quantity, required: true, syn: [...F.quantity.syn, 'stock', 'stok', 'gjendje'] }, min_stock: num('Minimum stock', ['min']), lead_time_days: num('Lead time (days)', ['lead', 'furnizim', 'ditet']), expiry_date: { label: 'Expiry date', type: 'date', syn: ['expiry', 'expir', 'skad', 'best before'] } }, oneOf: [['sku', 'product']] },
  branches: { label: 'Branches', fields: { branch: { ...F.branch, required: true, syn: [...F.branch.syn, 'name', 'emri'] }, city: { label: 'City', type: 'text', syn: ['city', 'qytet'] }, address: { label: 'Address', type: 'text', syn: ['address', 'adres'] }, phone: { label: 'Phone', type: 'text', syn: ['phone', 'telefon', 'tel'] }, hours: { label: 'Opening hours', type: 'text', syn: ['hours', 'orar'] } } },
  marketing: { label: 'Marketing expenditure', fields: { date: { ...F.date, required: true }, channel: { ...F.channel, required: true }, amount: { ...num('Amount', ['amount', 'cost', 'kosto', 'shuma', 'spend', 'shpenzim', 'vlera']), required: true }, description: { label: 'Description', type: 'text', syn: ['description', 'pershkrim', 'note'] } } },
  campaigns: { label: 'Campaign results', fields: { date: { ...F.date, required: true }, campaign: { ...F.campaign, required: true }, variant: { label: 'Creative (A/B/C)', type: 'text', syn: ['variant', 'creative', 'kreativ'] }, channel: F.channel, impressions: num('Impressions', ['impress', 'shfaqje']), clicks: num('Clicks', ['click', 'klik']), engagements: num('Engagement', ['engag', 'angazh', 'ndervep']), conversions: num('Conversions', ['conver', 'konver', 'orders', 'porosi']), cost: num('Cost', ['cost', 'kosto', 'spend', 'shpenz']), revenue: num('Attributed revenue', ['revenue', 'ardhura', 'value', 'vlera']) } },
  social: { label: 'Social media posts', fields: { date: { ...F.date, required: true, syn: [...F.date.syn, 'publish', 'time'] }, platform: { label: 'Platform', type: 'text', required: true, syn: ['platform', 'network', 'rrjeti'] }, account: { label: 'Account', type: 'text', syn: ['account', 'page', 'llogari', 'faqja'] }, external_id: { label: 'Post ID', type: 'text', syn: ['post id', 'id'] }, content: { label: 'Text', type: 'text', syn: ['content', 'caption', 'text', 'message', 'permbajt', 'teksti', 'title'] }, type: { label: 'Type', type: 'text', syn: ['type', 'lloji', 'format'] }, reach: num('Reach', ['reach', 'arritj']), impressions: num('Impressions', ['impress', 'shfaqje']), views: num('Views', ['view', 'shikime']), likes: num('Likes', ['like', 'pelqim', 'reaction']), comments: num('Comments', ['comment', 'koment']), shares: num('Shares', ['share', 'shpernda']), clicks: num('Clicks', ['click', 'klik']) } },
  competitors: { label: 'Competitor prices', fields: { competitor: { label: 'Competitor', type: 'text', required: true, syn: ['competitor', 'konkurrent', 'store', 'dyqan'] }, sku: F.sku, product: { ...F.product, required: true }, price: { ...F.price, required: true }, promo: { label: 'On promotion (yes/no)', type: 'bool', syn: ['promo', 'ofert', 'aksion'] }, date: F.date } },
};

// ---------- Type detection ----------
const DMY = /^(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})(?:[ T].*)?$/;
const YMD = /^(\d{4})[./-](\d{1,2})[./-](\d{1,2})(?:[ T].*)?$/;
const NUM = /^-?[\d.,\s'’]+$/;
const strip = (v) => String(v).trim().replace(/[€$£%]|\b(eur|all|lek[eë]?|usd|chf|mkd|rsd)\b/gi, '').trim();
function profile(values) {
  const v = values.filter((x) => x !== null && String(x).trim() !== '').slice(0, 500);
  if (!v.length) return 'empty';
  const share = (f) => v.filter(f).length / v.length;
  if (share((x) => x instanceof Date || DMY.test(String(x).trim()) || YMD.test(String(x).trim())) > 0.8) return 'date';
  if (share((x) => typeof x === 'number' || NUM.test(strip(x))) > 0.8) return 'number';
  return 'text';
}
/** Decides whether comma or dot is the decimal mark from the whole column, not from one cell. */
function decimalMark(values) {
  let comma = 0; let dot = 0;
  for (const x of values) {
    if (typeof x !== 'string') continue;
    const s = strip(x); const c = s.lastIndexOf(','); const d = s.lastIndexOf('.');
    if (c >= 0 && d >= 0) { if (c > d) comma += 3; else dot += 3; } else if (c >= 0 && !/^-?\d{1,3}(,\d{3})+$/.test(s)) comma += 1; else if (d >= 0 && !/^-?\d{1,3}(\.\d{3})+$/.test(s)) dot += 1;
  }
  return comma > dot ? ',' : dot > comma ? '.' : null;
}
/** True when the marks can be read both ways, e.g. every value looks like "1.234". */
const ambiguous = (values) => decimalMark(values) === null && values.some((x) => typeof x === 'string' && /^-?\d{1,3}([.,]\d{3})+$/.test(strip(x)));
function toNumber(x, mark) {
  if (x === null || x === '') return null;
  if (typeof x === 'number') return Number.isFinite(x) ? x : NaN;
  let s = strip(x).replace(/[\s'’]/g, '');
  if (!s) return null;
  const m = mark || '.';
  s = m === ',' ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  return /^-?\d*\.?\d+$/.test(s) || /^-?\d+\.$/.test(s) ? Number(s) : NaN;
}
function dayFirst(values) {
  let d = 0; let m = 0;
  for (const x of values) { const r = typeof x === 'string' && x.trim().match(DMY); if (r) { if (+r[1] > 12) d += 1; if (+r[2] > 12) m += 1; } }
  return !(m > 0 && d === 0);
}
function toDate(x, dmy) {
  if (x === null || x === '') return null;
  let y; let m; let d;
  if (x instanceof Date) { [y, m, d] = [x.getUTCFullYear(), x.getUTCMonth() + 1, x.getUTCDate()]; } else if (typeof x === 'number') { // Excel serial number
    if (x < 20000 || x > 80000) return undefined;
    const e = new Date(Math.round((x - 25569) * 86400000)); [y, m, d] = [e.getUTCFullYear(), e.getUTCMonth() + 1, e.getUTCDate()];
  } else {
    const s = String(x).trim(); let r = s.match(YMD);
    if (r) [, y, m, d] = r.map(Number); else { r = s.match(DMY); if (!r) return undefined; const [, a, b, c] = r.map(Number); y = c < 100 ? 2000 + c : c; [d, m] = dmy ? [a, b] : [b, a]; }
  }
  const t = new Date(y, m - 1, d);
  return t.getFullYear() === y && t.getMonth() === m - 1 && t.getDate() === d ? isoDate(t) : undefined;
}

function suggest(type, headers, kinds) {
  const map = {}; const used = new Set(); const cand = [];
  for (const [field, def] of Object.entries(TYPES[type].fields)) headers.forEach((h, i) => {
    const f = fold(h).replace(/[_\-./()]+/g, ' ').trim(); let s = 0;
    def.syn.forEach((w, k) => { if (f === w) s = Math.max(s, 100 - k); else if (f.split(' ').includes(w)) s = Math.max(s, 70 - k); else if (w.length > 3 && f.includes(w)) s = Math.max(s, 45 - k); });
    if (!s) return;
    if (def.type !== 'text' && kinds[i] !== def.type && kinds[i] !== 'empty') s -= 40;
    if (s > 0) cand.push({ field, i, s });
  });
  for (const c of cand.sort((a, b) => b.s - a.s)) if (map[c.field] === undefined && !used.has(c.i)) { map[c.field] = c.i; used.add(c.i); }
  return map;
}
function detectType(headers, kinds) {
  return Object.keys(TYPES).map((t) => { const m = suggest(t, headers, kinds); const f = TYPES[t].fields; const missing = Object.keys(f).filter((k) => f[k].required && m[k] === undefined).length; return { t, s: Object.keys(m).length - missing * 4 }; }).sort((a, b) => b.s - a.s)[0].t;
}

// ---------- Step 1: analyse ----------
const FILE_ID = /^[a-f0-9]{24}\.(csv|xlsx)$/;
const tempFile = (id) => { if (!FILE_ID.test(id)) throw new AppError('Upload the file again.', 404, 'IMPORT_EXPIRED'); const f = paths.resolve('uploads', 'imports', id); if (!fs.existsSync(f)) throw new AppError('Upload the file again.', 404, 'IMPORT_EXPIRED'); return f; };
async function analyse(file, name, { type, sheet } = {}) {
  const ext = path.extname(name).slice(1).toLowerCase();
  const t = await readTable(file, ext, sheet);
  const cols = t.headers.map((_, i) => t.rows.map((r) => r[i]));
  const kinds = cols.map(profile);
  const chosen = TYPES[type] ? type : detectType(t.headers, kinds);
  const show = (v) => (v instanceof Date ? v.toISOString().slice(0, 10) : v);
  return {
    filename: name, type: chosen, sheet: t.sheet, sheets: t.sheets, total: t.rows.length, columns: t.headers.map((h, i) => ({ index: i, name: h, kind: kinds[i], ambiguous: kinds[i] === 'number' && ambiguous(cols[i]) })),
    preview: t.rows.slice(0, 8).map((r) => r.map(show)), mapping: suggest(chosen, t.headers, kinds), fields: TYPES[chosen].fields, oneOf: TYPES[chosen].oneOf || [], types: Object.fromEntries(Object.entries(TYPES).map(([k, v]) => [k, v.label])),
  };
}
async function upload(tmp, original, opts) {
  const ext = path.extname(original).slice(1).toLowerCase();
  if (!['csv', 'xlsx'].includes(ext)) { fs.rmSync(tmp, { force: true }); throw new AppError('Supported files: XLSX and CSV. Save old .xls files as .xlsx.', 415, 'BAD_FILE'); }
  const id = `${token(12)}.${ext}`;
  fs.renameSync(tmp, paths.resolve('uploads', 'imports', id));
  try { return { id, ...(await analyse(tempFile(id), original, opts)) }; } catch (e) { fs.rmSync(paths.resolve('uploads', 'imports', id), { force: true }); throw e; }
}

// ---------- Step 2: commit ----------
const cap = (s) => (s === null ? null : String(s).trim().slice(0, 300) || null);
function resolver(created) {
  const products = new Map(); const branches = new Map(); const camps = new Map();
  for (const p of db.all('SELECT id,sku,name FROM products WHERE is_demo=0')) { products.set(`s:${fold(p.sku)}`, p.id); if (!products.has(`n:${fold(p.name)}`)) products.set(`n:${fold(p.name)}`, p.id); }
  for (const b of db.all('SELECT id,name FROM branches WHERE is_demo=0')) branches.set(fold(b.name), b.id);
  for (const c of db.all('SELECT id,name FROM campaigns WHERE is_demo=0')) camps.set(fold(c.name), c.id);
  return {
    product(r, make = true) {
      const id = (r.sku && products.get(`s:${fold(r.sku)}`)) || (!r.sku && r.product && products.get(`n:${fold(r.product)}`)) || null;
      if (id || !make) return id;
      const sku = r.sku || `AUTO-${hash(fold(r.product)).slice(0, 8).toUpperCase()}`;
      const n = db.insert('products', { sku, name: r.product || r.sku, brand: r.brand ?? null, category: r.category ?? null, price: r.price ?? null }).id;
      products.set(`s:${fold(sku)}`, n); if (r.product) products.set(`n:${fold(r.product)}`, n); created.products += 1; return n;
    },
    branch(name) { if (!name) return null; const k = fold(name); if (!branches.has(k)) { branches.set(k, db.insert('branches', { name }).id); created.branches += 1; } return branches.get(k); },
    campaign(name) { const k = fold(name); if (!camps.has(k)) { camps.set(k, db.insert('campaigns', { name, status: 'completed' }).id); created.campaigns += 1; } return camps.get(k); },
  };
}
const definedOnly = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined));

/** Writers return 'inserted' | 'updated' | 'duplicate'. */
const WRITERS = {
  sales(r, x, ctx) {
    const product = x.product(r); const branch = x.branch(r.branch);
    const revenue = r.revenue ?? r.quantity * r.price;
    const key = [0, r.date, product, branch, r.quantity, Math.round(revenue * 100), r.doc_no || ''].join('|');
    // Identical lines without a document number may be real repeat sales; the caller decides.
    const n = ctx.keepRepeats ? (ctx.seen.get(key) || 0) : 0; ctx.seen.set(key, n + 1);
    return db.insert('sales', { date: r.date, product_id: product, branch_id: branch, quantity: r.quantity, revenue, doc_no: r.doc_no, row_hash: hash(n ? `${key}#${n}` : key), import_id: ctx.importId }, { ignore: true }).changes ? 'inserted' : 'duplicate';
  },
  products(r, x) {
    const id = x.product(r, false); const row = definedOnly({ name: r.product, brand: r.brand, category: r.category, price: r.price, cost: r.cost, description: r.description });
    if (id) { const old = db.byId('products', id); if (Object.entries(row).every(([k, v]) => old[k] === v)) return 'duplicate'; db.update('products', id, row); return 'updated'; }
    db.update('products', x.product(r), row); return 'inserted';
  },
  inventory(r, x) {
    const product = x.product(r); const branch = x.branch(r.branch);
    const old = db.get("SELECT * FROM inventory WHERE product_id=? AND IFNULL(branch_id,0)=? AND IFNULL(expiry_date,'')=?", [product, branch || 0, r.expiry_date || '']);
    const row = { quantity: r.quantity, updated_at: isoDateTime(), ...definedOnly({ min_stock: r.min_stock, lead_time_days: r.lead_time_days }) };
    if (old) { if (old.quantity === r.quantity && (r.min_stock === null || r.min_stock === undefined || old.min_stock === r.min_stock)) return 'duplicate'; db.update('inventory', old.id, row); return 'updated'; }
    db.insert('inventory', { product_id: product, branch_id: branch, expiry_date: r.expiry_date ?? null, ...row }); return 'inserted';
  },
  branches(r) {
    const old = db.all('SELECT * FROM branches WHERE is_demo=0').find((b) => fold(b.name) === fold(r.branch)); const row = definedOnly({ city: r.city, address: r.address, phone: r.phone, hours: r.hours });
    if (old) { if (Object.entries(row).every(([k, v]) => old[k] === v)) return 'duplicate'; db.update('branches', old.id, row); return 'updated'; }
    db.insert('branches', { name: r.branch, ...row }); return 'inserted';
  },
  marketing: (r, x, ctx) => (db.insert('marketing_spend', { date: r.date, channel: r.channel, description: r.description, amount: r.amount, row_hash: hash(['m', r.date, fold(r.channel), fold(r.description), r.amount].join('|')), import_id: ctx.importId }, { ignore: true }).changes ? 'inserted' : 'duplicate'),
  campaigns(r, x, ctx) {
    const id = x.campaign(r.campaign); const variant = (r.variant || '').toUpperCase().replace(/^(CREATIVE|KREATIVI|VARIANT|VARIANTI)\s*/, '').slice(0, 20); const row = {}; for (const k of ['impressions', 'clicks', 'engagements', 'conversions', 'cost', 'revenue']) row[k] = r[k] ?? null;
    return db.insert('campaign_results', { campaign_id: id, date: r.date, variant, channel: r.channel, ...row, row_hash: hash(['c', id, r.date, variant, fold(r.channel), ...Object.values(row)].join('|')), import_id: ctx.importId }, { ignore: true }).changes ? 'inserted' : 'duplicate';
  },
  social(r) {
    const { tags } = require('../social/accounts');
    const platform = fold(r.platform).replace(/\s+/g, ''); const name = r.account || r.platform;
    let acc = db.get('SELECT id FROM social_accounts WHERE platform=? AND name=? AND is_demo=0', [platform, name]);
    if (!acc) acc = { id: db.insert('social_accounts', { platform, name, status: 'manual' }).id };
    const row = { account_id: acc.id, platform, published_at: `${r.date} ${r.time || '00:00:00'}`, content: r.content, type: r.type, hashtags: tags(r.content) };
    for (const k of ['reach', 'impressions', 'views', 'likes', 'comments', 'shares', 'clicks']) row[k] = r[k] ?? null;
    const ext = r.external_id || `import-${hash([platform, r.date, r.content].join('|')).slice(0, 16)}`;
    const old = db.get('SELECT * FROM social_posts WHERE platform=? AND external_id=? AND is_demo=0', [platform, ext]);
    if (old) { if (Object.entries(row).every(([k, v]) => (old[k] ?? null) === (v ?? null))) return 'duplicate'; db.update('social_posts', old.id, row); return 'updated'; }
    db.insert('social_posts', { external_id: ext, ...row }); return 'inserted';
  },
  competitors(r, x) {
    const c = db.all('SELECT id,name FROM competitors WHERE is_demo=0').find((k) => fold(k.name) === fold(r.competitor)) || { id: db.insert('competitors', { name: r.competitor }).id };
    return addPrice({ competitor_id: c.id, product_id: x.product(r, false), product_name: r.product, price: r.price, promo: r.promo ? 1 : 0, date: r.date || isoDate(), source: 'import' }) ? 'inserted' : 'duplicate';
  },
};

async function commit(id, { type, mapping, sheet, filename, numberFormat, dateOrder, keepRepeats }, user) {
  const r = await commitFile(tempFile(id), { ext: id.split('.')[1], type, mapping, sheet, filename, numberFormat, dateOrder, keepRepeats }, user);
  fs.rmSync(tempFile(id), { force: true });
  return r;
}
async function commitFile(file, { ext, type, mapping, sheet, filename, numberFormat, dateOrder, keepRepeats = false }, user) {
  const spec = TYPES[type];
  if (!spec) throw new AppError('Choose a data type.', 422, 'VALIDATION');
  const t = await readTable(file, ext, sheet);
  const map = Object.fromEntries(Object.entries(mapping || {}).filter(([k, v]) => spec.fields[k] && Number.isInteger(Number(v)) && v !== '' && v !== null && t.headers[v] !== undefined).map(([k, v]) => [k, Number(v)]));
  for (const [k, d] of Object.entries(spec.fields)) if (d.required && map[k] === undefined) throw new AppError(`Select a column for "${d.label}".`, 422, 'VALIDATION', { [k]: 'Required' });
  for (const g of spec.oneOf || []) if (!g.some((k) => map[k] !== undefined)) throw new AppError(`Select a column for at least one of: ${g.map((k) => spec.fields[k].label).join(', ')}.`, 422, 'VALIDATION', { [g[0]]: 'Required' });
  const col = (i) => t.rows.map((r) => r[i]);
  const fmt = {};
  for (const [k, i] of Object.entries(map)) {
    if (spec.fields[k].type === 'number') fmt[k] = [',', '.'].includes(numberFormat) ? numberFormat : decimalMark(col(i));
    if (spec.fields[k].type === 'date') fmt[k] = dateOrder ? dateOrder !== 'mdy' : dayFirst(col(i));
  }
  const stats = { total: t.rows.length, inserted: 0, updated: 0, duplicates: 0, errors: 0, errorRows: [], created: { products: 0, branches: 0, campaigns: 0 } };
  const bad = (n, message) => { stats.errors += 1; if (stats.errorRows.length < 100) stats.errorRows.push({ row: n, message }); };
  db.tx(() => {
    const importId = db.insert('imports', { type, filename: filename || path.basename(file), total: stats.total, user_id: user?.id ?? null }).id;
    const x = resolver(stats.created); const ctx = { importId, keepRepeats, seen: new Map() };
    t.rows.forEach((raw, i) => {
      const line = t.headerRow + i + 1; const r = {}; let err = null;
      for (const [k, c] of Object.entries(map)) {
        const d = spec.fields[k]; let v = raw[c];
        if (d.type === 'number') { v = toNumber(v, fmt[k]); if (Number.isNaN(v)) err = `${d.label}: "${raw[c]}" is not a number`; } else if (d.type === 'date') {
          if (type === 'social' && k === 'date') { const m = raw[c] instanceof Date ? raw[c].toISOString().slice(11, 19) : String(raw[c] ?? '').match(/\b(\d{1,2}):(\d{2})(?::(\d{2}))?/); r.time = typeof m === 'string' ? m : m ? `${m[1].padStart(2, '0')}:${m[2]}:${m[3] || '00'}` : null; }
          v = toDate(v, fmt[k]); if (v === undefined) err = `${d.label}: "${raw[c]}" is not a valid date`;
        } else if (d.type === 'bool') v = /^(1|po|yes|true|x|y)$/i.test(String(v ?? '').trim()); else v = cap(v);
        if (d.required && (v === null || v === undefined || v === '') && !err) err = `${d.label} is empty`;
        r[k] = v ?? null;
      }
      for (const g of spec.oneOf || []) if (!err && g.every((k) => r[k] === null || r[k] === undefined)) err = `${g.map((k) => spec.fields[k].label).join(' / ')} is empty`;
      if (!err && r.date && r.date > isoDate() && ['sales', 'marketing', 'campaigns', 'social'].includes(type)) err = `Date ${r.date} is in the future`;
      if (!err && type === 'inventory' && r.quantity < 0) err = 'Stock cannot be negative';
      if (err) { bad(line, err); return; }
      const res = WRITERS[type](r, x, ctx);
      stats[res === 'duplicate' ? 'duplicates' : res] += 1;
    });
    db.update('imports', importId, { inserted: stats.inserted + stats.updated, duplicates: stats.duplicates, errors: stats.errors, error_rows: stats.errorRows });
  });
  return stats;
}
/** Uploads that were analysed but never imported are removed after a day. */
function cleanup() {
  const dir = paths.resolve('uploads', 'imports');
  for (const f of fs.readdirSync(dir)) { const p = path.join(dir, f); if (Date.now() - fs.statSync(p).mtimeMs > 86400000) fs.rmSync(p, { force: true }); }
}
module.exports = { TYPES, upload, analyse, commit, commitFile, tempFile, cleanup, suggest, profile, toNumber, toDate, decimalMark, dayFirst };
