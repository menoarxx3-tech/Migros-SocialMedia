// Shared helpers: translation, formatting, safe HTML, API calls, icons.
const { dict = {}, locale = 'en-GB', lang = 'en' } = window.I18N || {};
export { lang, locale };
export const t = (key, p) => { const s = dict[key] ?? key; return p ? s.replace(/\{(\w+)\}/g, (m, k) => p[k] ?? m) : s; };

const cur = document.body.dataset.currency || 'EUR';
const nil = (n) => n === null || n === undefined || Number.isNaN(Number(n));
// Chrome and Edge ship no Albanian locale data, so Albanian dates are written here and numbers use the same 1.234,5 pattern.
const NUM = lang === 'sq' ? 'de-DE' : locale;
const SQ = { month: ['janar', 'shkurt', 'mars', 'prill', 'maj', 'qershor', 'korrik', 'gusht', 'shtator', 'tetor', 'nëntor', 'dhjetor'], mon: ['jan', 'shk', 'mar', 'pri', 'maj', 'qer', 'kor', 'gsh', 'sht', 'tet', 'nën', 'dhj'], day: ['e diel', 'e hënë', 'e martë', 'e mërkurë', 'e enjte', 'e premte', 'e shtunë'], wd: ['Die', 'Hën', 'Mar', 'Mër', 'Enj', 'Pre', 'Sht'] };
/** Date text for the interface language. Takes the same options as Intl.DateTimeFormat. */
export function dateText(d, o) {
  if (lang !== 'sq') return d.toLocaleString(locale, o);
  const p2 = (n) => String(n).padStart(2, '0'); const date = [o.day && (o.day === '2-digit' ? p2(d.getDate()) : d.getDate()), o.month && (o.month === 'long' ? SQ.month : SQ.mon)[d.getMonth()], o.year && (o.year === '2-digit' ? `'${p2(d.getFullYear() % 100)}` : d.getFullYear())].filter(Boolean).join(' ');
  return [o.weekday && (o.weekday === 'long' ? SQ.day : SQ.wd)[d.getDay()], date, o.hour && `${p2(d.getHours())}:${p2(d.getMinutes())}`].filter(Boolean).join(', ');
}
export const fmt = {
  num: (n, d = 0) => (nil(n) ? '–' : new Intl.NumberFormat(NUM, { maximumFractionDigits: d }).format(n)),
  money: (n, d = 0) => (nil(n) ? '–' : new Intl.NumberFormat(NUM, { style: 'currency', currency: cur, maximumFractionDigits: d, minimumFractionDigits: d }).format(n)),
  money2: (n) => fmt.money(n, 2),
  short: (n) => { if (nil(n)) return '–'; const a = Math.abs(n); if (lang === 'sq' && a >= 1e4) return a >= 1e6 ? `${fmt.num(n / 1e6, 1)} mln` : `${fmt.num(n / 1e3, a >= 1e5 ? 0 : 1)} mijë`; return new Intl.NumberFormat(NUM, { notation: a >= 10000 ? 'compact' : 'standard', maximumFractionDigits: 1 }).format(n); },
  pct: (n) => (nil(n) ? '–' : `${n > 0 ? '+' : ''}${fmt.num(n, 1)}%`),
  share: (n) => (nil(n) ? '–' : `${fmt.num(n, 1)}%`),
  day: (s) => (s ? dateText(new Date(`${String(s).slice(0, 10)}T12:00:00`), { day: '2-digit', month: 'short' }) : '–'),
  date: (s) => (s ? dateText(new Date(`${String(s).slice(0, 10)}T12:00:00`), { day: '2-digit', month: 'short', year: 'numeric' }) : '–'),
  time: (s) => (s ? dateText(new Date(String(s).replace(' ', 'T')), { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '–'),
  month: (s) => dateText(new Date(`${s}-15T12:00:00`), { month: 'short', year: '2-digit' }),
  size: (b) => { let n = b || 0; const u = ['B', 'KB', 'MB', 'GB']; let i = 0; while (n >= 1024 && i < 3) { n /= 1024; i += 1; } return `${fmt.num(n, i ? 1 : 0)} ${u[i]}`; },
};
export const isoDay = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// html`...` escapes every value unless it was produced by html`` itself.
class Safe { constructor(s) { this.s = s; } toString() { return this.s; } }
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const part = (v) => (v instanceof Safe ? v.s : Array.isArray(v) ? v.map(part).join('') : v === false || v === null || v === undefined ? '' : esc(v));
export const html = (s, ...v) => new Safe(s.reduce((a, x, i) => a + x + (i < v.length ? part(v[i]) : ''), ''));
export const put = (el, content) => { const e = typeof el === 'string' ? $(el) : el; if (e) e.innerHTML = part(content); return e; };
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
/** Delegated events: on(root, 'click', '[data-x]', (el, ev) => ...) */
export const on = (root, ev, sel, fn) => (typeof root === 'string' ? $(root) : root)?.addEventListener(ev, (e) => { const el = e.target.closest(sel); if (el) fn(el, e); });

// Icons: <i data-icon="name"> is replaced by inline SVG from the local Lucide bundle.
const pascal = (n) => n.split('-').map((w) => w[0].toUpperCase() + w.slice(1)).join('');
export function icon(name) {
  const nodes = window.lucide?.icons?.[pascal(name)] || [];
  const list = typeof nodes[0] === 'string' ? nodes[2] : nodes;
  return new Safe(`<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">${list.map(([tag, a]) => `<${tag} ${Object.entries(a).filter(([k]) => k !== 'key').map(([k, v]) => `${k}="${esc(v)}"`).join(' ')}/>`).join('')}</svg>`);
}
export const paintIcons = (root = document) => $$('i[data-icon]', root).forEach((i) => { i.outerHTML = icon(i.dataset.icon).s; });

const csrf = () => $('meta[name="csrf"]')?.content || '';
export class ApiError extends Error { constructor(e, status) { super(e.message); Object.assign(this, e, { status }); } }
async function call(method, url, body) {
  const form = body instanceof FormData;
  let res;
  try { res = await fetch(url, { method, headers: { Accept: 'application/json', 'X-CSRF-Token': csrf(), ...(body && !form && { 'Content-Type': 'application/json' }) }, body: form ? body : body && JSON.stringify(body) }); } catch { throw new ApiError({ message: t('The application is not responding. Check that it is still running.') }, 0); }
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) window.location.href = `/login?next=${encodeURIComponent(window.location.pathname)}`;
  if (!res.ok) throw new ApiError(data.error || { message: `HTTP ${res.status}` }, res.status);
  return data;
}
export const api = { get: (u) => call('GET', u), post: (u, b = {}) => call('POST', u, b), put: (u, b = {}) => call('PUT', u, b), patch: (u, b = {}) => call('PATCH', u, b), del: (u) => call('DELETE', u) };
export const qs = (o) => new URLSearchParams(Object.entries(o).filter(([, v]) => v !== null && v !== undefined && v !== '')).toString();
export const store = { get: (k, d) => { try { return JSON.parse(localStorage.getItem(`hub.${k}`)) ?? d; } catch { return d; } }, set: (k, v) => { try { localStorage.setItem(`hub.${k}`, JSON.stringify(v)); } catch { /* private mode */ } } };

/** Small, safe Markdown subset for chat answers: bold, italics, code, headings and lists. */
export function md(src) {
  const inline = (s) => esc(s).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/(^|[\s(])_([^_]+)_(?=$|[\s.,)])/g, '$1<em>$2</em>');
  const out = []; let list = null; const close = () => { if (list) { out.push(`</${list}>`); list = null; } };
  for (const line of String(src).split('\n')) {
    const ul = line.match(/^\s*[-*•]\s+(.*)/); const ol = line.match(/^\s*\d+[.)]\s+(.*)/); const h = line.match(/^#{1,4}\s+(.*)/);
    if (ul || ol) { const k = ul ? 'ul' : 'ol'; if (list !== k) { close(); out.push(`<${k}>`); list = k; } out.push(`<li>${inline((ul || ol)[1])}</li>`); } else { close(); if (h) out.push(`<p><b>${inline(h[1])}</b></p>`); else if (line.trim()) out.push(`<p>${inline(line)}</p>`); }
  }
  close(); return new Safe(out.join(''));
}
