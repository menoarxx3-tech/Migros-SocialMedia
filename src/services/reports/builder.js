'use strict';
const db = require('../../models/db');
const settings = require('../storage/settings');
const sales = require('../sales/sales');
const marketing = require('../marketing/performance');
const social = require('../social/analytics');
const inventory = require('../forecasting/inventory');
const insights = require('../analytics/insights');
const { detect } = require('../analytics/anomalies');
const { AppError, isoDateTime } = require('../../utils');

const TYPES = {
  executive: 'Executive report', sales: 'Sales report', product: 'Product report', kpi: 'KPI report', marketing: 'Marketing report', campaign: 'Campaign report', social: 'Social media report', recommendations: 'Recommendations report',
};
// Section kinds: {kpis:[{label,value,change}]} | {table:{cols:[{key,label,fmt,w}],rows}} | {bars:[{label,value}],fmt} | {list:[text]}
const COL = (t) => ({ name: { key: 'name', label: t('Name'), w: 3 }, revenue: { key: 'revenue', label: t('Revenue'), fmt: 'money' }, prev: { key: 'prevRevenue', label: t('Previous'), fmt: 'money' }, units: { key: 'units', label: t('Units'), fmt: 'num' }, growth: { key: 'growth', label: t('Change'), fmt: 'pct' }, share: { key: 'share', label: t('Share'), fmt: 'share' } });

function parts(range, t) {
  const C = COL(t);
  const c = () => sales.compare(range);
  return {
    salesKpis: () => { const x = c(); return { title: t('Sales'), kpis: [{ label: t('Revenue'), value: t.money(x.now.revenue), change: x.growth }, { label: t('Units'), value: t.num(x.now.units), change: x.unitGrowth }, { label: t('Gross margin'), value: x.now.margin === null ? t('No cost data') : t.money(x.now.margin) }, { label: t('Previous period'), value: x.comparable ? t.money(x.before.revenue) : '–' }] }; },
    dim: (d, title, n = 50) => ({ title, table: { cols: [C.name, C.units, C.revenue, C.prev, C.growth, C.share], rows: sales.breakdown(d, range).slice(0, n) } }),
    categoryBars: () => ({ title: t('Sales by category'), bars: sales.breakdown('category', range).slice(0, 8).map((r) => ({ label: r.name, value: r.revenue })), fmt: 'money' }),
    movers: () => { const m = sales.movers(range, {}, 10); const cols = [C.name, C.prev, C.revenue, C.growth]; return [{ title: t('Products with increasing sales'), table: { cols, rows: m.up } }, { title: t('Products with decreasing sales'), table: { cols, rows: m.down } }]; },
    marketingKpis: () => { const m = marketing.totals(range.from, range.to); return { title: t('Marketing'), kpis: [{ label: t('Marketing cost'), value: t.money(m.spend) }, { label: t('Attributed revenue'), value: t.money(m.revenue) }, { label: t('Campaign ROI'), value: t.pct(m.roi) }, { label: t('Cost per acquisition'), value: t.money(m.cpa, 2) }] }; },
    channels: () => ({ title: t('Marketing cost by channel'), table: { cols: [{ key: 'channel', label: t('Channel'), w: 3 }, { key: 'amount', label: t('Cost'), fmt: 'money' }, { key: 'before', label: t('Previous'), fmt: 'money' }, { key: 'growth', label: t('Change'), fmt: 'pct' }], rows: marketing.spendByChannel(range) } }),
    campaigns: () => ({ title: t('Campaign performance'), table: { cols: [{ key: 'name', label: t('Campaign'), w: 3 }, { key: 'impressions', label: t('Impressions'), fmt: 'num' }, { key: 'ctr', label: 'CTR', fmt: 'share' }, { key: 'conversions', label: t('Conversions'), fmt: 'num' }, { key: 'cost', label: t('Cost'), fmt: 'money' }, { key: 'revenue', label: t('Revenue'), fmt: 'money' }, { key: 'roi', label: 'ROI', fmt: 'pct' }], rows: marketing.campaigns(range.from, range.to) } }),
    socialKpis: () => { const s = social.compare(range); return { title: t('Social media'), kpis: [['Reach', 'reach'], ['Impressions', 'impressions'], ['Views', 'views'], ['Engagement', 'engagement'], ['Clicks', 'clicks']].map(([l, k]) => ({ label: t(l), value: t.num(s.now[k]), change: s.growth[k] })).concat([{ label: t('Engagement rate'), value: s.now.engagementRate === null ? '–' : `${t.num(s.now.engagementRate, 1)}%` }, { label: t('Followers gained'), value: t.num(s.now.followersGained) }, { label: t('Posts'), value: t.num(s.now.posts) }]) }; },
    platforms: () => ({ title: t('Performance by platform'), table: { cols: [{ key: 'platform', label: t('Platform'), w: 2 }, { key: 'posts', label: t('Posts'), fmt: 'num' }, { key: 'reach', label: t('Reach'), fmt: 'num' }, { key: 'engagement', label: t('Engagement'), fmt: 'num' }, { key: 'engagementRate', label: t('Engagement rate'), fmt: 'share' }], rows: social.byPlatform(range.from, range.to) } }),
    posts: () => { const a = social.analyse(range); const cols = [{ key: 'platform', label: t('Platform') }, { key: 'published_at', label: t('Date'), w: 1.5 }, { key: 'content', label: t('Text'), w: 5 }, { key: 'reach', label: t('Reach'), fmt: 'num' }, { key: 'engagementRate', label: t('Engagement rate'), fmt: 'share' }]; return [{ title: t('Best-performing posts'), table: { cols, rows: a.best } }, { title: t('Weak-performing posts'), table: { cols, rows: a.weak } }]; },
    anomalies: () => { const d = detect(range, t); return { title: t('Sales anomalies'), note: t('Explanations are possible causes found in related data, not proven causes.'), list: d.drops.length ? d.drops.map((x) => `${x.name}: ${t.pct(x.unitGrowth)} (${t.num(x.prevUnits)} → ${t.num(x.units)}). ${x.evidence.map((e) => `${e.fact} ${e.hypothesis}`).join(' ') || x.actions[0]}`) : [t(d.reason === 'short' ? 'Choose at least 7 days to detect anomalies.' : d.reason ? 'There is not enough history for this analysis.' : 'No significant decrease was detected.')] }; },
    insights: () => { const { groups } = insights.build(range, t); return [['observations', 'Observations'], ['risks', 'Risks'], ['opportunities', 'Opportunities'], ['actions', 'Recommended actions']].map(([k, l]) => ({ title: t(l), list: groups[k].map((x) => x.text) })).filter((s) => s.list.length); },
    stock: () => ({ title: t('Low or out of stock'), table: { cols: [{ key: 'name', label: t('Product'), w: 3 }, { key: 'stock', label: t('Stock'), fmt: 'num' }, { key: 'min_stock', label: t('Minimum'), fmt: 'num' }, { key: 'cover', label: t('Days of cover'), fmt: 'num' }, { key: 'suggested', label: t('Suggested order'), fmt: 'num' }], rows: inventory.lowStock() } }),
    monthly: () => ({ title: t('Monthly revenue'), table: { cols: [{ key: 'month', label: t('Month'), w: 2 }, C.units, C.revenue], rows: sales.monthly(12) } }),
  };
}

function build(type, range, t) {
  if (!TYPES[type]) throw new AppError('Choose a report type.', 422, 'VALIDATION', { type: 'Required' });
  const p = parts(range, t);
  const sections = {
    executive: () => [p.salesKpis(), p.marketingKpis(), p.socialKpis(), ...p.insights(), p.categoryBars(), p.dim('branch', t('Branches by sales')), ...p.movers(), p.stock()],
    sales: () => [p.salesKpis(), p.categoryBars(), p.dim('category', t('Sales by category')), p.dim('branch', t('Branches by sales')), p.dim('brand', t('Sales by brand')), p.monthly(), p.anomalies()],
    product: () => [p.salesKpis(), ...p.movers(), p.dim('product', t('Product ranking'), 500), p.stock()],
    kpi: () => [p.salesKpis(), p.marketingKpis(), p.socialKpis(), p.monthly(), p.anomalies()],
    marketing: () => [p.marketingKpis(), p.channels(), p.campaigns(), p.socialKpis()],
    campaign: () => [p.marketingKpis(), p.campaigns()],
    social: () => [p.socialKpis(), p.platforms(), ...p.posts()],
    recommendations: () => [...p.insights(), p.anomalies(), p.stock()],
  }[type]();
  const co = settings.load().company.name;
  return { type, title: t(TYPES[type]), company: co || null, from: range.from, to: range.to, previous: [range.prevFrom, range.prevTo], generated: isoDateTime(), dataMode: settings.load().dataMode, currency: settings.load().currency, lang: t.lang, sections };
}
const history = () => db.all('SELECT * FROM reports ORDER BY id DESC LIMIT 100');
module.exports = { TYPES, build, history };
