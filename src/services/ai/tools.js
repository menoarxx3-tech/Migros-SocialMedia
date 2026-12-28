'use strict';
// Read-only functions the assistant may call. The model never touches SQL or files directly.
const sales = require('../sales/sales');
const marketing = require('../marketing/performance');
const social = require('../social/analytics');
const inventory = require('../forecasting/inventory');
const fc = require('../forecasting/forecast');
const settings = require('../storage/settings');
const db = require('../../models/db');
const { detect } = require('../analytics/anomalies');
const { resolveRange } = require('../analytics/range');
const { fold } = require('../../utils');

const period = { from: { type: 'string', description: 'Start date YYYY-MM-DD' }, to: { type: 'string', description: 'End date YYYY-MM-DD' } };
const def = (name, description, properties = {}, required = []) => ({ name, description, parameters: { type: 'object', properties, required } });
const DEFS = [
  def('sales_summary', 'Revenue, units and growth versus the preceding period of equal length', period),
  def('sales_breakdown', 'Sales grouped by a dimension, with growth versus the preceding period', { ...period, dimension: { type: 'string', enum: ['product', 'category', 'brand', 'branch'] }, sort: { type: 'string', enum: ['revenue', 'growth_desc', 'growth_asc'] } }, ['dimension']),
  def('sales_anomalies', 'Products with a significant decrease or increase, with related evidence', period),
  def('campaign_performance', 'Cost, attributed revenue, ROI, CTR and CPA per campaign', period),
  def('marketing_spend', 'Marketing cost per channel with change versus the preceding period', period),
  def('stock_status', 'Low, out-of-stock, slow and expiring products with suggested order quantity'),
  def('demand_forecast', 'Statistical unit forecast for one product', { product: { type: 'string', description: 'Product name or SKU' }, days: { type: 'integer' } }, ['product']),
  def('social_performance', 'Social media totals per platform, best posts, best content types and posting times', period),
];
const range = (a) => resolveRange(a.from && a.to ? { from: a.from, to: a.to } : {});
const slim = (r) => ({ name: r.name, sku: r.sku || undefined, revenue: r.revenue, previous: r.prevRevenue, units: r.units, previousUnits: r.prevUnits, growthPct: r.growth, sharePct: r.share });

function findProduct(q) {
  const s = fold(q);
  const list = db.all('SELECT id,name,sku FROM products WHERE is_demo=?', settings.isDemo());
  return list.find((p) => fold(p.sku) === s || fold(p.name) === s) || list.find((p) => fold(p.name).includes(s) || s.includes(fold(p.name)));
}

function makeRunner(t) {
  const wrap = (r, data) => ({ dataSource: settings.isDemo() ? 'DEMO sample data, not real company figures' : 'imported company data', period: r && `${r.from} to ${r.to}`, previousPeriod: r && `${r.prevFrom} to ${r.prevTo}`, currency: settings.load().currency, ...data });
  return async (name, a = {}) => {
    switch (name) {
      case 'sales_summary': { const r = range(a); const c = sales.compare(r); return wrap(r, { ...c, dataCoverage: sales.coverage() }); }
      case 'sales_breakdown': {
        const r = range(a);
        const dim = ['product', 'category', 'brand', 'branch'].includes(a.dimension) ? a.dimension : 'product';
        let rows = sales.breakdown(dim, r).map(slim);
        if (a.sort === 'growth_desc') rows = rows.filter((x) => x.growthPct !== null).sort((x, y) => y.growthPct - x.growthPct);
        if (a.sort === 'growth_asc') rows = rows.filter((x) => x.growthPct !== null).sort((x, y) => x.growthPct - y.growthPct);
        return wrap(r, { rows: rows.slice(0, 15) });
      }
      case 'sales_anomalies': {
        const r = range(a); const d = detect(r, t);
        return wrap(r, { note: 'Hypotheses are possible explanations, not proven causes', reason: d.reason, decreases: d.drops.slice(0, 8).map((x) => ({ ...slim(x), unitChangePct: x.unitGrowth, evidence: x.evidence })), increases: d.spikes.slice(0, 8).map((x) => ({ ...slim(x), unitChangePct: x.unitGrowth })) });
      }
      case 'campaign_performance': { const r = range(a); return wrap(r, { roiFormula: '(attributed revenue - cost) / cost', campaigns: marketing.campaigns(r.from, r.to) }); }
      case 'marketing_spend': { const r = range(a); return wrap(r, { channels: marketing.spendByChannel(r), totals: marketing.totals(r.from, r.to) }); }
      case 'stock_status': return wrap(null, { products: inventory.overview().filter((x) => x.status !== 'ok' || x.movement === 'slow').map((x) => ({ name: x.name, stock: x.stock, minimum: x.min_stock, unitsPerDay: x.speed, daysOfCover: x.cover, status: x.status, movement: x.movement, suggestedOrder: x.suggested, confidence: x.confidence })), expiring: inventory.expiring().slice(0, 15) });
      case 'demand_forecast': {
        const p = findProduct(a.product || '');
        if (!p) return { error: 'Product not found' };
        const f = await fc.forecast({ product: p.id, horizon: a.days || 30 });
        return wrap(null, { product: p.name, method: f.method, days: f.points.length, expectedUnits: f.total, errorPct: f.wape, confidence: f.confidence, historyDays: f.historyDays });
      }
      case 'social_performance': { const r = range(a); const x = social.analyse(r); const brief = (p) => ({ platform: p.platform, date: p.published_at, type: p.type, text: (p.content || '').slice(0, 100), engagementRate: p.engagementRate }); return wrap(r, { ...social.compare(r), platforms: social.byPlatform(r.from, r.to), types: x.types, times: x.times, best: x.best.map(brief), weak: x.weak.map(brief) }); }
      default: return { error: 'Unknown tool' };
    }
  };
}
module.exports = { DEFS, makeRunner, findProduct };
