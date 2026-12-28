'use strict';
const db = require('../../models/db');
const settings = require('../storage/settings');
const sales = require('../sales/sales');
const { round, mean, stdev, pct, addDays, eachDay } = require('../../utils');

/** Is the change bigger than normal day-to-day noise? Welch t-like score on daily units. */
function score(product, range) {
  const m = new Map(sales.series(range.prevFrom, range.to, { product }).map((r) => [r.date, r.units]));
  const a = eachDay(range.prevFrom, range.prevTo).map((d) => m.get(d) || 0);
  const b = eachDay(range.from, range.to).map((d) => m.get(d) || 0);
  const se = Math.sqrt(stdev(a) ** 2 / a.length + stdev(b) ** 2 / b.length);
  return { t: se ? (mean(b) - mean(a)) / se : (mean(b) === mean(a) ? 0 : -99), zeroDays: b.filter((x) => !x).length };
}

/** Collects data related to a decrease. Every hypothesis is tied to a number; none is presented as proven cause. */
function evidence(row, range, t) {
  const out = [];
  const add = (type, fact, hypothesis, action) => out.push({ type, fact, hypothesis, action });
  const demo = settings.isDemo();
  const stock = db.get('SELECT SUM(quantity) q, SUM(min_stock) m, COUNT(*) n FROM inventory WHERE is_demo=? AND product_id=?', [demo, row.id]);
  if (stock.n && stock.q <= 0) add('stock', t('Current stock is 0.'), t('The product may be unavailable to customers.'), t('Check replenishment with the supplier and shelf availability.'));
  else if (stock.n && stock.m && stock.q < stock.m) add('stock', t('Stock is {q}, below the minimum of {m}.', { q: t.num(stock.q), m: t.num(stock.m) }), t('Some branches may have run out of stock.'), t('Check stock per branch and replenish.'));

  const before = row.prevUnits ? row.prevRevenue / row.prevUnits : null;
  const change = row.avgPrice && before ? pct(row.avgPrice, before) : null;
  if (change !== null && Math.abs(change) >= 3) {
    add('price', t('Average selling price changed {p} (from {a} to {b}).', { p: t.pct(change), a: t.money(before, 2), b: t.money(row.avgPrice, 2) }),
      change > 0 ? t('Customers may be reacting to the higher price.') : t('A lower price reduces revenue unless volume grows.'), change > 0 ? t('Review the price against competitors or test a promotion.') : t('Review whether the discount is still worthwhile.'));
  }
  const f = { product: row.id };
  const branches = sales.breakdown('branch', range, f);
  const lost = branches.filter((b) => b.units < b.prevUnits).sort((a, b) => (a.units - a.prevUnits) - (b.units - b.prevUnits));
  const total = lost.reduce((s, b) => s + b.prevUnits - b.units, 0);
  if (branches.length > 1 && lost.length && total) {
    const share = ((lost[0].prevUnits - lost[0].units) / total) * 100;
    if (share >= 50) add('branch', t('{b} accounts for {p}% of the lost units.', { b: lost[0].name, p: round(share, 0) }), t('The problem may be local to one branch.'), t('Ask the branch about placement, stock and local competition.'));
  }
  const cat = sales.breakdown('category', range).find((c) => c.name === row.category);
  if (cat?.unitGrowth !== null && cat?.unitGrowth <= -10) add('category', t('The whole category "{c}" changed {p}.', { c: row.category, p: t.pct(cat.unitGrowth) }), t('Demand may be falling for the whole category or season.'), t('Compare with the same season last year before changing the product.'));
  const ended = db.get('SELECT name, end_date FROM campaigns WHERE is_demo=? AND product=? AND end_date BETWEEN ? AND ? ORDER BY end_date DESC', [demo, row.name, addDays(range.prevFrom, 3), range.to]);
  if (ended) add('campaign', t('Campaign "{c}" ended on {d}.', { c: ended.name, d: t.date(ended.end_date) }), t('Earlier sales may have been lifted by the campaign.'), t('Compare with sales before the campaign started.'));
  const comp = db.get(`SELECT c.name, cp.price, cp.promo, cp.date FROM competitor_prices cp JOIN competitors c ON c.id=cp.competitor_id WHERE cp.is_demo=? AND cp.product_id=? AND cp.date>=? ORDER BY cp.price LIMIT 1`, [demo, row.id, range.prevFrom]);
  if (comp && row.avgPrice && comp.price < row.avgPrice * 0.97) add('competitor', t('{c} sold it for {p} on {d}.', { c: comp.name, p: t.money(comp.price, 2), d: t.date(comp.date) }), t('Customers may be buying from a cheaper competitor.'), t('Consider a price match or a bundle offer.'));
  return out;
}

/** Significant decreases (and increases) per product versus the preceding period. */
function detect(range, t, f = {}) {
  const { dropPct, minUnits } = settings.load().alerts;
  if (range.days < 7) return { drops: [], spikes: [], reason: 'short' };
  const cov = sales.coverage();
  if (!cov.first) return { drops: [], spikes: [], reason: 'empty' };
  if (cov.first > range.prevFrom) return { drops: [], spikes: [], reason: 'history' };
  const rows = sales.breakdown('product', range, f).filter((r) => r.prevUnits >= minUnits && r.unitGrowth !== null);
  const mark = (r) => { const s = score(r.id, range); return { ...r, t: round(s.t, 1), zeroDays: s.zeroDays, lostRevenue: round(r.prevRevenue - r.revenue) }; };
  const drops = rows.filter((r) => r.unitGrowth <= -dropPct).map(mark).filter((r) => r.t <= -2)
    .map((r) => {
      const ev = evidence(r, range, t);
      return { ...r, severity: r.unitGrowth <= -50 ? 'critical' : 'warning', evidence: ev, actions: ev.length ? ev.map((e) => e.action) : [t('No related change was found in the available data. Check placement, quality and delivery with the branches.')] };
    }).sort((a, b) => b.lostRevenue - a.lostRevenue);
  const spikes = rows.filter((r) => r.unitGrowth >= dropPct).map(mark).filter((r) => r.t >= 2).sort((a, b) => b.unitGrowth - a.unitGrowth);
  return { drops, spikes, reason: null };
}
module.exports = { detect };
