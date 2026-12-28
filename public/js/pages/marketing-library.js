import { $, $$, api, fmt, html, on, qs, store, t } from '../core/core.js';
import { action, ask, busy, copy, empty, engineTag, formModal, table, toast } from '../core/ui.js';

const cfg = JSON.parse($('#cfg').textContent); let items = []; let timer;
async function load() {
  const q = { q: $('#q').value.trim(), kind: $('#kindF').value }; ({ items } = await api.get(`/api/marketing/contents?${qs(q)}`));
  $$('[data-ex]').forEach((a) => { a.href = `/api/marketing/contents/export?${qs({ ...q, format: a.dataset.ex })}`; });
  table('#lib', { rows: items, onRow: (id) => open(id), emptyText: empty('library', t('No saved content'), t('Drafts you save in the generator appear here.'), html`<a class="btn btn-primary" href="/marketing">${t('Create content')}</a>`), cols: [{ key: 'created_at', label: t('Created'), render: (r) => fmt.time(r.created_at) }, { key: 'kind', label: t('Type'), render: (r) => t(cfg.kinds[r.kind] || r.kind) }, { key: 'body', label: t('Text'), cls: 'clip' }, { key: 'product', label: t('Product') }, { key: 'source', label: t('Source'), render: (r) => engineTag(r.source, r.model) }, { label: '', r: true, render: (r) => html`<div class="row-actions">${action('copy', 'copy', t('Copy'), r.id)}${cfg.edit && html`${action('plan', 'calendar-plus', t('Add to calendar'), r.id)}${action('del', 'trash-2', t('Delete'), r.id)}`}</div>` }] });
}
const find = (id) => items.find((i) => i.id === Number(id));
function open(id) { const c = find(id); if (!c || !cfg.edit) return; formModal({ title: t('Edit content'), size: 'modal-lg', values: c, list: [{ name: 'title', label: t('Title'), wide: true }, { name: 'body', label: t('Text'), type: 'textarea', rows: 14, wide: true, required: true }], onSubmit: async (v) => { await api.put(`/api/marketing/contents/${id}`, v); toast(t('Saved')); load(); } }); }
on('#lib', 'click', '[data-act]', async (b) => { const c = find(b.dataset.id); if (b.dataset.act === 'copy') copy(c.body); else if (b.dataset.act === 'plan') { store.set('calDraft', { title: c.title || c.body.slice(0, 60), body: c.body, platform: (c.platform || '').toLowerCase() }); window.location.href = '/marketing/calendar#new'; } else if (await ask(t('Delete content'), c.title || c.body.slice(0, 80), { ok: t('Delete'), danger: true })) busy(b, async () => { await api.del(`/api/marketing/contents/${c.id}`); await load(); }); });
$('#q').addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(load, 220); }); $('#kindF').onchange = load;
load().then(() => { const id = new URLSearchParams(window.location.search).get('id'); if (id) open(id); });
