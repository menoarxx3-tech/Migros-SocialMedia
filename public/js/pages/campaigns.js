import { $, $$, api, fmt, html, on, put, t } from '../core/core.js';
import { demoTag, empty, fail, kpi, status, table } from '../core/ui.js';
import { campaignForm } from '../core/campaign-form.js';

const cfg = JSON.parse($('#cfg').textContent); let items = []; let filter = '';
const draw = () => table('#list', { rows: items.filter((c) => !filter || c.status === filter), emptyText: empty('megaphone', t('No campaigns'), t('Create a campaign or import results from Excel.')), onRow: (id) => { window.location.href = `/campaigns/${id}`; }, cols: [{ key: 'name', label: t('Campaign'), render: (c) => html`<a href="/campaigns/${c.id}"><b>${c.name}</b></a> ${demoTag(c)}<div class="muted small">${[c.brand, c.platforms.join(', ')].filter(Boolean).join(' · ')}</div>` }, { key: 'status', label: t('Status'), render: (c) => status(c.status) }, { key: 'start_date', label: t('Period'), render: (c) => `${fmt.day(c.start_date)} – ${fmt.day(c.end_date)}` }, { key: 'budget', label: t('Budget'), fmt: 'money' }, { key: 'cost', label: t('Spent'), fmt: 'money' }, { key: 'conversions', label: t('Conversions'), fmt: 'num' }, { key: 'roi', label: 'ROI', r: true, render: (c) => html`<b class="${c.roi === null ? '' : c.roi < 0 ? 'text-bad' : 'text-good'}">${fmt.pct(c.roi)}</b>` }] });
async function load() {
  try { items = (await api.get('/api/campaigns')).items.map((c) => ({ ...c, cost: c.actual.n ? c.actual.cost : null, conversions: c.actual.n ? c.actual.conversions : null, roi: c.actual.roi })); } catch (e) { fail(e); return; }
  const sum = (k) => items.reduce((a, c) => a + (c.actual[k] || 0), 0); const cost = sum('cost'); const rev = sum('revenue');
  put('#kpis', [kpi({ hero: true, label: t('Active campaigns'), icon: 'megaphone', value: items.filter((c) => c.status === 'active').length, sub: t('{n} in total', { n: items.length }) }), kpi({ label: t('Total spent'), icon: 'wallet', value: fmt.money(cost), sub: t('all campaigns') }), kpi({ label: t('Attributed revenue'), icon: 'banknote', value: fmt.money(rev), sub: t('all campaigns') }), kpi({ label: 'ROI', icon: 'target', value: fmt.pct(cost ? ((rev - cost) / cost) * 100 : null), sub: t('all campaigns') })]); draw();
}
on('#st', 'click', 'button', (b) => { filter = b.dataset.s; $$('#st button').forEach((x) => x.classList.toggle('active', x === b)); draw(); });
const done = (id) => { window.location.href = `/campaigns/${id}`; }; $('#add')?.addEventListener('click', () => campaignForm(cfg, {}, { done })); $('#propose')?.addEventListener('click', () => campaignForm(cfg, {}, { proposal: true, done }));
load();
