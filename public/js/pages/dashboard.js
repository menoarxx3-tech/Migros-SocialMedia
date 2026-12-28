import { $, api, fmt, html, icon, md, put, qs, t } from '../core/core.js';
import { busy, coverageNote, delta, empty, engineTag, kpi, rangeFilter, table } from '../core/ui.js';
import { chart } from '../core/charts.js';

let query; let seq = 0;
const GROUPS = [['observations', 'eye', 'Observations'], ['anomalies', 'activity', 'Anomalies'], ['risks', 'shield-alert', 'Risks'], ['opportunities', 'trending-up', 'Opportunities'], ['actions', 'list-checks', 'Recommended actions']];
const line = (s, key) => s.map((r) => r[key]);

async function load(q) {
  query = q; const n = (seq += 1);
  let d; try { d = await api.get(`/api/dashboard?${qs(q)}`); } catch (e) { put('#cov', html`<div class="note bad mb">${e.message}</div>`); return; }
  if (n !== seq) return;
  const { charts: c, sales: s, marketing: m, social: so } = d; const vs = t('vs. previous period');
  put('#cov', coverageNote(d.coverage, d.range, filter));
  put('#kpis', [
    kpi({ hero: true, label: t('Total sales'), icon: 'banknote', value: fmt.money(s.now.revenue), change: s.growth, sub: vs }),
    kpi({ label: t('Revenue this month'), icon: 'calendar-days', value: fmt.money(d.month.revenue), change: d.month.growth, sub: t('vs. same days last month') }),
    kpi({ label: t('Sales growth'), icon: 'trending-up', value: fmt.pct(s.growth), sub: s.comparable ? t('{a} before', { a: fmt.money(s.before.revenue) }) : t('Not enough history') }),
    kpi({ label: t('Marketing cost'), icon: 'wallet', value: fmt.money(m.spend), change: m.change, good: 'none', sub: vs }),
    kpi({ label: t('Campaign ROI'), icon: 'target', value: fmt.pct(m.roi), sub: m.roiBefore === null ? '' : t('{a} before', { a: fmt.pct(m.roiBefore) }) }),
    kpi({ label: t('Social media reach'), icon: 'radio-tower', value: fmt.short(so.now.reach), change: so.growth.reach, sub: vs }),
    kpi({ label: t('Engagement rate'), icon: 'heart', value: fmt.share(so.now.engagementRate), sub: t('of people reached') }),
    kpi({ label: t('Customer messages'), icon: 'messages-square', value: fmt.num(d.messages.n), change: d.messages.change, good: 'none', sub: t('chat and social media') }),
    kpi({ label: t('Automations'), icon: 'workflow', value: `${d.automation.ok}/${d.automation.total}`, sub: t('successful runs, {n} active', { n: d.automation.active }) }),
    kpi({ label: t('AI requests'), icon: 'cpu', value: fmt.num(d.automation.aiCalls), sub: d.automation.aiCalls ? t('{n} successful', { n: d.automation.aiOk }) : t('No AI requests yet') }),
  ]);
  const g = d.insights.groups;
  put('#insights', d.insights.empty ? empty('lightbulb', t('No insights yet'), t('Import sales data to receive insights.')) : html`<div id="narrative"></div><div class="insights">${GROUPS.filter(([k]) => g[k].length).map(([k, i, l]) => html`<div><h3>${icon(i)} ${t(l)}</h3><ul class="list">${g[k].slice(0, 5).map((x) => html`<li><a class="grow" href="${x.link}">${x.text}</a></li>`)}</ul></div>`)}</div>`);
  $('#cSales-sub').textContent = `${fmt.date(d.range.from)} – ${fmt.date(d.range.to)}`;
  const len = Math.max(c.sales.length, 1); const prev = c.previous.slice(-len);
  chart('cSales', { type: 'line', fmt: 'money', labels: c.sales.map((r) => fmt.day(r.date)), series: [{ name: t('This period'), data: line(c.sales, 'revenue'), fill: true }, { name: t('Previous period'), data: line(prev, 'revenue'), color: 'muted', dash: true }] });
  chart('cCategory', { type: 'donut', fmt: 'money', labels: c.categories.map((r) => r.name), series: [{ name: t('Revenue'), data: line(c.categories, 'revenue') }], centre: { text: fmt.money(s.now.revenue), label: t('total') } });
  chart('cMonthly', { type: 'bar', fmt: 'money', labels: c.monthly.map((r) => fmt.month(r.month)), series: [{ name: t('Revenue'), data: line(c.monthly, 'revenue') }] });
  chart('cProducts', { type: 'bar', horizontal: true, fmt: 'money', labels: line(c.products, 'name'), series: [{ name: t('Revenue'), data: line(c.products, 'revenue') }] });
  chart('cMarketing', { type: 'line', fmt: 'money', labels: c.marketing.map((r) => fmt.day(r.date)), series: [{ name: t('Attributed revenue'), data: line(c.marketing, 'revenue') }, { name: t('Cost'), data: line(c.marketing, 'cost'), color: 4 }] });
  chart('cRoi', { type: 'bar', horizontal: true, fmt: 'pct', labels: line(c.campaigns, 'name'), series: [{ name: 'ROI', data: line(c.campaigns, 'roi'), colors: c.campaigns.map((x) => (x.roi < 0 ? 5 : 1)) }] });
  chart('cSocial', { type: 'bar', labels: c.social.map((r) => fmt.day(r.date)), series: [{ name: t('Engagement'), data: line(c.social, 'engagement'), color: 3 }] });
  forecastChart(c.forecast);
  const cols = [{ key: 'name', label: t('Product'), cls: 'clip' }, { key: 'prevRevenue', label: t('Previous'), fmt: 'money' }, { key: 'revenue', label: t('Current'), fmt: 'money' }, { key: 'growth', label: t('Change'), r: true, render: (r) => delta(r.growth) }];
  table('#up', { cols, rows: d.movers.up }); table('#down', { cols, rows: d.movers.down });
  put('#alerts', d.alerts.length ? html`<ul class="list">${d.alerts.map((a) => html`<li><span class="dot ${a.level}"></span><a class="grow" href="${a.link || '#'}"><b>${t(a.title)}</b><div class="muted">${a.body}</div></a><small class="muted">${fmt.time(a.created_at)}</small></li>`)}</ul>` : empty('bell-off', t('No alerts'), t('Enable alerts in the Automation Center.'), html`<a class="btn btn-sm btn-soft" href="/automation">${t('Automation Center')}</a>`));
  put('#activity', d.activity.length ? html`<ul class="list">${d.activity.map((a) => html`<li><span class="dot info"></span><div class="grow">${a.action}${a.detail && html` <span class="muted">· ${a.detail}</span>`}<div class="muted small">${a.user_name}</div></div><small class="muted">${fmt.time(a.created_at)}</small></li>`)}</ul>` : empty('history', t('No activity yet'), ''));
}
function forecastChart(f) {
  $('#cForecast-sub').textContent = f ? t('Units, next {n} days. Confidence: {c}, average error {e}%', { n: f.points.length, c: t(`confidence.${f.confidence}`), e: f.wape ?? '–' }) : '';
  if (!f) { chart('cForecast', { type: 'line', labels: [], series: [] }); return; }
  const pad = Array(f.history.length - 1).fill(null); const last = f.history.at(-1).value;
  chart('cForecast', { type: 'line', labels: [...f.history, ...f.points].map((p) => fmt.day(p.date)), series: [
    { name: t('Actual'), data: [...f.history.map((p) => p.value), ...f.points.map(() => null)] }, { name: t('Forecast'), data: [...pad, last, ...f.points.map((p) => p.value)], color: 3, dash: true },
    { name: t('Low'), data: [...pad, last, ...f.points.map((p) => p.low)], color: 3, noLine: true, skipLegend: true }, { name: t('High'), data: [...pad, last, ...f.points.map((p) => p.high)], color: 3, noLine: true, fill: '-1', skipLegend: true }] });
}
let filter; filter = rangeFilter('#pageActions', load);
$('#narrate')?.addEventListener('click', (e) => busy(e.currentTarget, async () => { const r = await api.post('/api/insights/narrate', query); put('#narrative', html`<div class="note ai mb"><div>${md(r.text)}<div class="mt-2">${engineTag('ai', r.engine)}</div></div></div>`); }));
