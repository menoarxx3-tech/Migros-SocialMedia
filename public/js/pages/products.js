import { $, $$, api, fmt, html, icon, put, qs, t } from '../core/core.js';
import { coverageNote, delta, rangeFilter, table, toast } from '../core/ui.js';
import { chart } from '../core/charts.js';

const cfg = JSON.parse($('#cfg').textContent); let rows = []; let filter; let seq = 0;
const rank = () => { const q = $('#q').value.toLowerCase(); table('#rank', { rows: rows.filter((r) => `${r.name} ${r.sku}`.toLowerCase().includes(q)), limit: 50, cols: [{ key: 'rank', label: '#' }, { key: 'name', label: t('Product'), render: (r) => html`<b>${r.name}</b><div class="muted small">${r.sku}</div>` }, { key: 'brand', label: t('Brand') }, { key: 'category', label: t('Category') }, { key: 'avgPrice', label: t('Average price'), fmt: 'money2' }, { key: 'units', label: t('Units'), fmt: 'num' }, { key: 'revenue', label: t('Revenue'), fmt: 'money' }, { key: 'share', label: t('Share'), fmt: 'share' }, { key: 'growth', label: t('Change'), r: true, render: (r) => delta(r.growth) }] }); };
async function load(q) {
  const n = (seq += 1); let d; try { d = await api.get(`/api/sales?${qs(q)}`); } catch (e) { toast(e.message, 'error'); return; } if (n !== seq) return; rows = d.products; put('#cov', coverageNote(d.coverage, d.range, filter));
  $$('[data-exp]').forEach((a) => { a.href = `/api/sales/export?${qs({ ...q, dim: 'product', format: a.dataset.exp })}`; });
  const bad = d.movers.down.filter((r) => r.growth <= -20); put('#warn', bad.length ? html`<div class="note bad mb">${icon('trending-down')}<div>${t('Declining products')}: ${bad.map((r, i) => html`${i > 0 && ', '}<b>${r.name}</b> (${fmt.pct(r.growth)})`)}. <a href="/analytics#anomalies">${t('See possible explanations')}</a></div></div>` : '');
  const top = rows.slice(0, 10); chart('cTop', { type: 'bar', horizontal: true, fmt: 'money', labels: top.map((r) => r.name), series: [{ name: t('Revenue'), data: top.map((r) => r.revenue) }] });
  const mv = [...d.movers.up, ...d.movers.down.reverse()]; chart('cGrowth', { type: 'bar', horizontal: true, fmt: 'pct', labels: mv.map((r) => r.name), series: [{ name: t('Change'), data: mv.map((r) => r.growth), colors: mv.map((r) => (r.growth < 0 ? 5 : 1)) }] }); rank();
}
$('#q').addEventListener('input', rank); filter = rangeFilter('#pageActions', load, { options: cfg.options });
