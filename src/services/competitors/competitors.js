'use strict';
const dns = require('dns/promises');
const net = require('net');
const axios = require('axios');
const db = require('../../models/db');
const settings = require('../storage/settings');
const { AppError, hash, isoDate, isoDateTime, round, pct } = require('../../utils');

const UA = 'MigrosAIHub/1.0 (price check; respects robots.txt)';
const list = () => db.all(`SELECT c.*, (SELECT COUNT(*) FROM competitor_prices p WHERE p.competitor_id=c.id) prices, (SELECT MAX(date) FROM competitor_prices p WHERE p.competitor_id=c.id) last_price FROM competitors c WHERE is_demo<=? ORDER BY name`, settings.isDemo());
const activity = () => db.all('SELECT a.*, c.name competitor FROM competitor_activity a JOIN competitors c ON c.id=a.competitor_id WHERE a.is_demo<=? ORDER BY a.date DESC, a.id DESC LIMIT 100', settings.isDemo());
const watches = () => db.all('SELECT w.*, c.name competitor FROM competitor_watch w JOIN competitors c ON c.id=w.competitor_id ORDER BY w.id DESC');

function addPrice({ competitor_id, product_id = null, product_name, price, promo = 0, date = isoDate(), source = 'manual', is_demo = 0 }) {
  const row_hash = hash([is_demo, competitor_id, product_id || product_name.toLowerCase(), date, price, promo].join('|'));
  return db.insert('competitor_prices', { competitor_id, product_id, product_name, price, promo, date, source, row_hash, is_demo }, { ignore: true }).changes;
}
/** Latest known price per competitor next to our own list price. */
function comparison() {
  const demo = settings.isDemo();
  const rows = db.all(`SELECT cp.*, c.name competitor, p.name our_name, p.price our_price FROM competitor_prices cp JOIN competitors c ON c.id=cp.competitor_id LEFT JOIN products p ON p.id=cp.product_id
    WHERE cp.is_demo=? AND cp.id IN (SELECT id FROM (SELECT id, ROW_NUMBER() OVER (PARTITION BY competitor_id, IFNULL(product_id, product_name) ORDER BY date DESC, id DESC) n FROM competitor_prices WHERE is_demo=?) WHERE n=1) ORDER BY IFNULL(p.name, cp.product_name), cp.price`, [demo, demo]);
  return rows.map((r) => ({ ...r, difference: r.our_price ? round(r.price - r.our_price) : null, differencePct: r.our_price ? pct(r.price, r.our_price) : null }));
}

const isPrivate = (ip) => {
  if (net.isIPv6(ip)) { const v = ip.toLowerCase(); if (v.startsWith('::ffff:')) return isPrivate(v.slice(7)); return v === '::1' || v === '::' || /^(fc|fd|fe[89ab])/.test(v); }
  const [a, b] = ip.split('.').map(Number);
  return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b < 32) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b < 128);
};
/** Public pages only: internal addresses are refused, redirects are re-checked. */
async function fetchPublic(url, hops = 0) {
  const u = new URL(url);
  if (!/^https?:$/.test(u.protocol)) throw new AppError('Only http(s) pages are allowed.');
  const ips = net.isIP(u.hostname) ? [{ address: u.hostname }] : await dns.lookup(u.hostname, { all: true }).catch(() => { throw new AppError('The website address was not found.', 502, 'FETCH'); });
  if (ips.some((i) => isPrivate(i.address))) throw new AppError('Internal addresses are not allowed.', 403, 'FORBIDDEN');
  const r = await axios.get(url, { headers: { 'User-Agent': UA, Accept: 'text/html,text/plain' }, timeout: 20000, maxRedirects: 0, maxContentLength: 5e6, responseType: 'text', validateStatus: () => true }).catch((e) => { throw new AppError(`The page could not be read: ${e.code || e.message}`, 502, 'FETCH'); });
  if (r.status >= 300 && r.status < 400 && r.headers.location) { if (hops >= 3) throw new AppError('Too many redirects.', 502, 'FETCH'); return fetchPublic(new URL(r.headers.location, url).href, hops + 1); }
  return { status: r.status, body: String(r.data) };
}
/** Minimal robots.txt check for "*" (longest rule wins; Allow wins ties). */
function robotsAllows(txt, path) {
  let on = false; let agents = false; const rules = [];
  for (const raw of txt.split(/\r?\n/)) {
    const m = raw.replace(/#.*/, '').match(/^\s*([\w-]+)\s*:\s*(.*?)\s*$/); if (!m) continue;
    const k = m[1].toLowerCase(); const v = m[2];
    if (k === 'user-agent') { on = (agents && on) || v === '*' || /migrosaihub/i.test(v); agents = true; } else { agents = false; if (on && v && ['allow', 'disallow'].includes(k)) rules.push({ allow: k === 'allow', v }); }
  }
  const match = (p) => new RegExp(`^${p.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\\\$$/, '$')}`).test(path);
  const hit = rules.filter((r) => match(r.v)).sort((a, b) => b.v.length - a.v.length || b.allow - a.allow)[0];
  return !hit || hit.allow;
}
/** Reads only prices published as structured data (JSON-LD or meta tags); no guessing from page text. */
function extractPrice(html) {
  const num = (v) => { const n = parseFloat(String(v).replace(/\s/g, '').replace(/,(\d{1,2})$/, '.$1').replace(/,/g, '')); return n > 0 ? n : null; };
  const walk = (o) => { if (!o || typeof o !== 'object') return null; if (Array.isArray(o)) { for (const x of o) { const r = walk(x); if (r) return r; } return null; } if (o.offers) { for (const x of [o.offers].flat()) { const r = num(x.price ?? x.lowPrice); if (r) return r; } } return walk(o['@graph']) || walk(o.mainEntity); };
  for (const m of html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) { try { const p = walk(JSON.parse(m[1])); if (p) return p; } catch { /* malformed block */ } }
  const tag = html.match(/<meta[^>]+(?:property|name|itemprop)=["'](?:product:price:amount|og:price:amount|price)["'][^>]*>/i)?.[0];
  return tag ? num(tag.match(/content=["']([^"']+)/i)?.[1]) : null;
}
async function checkWatch(id) {
  const w = db.byId('competitor_watch', Number(id));
  if (!w) throw new AppError('Not found', 404);
  try {
    const u = new URL(w.url);
    const robots = await fetchPublic(`${u.origin}/robots.txt`);
    if (robots.status === 200 && !robotsAllows(robots.body, u.pathname + u.search)) throw new AppError('The website does not allow automated reading of this page (robots.txt). Enter the price manually.', 403, 'ROBOTS');
    const page = await fetchPublic(w.url);
    if (page.status !== 200) throw new AppError(`The website answered HTTP ${page.status}. Access controls are not bypassed; enter the price manually.`, 502, 'FETCH');
    const price = extractPrice(page.body);
    if (!price) throw new AppError('No machine-readable price was found on this page. Enter it manually.', 422, 'NO_PRICE');
    addPrice({ competitor_id: w.competitor_id, product_id: w.product_id, product_name: w.label, price, source: 'web' });
    db.update('competitor_watch', w.id, { last_price: price, last_checked: isoDateTime(), last_error: null });
    return { price };
  } catch (e) { db.update('competitor_watch', w.id, { last_checked: isoDateTime(), last_error: e.message }); throw e; }
}
async function checkAll() {
  const out = { ok: 0, failed: 0 };
  for (const w of watches()) { try { await checkWatch(w.id); out.ok += 1; } catch { out.failed += 1; } await new Promise((r) => { setTimeout(r, 3000); }); }
  return out;
}
module.exports = { list, activity, watches, addPrice, comparison, checkWatch, checkAll, robotsAllows, extractPrice, isPrivate };
