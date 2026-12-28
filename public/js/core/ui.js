import { $, $$, api, esc, fmt, html, icon, isoDay, on, put, qs, store, t } from './core.js';

export function toast(message, type = 'success') {
  const [i, c] = { success: ['circle-check', 'text-good'], error: ['circle-alert', 'text-bad'], warning: ['triangle-alert', 'text-warn'], info: ['info', ''] }[type];
  const el = document.createElement('div'); el.className = 'toast-msg';
  put(el, html`<span class="${c}">${icon(i)}</span><div>${message}</div><button class="icon-btn sm" aria-label="${t('Close')}">${icon('x')}</button>`);
  $('button', el).onclick = () => el.remove(); $('#toasts').append(el); setTimeout(() => el.remove(), type === 'error' ? 9000 : 4500);
}
export const fail = (e) => toast(e.message || t('Something went wrong.'), 'error');

/** Runs an async action with a spinner on the button and shows any error as a message. */
export async function busy(btn, fn) {
  if (btn?.disabled) return undefined;
  const old = btn?.innerHTML;
  if (btn) { btn.disabled = true; btn.setAttribute('aria-busy', 'true'); const s = '<span class="spinner-border" aria-hidden="true"></span>'; btn.innerHTML = $('.ico', btn) && btn.textContent.trim() ? old.replace(/<svg[\s\S]*?<\/svg>/, s) : btn.classList.contains('icon-btn') ? s : `${s} ${old}`; }
  try { return await fn(); } catch (e) { fail(e); return undefined; } finally { if (btn) { btn.disabled = false; btn.removeAttribute('aria-busy'); btn.innerHTML = old; } }
}

function dialog(title, body, foot, size = '') {
  const el = document.createElement('div'); el.className = 'modal fade'; el.tabIndex = -1; el.setAttribute('aria-label', title);
  put(el, html`<div class="modal-dialog modal-dialog-centered modal-dialog-scrollable ${size}"><form class="modal-content" novalidate><div class="modal-header"><h2 class="modal-title">${title}</h2><button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="${t('Close')}"></button></div><div class="modal-body">${body}</div>${foot && html`<div class="modal-footer">${foot}</div>`}</form></div>`);
  document.body.append(el); const m = new bootstrap.Modal(el); el.addEventListener('hidden.bs.modal', () => { m.dispose(); el.remove(); });
  m.show(); return { el, close: () => m.hide() };
}
export const show = (title, body, size) => dialog(title, body, null, size);
export function ask(title, text, { ok = t('Confirm'), danger = false } = {}) {
  return new Promise((done) => {
    const d = dialog(title, html`<p class="mb-0">${text}</p>`, html`<button type="button" class="btn btn-soft" data-bs-dismiss="modal">${t('Cancel')}</button><button class="btn ${danger ? 'btn-danger' : 'btn-primary'}">${ok}</button>`);
    let r = false; $('form', d.el).onsubmit = (e) => { e.preventDefault(); r = true; d.close(); }; d.el.addEventListener('hidden.bs.modal', () => done(r));
  });
}

// ---------- Forms ----------
/** Field: {name,label,type,options,value,wide,required,help,placeholder,rows,min,max,step,list} */
export function field(f, value) {
  const v = value ?? f.value ?? ''; const id = `f-${f.name}-${Math.random().toString(36).slice(2, 7)}`;
  const attrs = html`id="${id}" name="${f.name}" ${f.required && html`required`} ${f.placeholder && html`placeholder="${f.placeholder}"`}`;
  const opts = (f.options || []).map((o) => (typeof o === 'object' ? o : { value: o, label: o }));
  let c;
  if (f.type === 'select') c = html`<select class="form-select" ${attrs}>${f.empty !== undefined && html`<option value="">${f.empty}</option>`}${opts.map((o) => html`<option value="${o.value}" ${String(o.value) === String(v) && html`selected`}>${o.label}</option>`)}</select>`;
  else if (f.type === 'textarea') c = html`<textarea class="form-control" rows="${f.rows || 3}" ${attrs}>${v}</textarea>`;
  else if (f.type === 'checks') { const on2 = [v].flat(); return html`<fieldset class="${f.wide && 'wide'}"><legend class="form-label">${f.label}</legend><div class="d-flex flex-wrap gap-3">${opts.map((o, i) => html`<div class="form-check"><input class="form-check-input" type="checkbox" id="${id}-${i}" name="${f.name}" value="${o.value}" data-array ${on2.includes(o.value) && html`checked`}><label class="form-check-label" for="${id}-${i}">${o.label}</label></div>`)}</div></fieldset>`; } else if (f.type === 'switch') return html`<div class="form-check form-switch ${f.wide && 'wide'}"><input class="form-check-input" type="checkbox" role="switch" ${attrs} data-bool ${v && v !== '0' && html`checked`}><label class="form-check-label" for="${id}">${f.label}</label>${f.help && html`<div class="form-text">${f.help}</div>`}</div>`;
  else c = html`<input class="form-control" type="${f.type || 'text'}" value="${v}" ${attrs} ${f.min !== undefined && html`min="${f.min}"`} ${f.max !== undefined && html`max="${f.max}"`} ${f.type === 'number' && html`step="${f.step || 'any'}"`} ${f.type === 'password' && html`autocomplete="new-password"`} ${f.list && html`list="${id}-l"`}>${f.list && html`<datalist id="${id}-l">${f.list.map((x) => html`<option value="${x}"></option>`)}</datalist>`}`;
  return html`<div class="${f.wide && 'wide'}"><label class="form-label" for="${id}">${f.label}${f.required && ' *'}</label>${c}${f.help && html`<div class="form-text">${f.help}</div>`}<div class="invalid-feedback"></div></div>`;
}
export const fields = (list, values = {}) => html`<div class="fields">${list.filter(Boolean).map((f) => field(f, values[f.name]))}</div>`;
export function read(form) {
  const o = {};
  $$('[name]', form).forEach((e) => { if (e.type === 'file') return; if (e.dataset.array !== undefined) { o[e.name] ||= []; if (e.checked) o[e.name].push(e.value); } else if (e.type === 'checkbox') o[e.name] = e.checked; else if (e.type === 'radio') { if (e.checked) o[e.name] = e.value; } else o[e.name] = e.value; });
  return o;
}
export function fieldErrors(form, details = {}) {
  $$('.is-invalid', form).forEach((e) => e.classList.remove('is-invalid'));
  let first = null;
  for (const [k, m] of Object.entries(details || {})) { const e = $(`[name="${CSS.escape(k)}"]`, form); if (!e) continue; e.classList.add('is-invalid'); const f = e.parentElement.querySelector('.invalid-feedback'); if (f) f.textContent = m; first ||= e; }
  first?.focus();
}
/** Browser-side required check, then submit; server-side field messages are shown next to the inputs. */
export async function submit(form, btn, fn) {
  const missing = Object.fromEntries($$('[required]', form).filter((e) => !e.value.trim()).map((e) => [e.name, t('This field is required')]));
  fieldErrors(form, missing); if (Object.keys(missing).length) return undefined;
  return busy(btn, async () => { try { return await fn(read(form)); } catch (e) { fieldErrors(form, e.details); throw e; } });
}
export function formModal({ title, list, values, ok = t('Save'), size, intro, onSubmit, onOpen }) {
  const d = dialog(title, html`${intro}${fields(list, values)}`, html`<button type="button" class="btn btn-soft" data-bs-dismiss="modal">${t('Cancel')}</button><button class="btn btn-primary" data-ok>${ok}</button>`, size);
  const form = $('form', d.el);
  form.onsubmit = async (e) => { e.preventDefault(); const r = await submit(form, $('[data-ok]', form), async (v) => { await onSubmit(v); return true; }); if (r) d.close(); };
  onOpen?.(form, d); return d;
}

// ---------- Display ----------
/** good = which direction is favourable: 'up' (default), 'down' or 'none'. */
export function delta(v, good = 'up') {
  if (v === null || v === undefined) return html`<span class="delta flat" title="${t('No comparable previous period')}">–</span>`;
  const c = !v || good === 'none' ? 'flat' : (v > 0) === (good === 'up') ? 'up' : 'down';
  return html`<span class="delta ${c}">${v > 0 ? '▲' : v < 0 ? '▼' : ''} ${fmt.pct(v)}</span>`;
}
export const kpi = ({ label, icon: i, value, change, good, sub, hero }) => html`<div class="panel kpi ${hero && 'hero'}"><div class="top">${i && icon(i)}<span>${label}</span></div><div class="val num" title="${value}">${value}</div><div class="foot-line">${change !== undefined && delta(change, good)}<span>${sub}</span></div></div>`;
export const chip = (text, c = '') => html`<span class="chip ${c}">${text}</span>`;
export const empty = (i, title, text, action) => html`<div class="empty">${icon(i)}<b>${title}</b><p>${text}</p>${action}</div>`;
export const skeleton = (n = 3) => html`<div class="stack">${Array.from({ length: n }, () => html`<span class="skel"></span>`)}</div>`;
export const typing = () => html`<span class="typing" aria-label="${t('Working…')}"><i></i><i></i><i></i></span>`;
const STATUS = { draft: '', scheduled: 'info', published: 'good', publishing: 'info', due: 'warn', failed: 'bad', planned: 'info', active: 'good', paused: 'warn', completed: '', open: 'info', handoff: 'warn', closed: '', success: 'good', running: 'info', connected: 'good', error: 'bad', manual: '', demo: 'warn', untested: 'warn', missing_key: '', incomplete: 'warn', disabled: '', out: 'bad', low: 'warn', ok: 'good', over: 'info' };
export const status = (s) => chip(t(`status.${s}`), STATUS[s] || '');
export const demoTag = (r) => r.is_demo ? chip('Demo', 'warn') : '';
export const engineTag = (source, engine) => (source === 'ai' || (engine && engine !== 'local') ? chip(html`${icon('sparkles')} ${engine || 'AI'}`, 'ai') : chip(html`${icon('calculator')} ${source === 'template' ? t('Template, no AI used') : t('Computed locally, no AI used')}`));

/** Sortable table. cols: [{key,label,fmt,render,r,cls,sort}] */
export function table(el, { cols, rows, emptyText, sort, limit, onRow }) {
  const root = typeof el === 'string' ? $(el) : el; if (!root) return;
  if (!rows.length) { put(root, emptyText || empty('inbox', t('Nothing here yet'), t('No data in this period.'))); return; }
  let s = sort || null; let all = false;
  const cell = (c, r) => (c.render ? c.render(r) : c.fmt ? fmt[c.fmt](r[c.key]) : r[c.key] ?? '–');
  const draw = () => {
    const data = s ? [...rows].sort((a, b) => { const x = a[s.key]; const y = b[s.key]; if (x === y) return 0; if (x === null || x === undefined) return 1; if (y === null || y === undefined) return -1; return (typeof x === 'string' ? x.localeCompare(y, undefined, { numeric: true }) : x - y) * s.dir; }) : rows;
    const cut = limit && !all && data.length > limit;
    put(root, html`<div class="scroll h"><table class="table table-hover"><thead><tr>${cols.map((c) => html`<th class="${(c.r || c.fmt) && 'r'}" ${c.key && s?.key === c.key && html`aria-sort="${s.dir > 0 ? 'ascending' : 'descending'}"`}>${c.key && c.sort !== false ? html`<button type="button" data-sort="${c.key}">${c.label}${s?.key === c.key ? (s.dir > 0 ? ' ↑' : ' ↓') : ''}</button>` : c.label}</th>`)}</tr></thead><tbody>${(cut ? data.slice(0, limit) : data).map((r) => html`<tr data-id="${r.id}">${cols.map((c) => html`<td class="${(c.r || c.fmt) && 'r'} ${c.cls}">${cell(c, r)}</td>`)}</tr>`)}</tbody></table></div>${cut && html`<button type="button" class="btn btn-sm btn-soft mt-2" data-all>${t('Show all {n}', { n: data.length })}</button>`}`);
  };
  root.onclick = (e) => { const b = e.target.closest('[data-sort]'); if (b) { s = { key: b.dataset.sort, dir: s?.key === b.dataset.sort ? -s.dir : typeof rows[0][b.dataset.sort] === 'number' ? -1 : 1 }; draw(); } else if (e.target.closest('[data-all]')) { all = true; draw(); } else if (onRow) { const tr = e.target.closest('tr[data-id]'); if (tr && !e.target.closest('button,a')) onRow(tr.dataset.id); } };
  draw();
}
export const action = (name, i, label, id) => html`<button type="button" class="icon-btn sm" data-act="${name}" data-id="${id}" title="${label}" aria-label="${label}">${icon(i)}</button>`;

/** Date range + optional dimension filters, remembered between pages. Calls onChange(query). */
export function rangeFilter(el, onChange, { options, extra = [], fallback = '30' } = {}) {
  const root = typeof el === 'string' ? $(el) : el; const st = store.get('range', { range: fallback }); const url = new URLSearchParams(window.location.search); const sel = {};
  const R = [['today', t('Today')], ['7', t('Last 7 days')], ['30', t('Last 30 days')], ['90', t('Last 90 days')], ['custom', t('Custom range')]];
  const dims = options ? [['product', t('All products'), options.products], ['brand', t('All brands'), options.brands], ['category', t('All categories'), options.categories], ['branch', t('All branches'), options.branches]].filter(([k]) => !extra.length || extra.includes(k)) : [];
  dims.forEach(([k]) => { sel[k] = url.get(k) || ''; });
  const box = document.createElement('div'); box.className = 'filters'; root.prepend(box);
  put(box, html`${dims.map(([k, all, list]) => html`<select class="form-select" data-dim="${k}" aria-label="${all}"><option value="">${all}</option>${list.map((x) => { const v = x.id ?? x; return html`<option value="${v}" ${String(v) === sel[k] && html`selected`}>${x.name ?? x}</option>`; })}</select>`)}
    <select class="form-select" data-range aria-label="${t('Period')}">${R.map(([v, l]) => html`<option value="${v}" ${v === st.range && html`selected`}>${l}</option>`)}</select><input class="form-control" type="date" data-from aria-label="${t('From')}" value="${st.from || isoDay(new Date(Date.now() - 29 * 864e5))}"><input class="form-control" type="date" data-to aria-label="${t('To')}" value="${st.to || isoDay()}">`);
  const from = $('[data-from]', box); const to = $('[data-to]', box); const r = $('[data-range]', box);
  const query = () => { const custom = r.value === 'custom'; from.hidden = !custom; to.hidden = !custom; const q = { range: r.value, ...(custom && { from: from.value, to: to.value }) }; store.set('range', q); dims.forEach(([k]) => { sel[k] = $(`[data-dim="${k}"]`, box).value; }); return { ...q, ...sel }; };
  box.addEventListener('change', () => { const q = query(); if (q.range !== 'custom' || (q.from && q.to && q.from <= q.to)) onChange(q); else toast(t('Choose a valid start and end date.'), 'warning'); });
  onChange(query());
  return { query, set: (q) => { r.value = q.range; if (q.from) from.value = q.from; if (q.to) to.value = q.to; onChange(query()); } };
}
/** Explains an empty range by pointing to the dates that do contain data. */
export function coverageNote(cov, range, filter) {
  if (!cov.rows) return empty('file-spreadsheet', t('No sales data yet'), t('Import an Excel or CSV file to start the analysis.'), html`<a class="btn btn-primary" href="/data#import">${t('Import data')}</a>`);
  if (cov.last >= range.from && cov.first <= range.to) return null;
  setTimeout(() => $('[data-cov]')?.addEventListener('click', () => { const to = cov.last; const d = new Date(`${to}T12:00:00`); d.setDate(d.getDate() - 29); filter.set({ range: 'custom', from: isoDay(d), to }); }));
  return html`<div class="note warn mb">${icon('calendar-x')}<div>${t('There are no sales in this period. Your data covers {a} to {b}.', { a: fmt.date(cov.first), b: fmt.date(cov.last) })} <button class="btn btn-sm btn-soft ms-2" data-cov>${t('Show latest data')}</button></div></div>`;
}
/** Tabs bound to panels [data-panel]; the choice is kept in the address (#name). */
export function tabs(onShow) {
  const bar = $('[data-tabs]'); const btns = $$('button', bar); const names = btns.map((b) => b.dataset.tab); const seen = new Set();
  const go = (n) => { const x = names.includes(n) ? n : names[0]; btns.forEach((b) => { b.classList.toggle('active', b.dataset.tab === x); b.setAttribute('aria-selected', b.dataset.tab === x); }); $$('[data-panel]').forEach((p) => { p.hidden = p.dataset.panel !== x; }); onShow?.(x, !seen.has(x)); seen.add(x); };
  bar.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { window.history.replaceState(null, '', `#${b.dataset.tab}`); go(b.dataset.tab); } });
  window.addEventListener('hashchange', () => go(window.location.hash.slice(1))); go(window.location.hash.slice(1)); return go;
}
export function dropzone(el, onFile) {
  const input = $('input[type=file]', el);
  input.addEventListener('change', () => { if (input.files[0]) onFile(input.files[0]); input.value = ''; });
  ['dragover', 'dragenter'].forEach((n) => el.addEventListener(n, (e) => { e.preventDefault(); el.classList.add('over'); })); ['dragleave', 'drop'].forEach((n) => el.addEventListener(n, () => el.classList.remove('over')));
  el.addEventListener('drop', (e) => { e.preventDefault(); if (e.dataTransfer.files[0]) onFile(e.dataTransfer.files[0]); });
}
export const upload = (url, file, extra = {}) => { const f = new FormData(); Object.entries(extra).forEach(([k, v]) => f.append(k, v)); f.append('file', file); return api.post(url, f); };
export async function copy(text) { try { await navigator.clipboard.writeText(text); toast(t('Copied')); } catch { toast(t('Copying was blocked by the browser.'), 'warning'); } }
/** Enter sends, Shift+Enter adds a line; the box grows with the text. */
export function composer(form, onSend) {
  const ta = $('textarea', form); const grow = () => { ta.style.height = 'auto'; ta.style.height = `${Math.min(ta.scrollHeight + 2, 180)}px`; };
  ta.addEventListener('input', grow); ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); form.requestSubmit(); } });
  form.addEventListener('submit', async (e) => { e.preventDefault(); const v = ta.value.trim(); if (!v) return; const b = $('button', form); if (b.disabled) return; ta.value = ''; grow(); await busy(b, async () => { try { await onSend(v); } catch (x) { ta.value = v; grow(); throw x; } }); ta.focus(); });
}
export const kv = (rows) => html`<dl>${rows.map(([k, v]) => html`<dt>${k}</dt><dd>${v}</dd>`)}</dl>`;
export { esc, on, put, qs };
