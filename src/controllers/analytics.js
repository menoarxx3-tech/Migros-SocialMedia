'use strict';
const sales = require('../services/sales/sales');
const marketing = require('../services/marketing/performance');
const inventory = require('../services/forecasting/inventory');
const fc = require('../services/forecasting/forecast');
const settings = require('../services/storage/settings');
const { detect } = require('../services/analytics/anomalies');
const { resolveRange } = require('../services/analytics/range');
const assistant = require('../services/ai/assistant');
const gateway = require('../services/ai/gateway');
const { toBuffer, col } = require('../services/storage/workbooks');
const { render } = require('../services/reports/render');
const { stamp, isoDateTime, pct } = require('../utils');

const filters = (q) => ({ product: q.product || null, brand: q.brand || null, category: q.category || null, branch: q.branch || null });
const view = (name, active, title) => (req, res) => res.page(name, { active, title: req.t(title), scripts: [active], options: sales.filterOptions(), connected: gateway.available('chat') });
const DIMS = ['product', 'category', 'brand', 'branch'];
module.exports = {
  analyticsPage: view('analytics/index', 'analytics', 'KPI & Business Intelligence'), salesPage: view('sales/index', 'sales', 'Sales Analytics'), productsPage: view('products/index', 'products', 'Product Analytics'), inventoryPage: view('inventory/index', 'inventory', 'Stock & Forecasting'),
  kpi(req, res) {
    const r = resolveRange(req.query); const f = filters(req.query);
    const rev = new Map(sales.monthly(12, f).map((m) => [m.month, m])); const months = [...rev.values()].map((m, i, a) => ({ ...m, growth: i ? pct(m.revenue, a[i - 1].revenue) : null }));
    res.json({ range: r, coverage: sales.coverage(), sales: sales.compare(r, f), months, daily: sales.series(r.from, r.to, f), branches: sales.breakdown('branch', r, f), categories: sales.breakdown('category', r, f), marketing: { totals: marketing.totals(r.from, r.to), campaigns: marketing.campaigns(r.from, r.to), channels: marketing.spendByChannel(r) }, anomalies: detect(r, req.t, f), thresholds: settings.load().alerts });
  },
  sales(req, res) {
    const r = resolveRange(req.query); const f = filters(req.query);
    res.json({ range: r, coverage: sales.coverage(), compare: sales.compare(r, f), series: sales.series(r.from, r.to, f), previous: sales.series(r.prevFrom, r.prevTo, f), monthly: sales.monthly(13, f), categories: sales.breakdown('category', r, f), branches: sales.breakdown('branch', r, f), brands: sales.breakdown('brand', r, f), products: sales.breakdown('product', r, f), movers: sales.movers(r, f) });
  },
  async exportSales(req, res) {
    const r = resolveRange(req.query); const f = filters(req.query); const { t } = req; const dim = DIMS.includes(req.query.dim) ? req.query.dim : 'product'; const rows = sales.breakdown(dim, r, f); const name = `${dim}-${r.from}-${r.to}-${stamp().slice(9)}`; const demo = settings.isDemo();
    if (req.query.format === 'pdf') {
      const c = sales.compare(r, f);
      const rep = { title: t('Sales report'), company: settings.load().company.name, from: r.from, to: r.to, previous: [r.prevFrom, r.prevTo], generated: isoDateTime(), dataMode: demo ? 'demo' : 'live', sections: [{ title: t('Sales'), kpis: [{ label: t('Revenue'), value: t.money(c.now.revenue), change: c.growth }, { label: t('Units'), value: t.num(c.now.units), change: c.unitGrowth }] }, { title: t('Ranking'), table: { cols: [{ key: 'rank', label: '#' }, { key: 'name', label: t('Name'), w: 5 }, { key: 'units', label: t('Units'), fmt: 'num', w: 1.5 }, { key: 'revenue', label: t('Revenue'), fmt: 'money', w: 2 }, { key: 'prevRevenue', label: t('Previous'), fmt: 'money', w: 2 }, { key: 'growth', label: t('Change'), fmt: 'pct', w: 1.5 }], rows } }] };
      return res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="${name}.pdf"` }).send(await render(rep, 'pdf', t));
    }
    const m = '#,##0.00';
    const buf = await toBuffer({ cols: [col('#', 'rank', 6), ...(dim === 'product' ? [col('SKU', 'sku')] : []), col(t('Name'), 'name', 34), ...(dim === 'product' ? [col(t('Brand'), 'brand'), col(t('Category'), 'category')] : []), col(t('Units'), 'units', 12), col(t('Revenue'), 'revenue', 14, m), col(t('Previous'), 'prevRevenue', 14, m), col(`${t('Change')} %`, 'growth', 12, '0.0'), col(`${t('Share')} %`, 'share', 12, '0.0')] }, rows, demo ? 'DEMO' : 'Data');
    return res.set({ 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': `attachment; filename="${demo ? 'DEMO-' : ''}${name}.xlsx"` }).send(buf);
  },
  inventory: (req, res) => res.json({ items: inventory.overview(), expiring: inventory.expiring(), settings: { ...settings.load().forecast, expiryDays: settings.load().alerts.expiryDays }, coverage: sales.coverage() }),
  forecast: async (req, res) => res.json(await fc.forecast({ ...filters(req.query), horizon: req.query.horizon, method: req.query.method || 'auto' })),
  /** Quick advisor: computed answer always; the AI Assistant page adds free conversation. */
  advisor(req, res) { const q = String(req.body.question || '').slice(0, 500); res.json({ answer: assistant.localAnswer(q, req.t, resolveRange(req.body)), aiAvailable: gateway.available('chat') }); },
};
