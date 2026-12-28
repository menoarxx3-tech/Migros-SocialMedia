'use strict';
const builder = require('../reports/builder');
const render = require('../reports/render');
const backup = require('../storage/backup');
const settings = require('../storage/settings');
const sales = require('../sales/sales');
const inventory = require('../forecasting/inventory');
const insights = require('../analytics/insights');
const social = require('../social/analytics');
const accounts = require('../social/accounts');
const competitors = require('../competitors/competitors');
const workbooks = require('../storage/workbooks');
const { detect } = require('../analytics/anomalies');
const { resolveRange } = require('../analytics/range');
const { notify } = require('../notify');
const { AppError, isoDate, addDays } = require('../../utils');

/** Last full N days, ending yesterday, so scheduled runs never compare a half-finished day. */
const full = (n) => { const to = addDays(isoDate(), -1); return resolveRange({ from: addDays(to, -(n - 1)), to }); };
const demo = (t) => (settings.isDemo() ? ` [${t('DEMO')}]` : '');
const report = (type, days) => async (p, t) => {
  const r = await render.save(builder.build(type, full(Number(p.days) || days), t), p.format || 'pdf', t, 'automation');
  notify({ level: 'success', title: 'Report is ready', body: `${r.title} (${r.date_from} – ${r.date_to})${demo(t)}`, link: '/reports' });
  return { message: r.title, output: { reportId: r.id } };
};
const TASKS = {
  marketing_report: { label: 'Generate marketing report', params: ['days', 'format'], cron: '0 8 * * 1', run: report('marketing', 7) },
  campaign_report: { label: 'Prepare campaign performance report', params: ['days', 'format'], cron: '0 8 1 * *', run: report('campaign', 30) },
  social_report: { label: 'Generate social media report', params: ['days', 'format'], cron: '30 8 * * 1', run: report('social', 7) },
  executive_report: { label: 'Generate executive report', params: ['days', 'format'], cron: '0 7 1 * *', run: report('executive', 30) },
  daily_sales: { label: 'Analyze daily sales', params: [], cron: '0 7 * * *', async run(p, t) {
    const y = full(1); const cov = sales.coverage(); const now = sales.totals(y.from, y.to);
    if (!now.rows) throw new AppError(t('No sales were found for {d}. Latest data: {l}.', { d: t.date(y.from), l: t.date(cov.last) }), 409, 'NO_DATA');
    const wk = sales.totals(addDays(y.from, -7), addDays(y.from, -7));
    const body = `${t.date(y.from)}: ${t.money(now.revenue)}, ${t('same weekday last week')}: ${t.money(wk.revenue)}${demo(t)}`;
    notify({ title: 'Daily sales analysis', body, link: '/sales' }); return { message: body };
  } },
  sales_drop: { label: 'Alert when sales decrease', params: ['days'], cron: '15 7 * * *', async run(p, t) {
    const d = detect(full(Number(p.days) || 14), t);
    if (d.reason) throw new AppError(t('There is not enough history for this analysis.'), 409, 'NO_DATA');
    for (const x of d.drops.slice(0, 5)) notify({ level: x.severity === 'critical' ? 'error' : 'warning', title: 'Sales decrease detected', body: `${x.name}: ${t.pct(x.unitGrowth)}${demo(t)}`, link: '/analytics#anomalies' });
    return { message: t('{n} products with a significant decrease', { n: d.drops.length }), output: { products: d.drops.map((x) => x.name) } };
  } },
  low_stock: { label: 'Monitor low stock', params: [], cron: '30 7 * * *', async run(p, t) {
    const l = inventory.lowStock(); const e = inventory.expiring();
    if (l.length) notify({ level: 'warning', title: 'Low stock', body: `${l.slice(0, 4).map((x) => x.name).join(', ')}${l.length > 4 ? ` +${l.length - 4}` : ''}${demo(t)}`, link: '/inventory' });
    return { message: t('{n} low-stock products, {e} expiring batches', { n: l.length, e: e.length }) };
  } },
  social_insights: { label: 'Generate social media insights', params: ['days'], cron: '0 9 * * 1', async run(p, t) {
    const r = full(Number(p.days) || 7); const a = social.analyse(r);
    if (!a.ratedPosts) throw new AppError(t('No posts with reach data in this period.'), 409, 'NO_DATA');
    const body = `${t('Engagement rate')}: ${t.num(a.average, 1)}%${a.types[0] ? `, ${t('best type')}: ${a.types[0].name}` : ''}${demo(t)}`;
    notify({ title: 'Weekly social media insights', body, link: '/social' }); return { message: body };
  } },
  business_insights: { label: 'Refresh business insights', params: ['days'], cron: '0 6 * * 1', async run(p, t) { const { groups } = insights.build(full(Number(p.days) || 30), t); const n = groups.risks.length + groups.anomalies.length; notify({ title: 'Business insights updated', body: t('{n} risks, {o} opportunities', { n, o: groups.opportunities.length }) + demo(t), link: '/' }); return { message: t('{n} risks, {o} opportunities', { n, o: groups.opportunities.length }), output: groups }; } },
  social_sync: { label: 'Synchronise connected social accounts', params: [], cron: '0 */6 * * *', async run(p, t) {
    const r = await accounts.syncAll();
    if (!r.length) throw new AppError(t('No social account is connected.'), 409, 'NOT_CONFIGURED');
    const bad = r.filter((x) => x.error); if (bad.length) throw new AppError(bad.map((x) => `${x.name}: ${x.error}`).join(' | '), 502);
    return { message: t('{n} accounts synchronised', { n: r.length }), output: r };
  } },
  competitor_prices: { label: 'Check public competitor prices', params: [], cron: '0 5 * * *', async run(p, t) { const r = await competitors.checkAll(); if (r.failed && !r.ok) throw new AppError(t('No price could be read ({n} pages).', { n: r.failed }), 502); return { message: t('{a} prices read, {b} failed', { a: r.ok, b: r.failed }) }; } },
  excel_export: { label: 'Update Excel workbooks', params: [], cron: '0 20 * * *', async run(p, t) { let n = 0; for (const b of Object.keys(workbooks.BOOKS)) { await workbooks.exportBook(b); n += 1; } return { message: t('{n} workbooks updated', { n }) }; } },
  backup: { label: 'Back up local data', params: [], cron: '0 21 * * *', async run() { const b = await backup.create('auto'); return { message: b.name }; } },
};
module.exports = { TASKS };
