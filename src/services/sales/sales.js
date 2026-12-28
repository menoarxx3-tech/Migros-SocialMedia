'use strict';
const db = require('../../models/db');
const settings = require('../storage/settings');
const { round, pct, isoDate, addDays } = require('../../utils');

/** WHERE clause shared by all sales queries. Demo and live rows are never mixed. */
function where(from, to, f = {}) {
  const c = ['s.is_demo = ?', 's.date BETWEEN ? AND ?'];
  const p = [settings.isDemo(), from, to];
  if (f.product) { c.push('s.product_id = ?'); p.push(Number(f.product)); }
  if (f.brand) { c.push('p.brand = ?'); p.push(f.brand); }
  if (f.category) { c.push('p.category = ?'); p.push(f.category); }
  if (f.branch) { c.push('s.branch_id = ?'); p.push(Number(f.branch)); }
  return { sql: `FROM sales s JOIN products p ON p.id = s.product_id LEFT JOIN branches b ON b.id = s.branch_id WHERE ${c.join(' AND ')}`, p };
}

function coverage() {
  const r = db.get('SELECT MIN(date) first, MAX(date) last, COUNT(*) n FROM sales WHERE is_demo = ?', settings.isDemo());
  return { first: r.first, last: r.last, rows: r.n };
}

function totals(from, to, f) {
  const w = where(from, to, f);
  const r = db.get(`SELECT IFNULL(SUM(s.revenue),0) revenue, IFNULL(SUM(s.quantity),0) units, COUNT(*) n,
    SUM(CASE WHEN p.cost IS NOT NULL THEN s.revenue - s.quantity * p.cost END) margin, COUNT(p.cost) costed ${w.sql}`, w.p);
  return { revenue: round(r.revenue), units: round(r.units), rows: r.n, margin: r.n && r.costed === r.n ? round(r.margin) : null };
}

/** Current vs previous period. Growth is null when history does not cover the previous period. */
function compare(range, f) {
  const now = totals(range.from, range.to, f);
  const before = totals(range.prevFrom, range.prevTo, f);
  const cov = coverage();
  const comparable = !!cov.first && cov.first <= range.prevFrom;
  return { now, before, comparable, growth: comparable ? pct(now.revenue, before.revenue) : null, unitGrowth: comparable ? pct(now.units, before.units) : null };
}

const series = (from, to, f) => { const w = where(from, to, f); return db.all(`SELECT s.date, SUM(s.revenue) revenue, SUM(s.quantity) units ${w.sql} GROUP BY s.date ORDER BY s.date`, w.p); };
function monthly(months = 12, f) {
  const d = new Date();
  const from = isoDate(new Date(d.getFullYear(), d.getMonth() - months + 1, 1));
  const w = where(from, isoDate(), f);
  return db.all(`SELECT substr(s.date,1,7) month, SUM(s.revenue) revenue, SUM(s.quantity) units ${w.sql} GROUP BY 1 ORDER BY 1`, w.p);
}

const GROUPS = { category: "IFNULL(p.category,'–')", brand: "IFNULL(p.brand,'–')", branch: "IFNULL(b.name,'–')", product: 's.product_id' };
/** Grouped totals with change versus the previous period. */
function breakdown(dim, range, f) {
  const g = GROUPS[dim];
  const cur = where(range.from, range.to, f);
  const prev = where(range.prevFrom, range.prevTo, f);
  const q = (w) => db.all(`SELECT ${g} k, ${dim === 'product' ? 'p.name' : g} name, ${dim === 'product' ? 'p.sku' : 'NULL'} sku, MAX(p.brand) brand, MAX(p.category) category, SUM(s.revenue) revenue, SUM(s.quantity) units ${w.sql} GROUP BY 1`, w.p);
  const before = new Map(q(prev).map((r) => [r.k, r]));
  const cov = coverage();
  const comparable = !!cov.first && cov.first <= range.prevFrom;
  const rows = q(cur);
  const seen = new Set(rows.map((r) => r.k));
  // Items that sold before but not at all now matter most, so keep them with zero sales.
  for (const [k, r] of before) if (!seen.has(k)) rows.push({ ...r, revenue: 0, units: 0 });
  const total = rows.reduce((a, r) => a + r.revenue, 0);
  return rows.map((r) => {
    const b = before.get(r.k) || { revenue: 0, units: 0 };
    return {
      id: r.k, name: r.name, sku: r.sku, brand: r.brand, category: r.category, revenue: round(r.revenue), units: round(r.units), prevRevenue: round(b.revenue), prevUnits: round(b.units),
      growth: comparable ? pct(r.revenue, b.revenue) : null, unitGrowth: comparable ? pct(r.units, b.units) : null, share: total ? round((r.revenue / total) * 100, 1) : 0, avgPrice: r.units ? round(r.revenue / r.units) : null,
    };
  }).sort((a, b) => b.revenue - a.revenue).map((r, i) => ({ rank: i + 1, ...r }));
}

/** Biggest risers and fallers among products with meaningful volume. */
function movers(range, f, limit = 5) {
  const min = settings.load().alerts.minUnits;
  const list = breakdown('product', range, f).filter((r) => r.growth !== null && r.prevUnits + r.units >= min && r.prevUnits > 0);
  return {
    up: list.filter((r) => r.growth > 0).sort((a, b) => b.growth - a.growth).slice(0, limit),
    down: list.filter((r) => r.growth < 0).sort((a, b) => a.growth - b.growth).slice(0, limit),
  };
}

function filterOptions() {
  const d = settings.isDemo();
  const col = (c) => db.all(`SELECT DISTINCT ${c} v FROM products WHERE is_demo=? AND ${c} IS NOT NULL ORDER BY 1`, d).map((r) => r.v);
  return {
    products: db.all('SELECT id, name, sku FROM products WHERE is_demo=? ORDER BY name', d), brands: col('brand'), categories: col('category'),
    branches: db.all('SELECT id, name FROM branches WHERE is_demo=? ORDER BY name', d),
  };
}

const monthTotals = (f) => {
  const today = isoDate();
  const first = `${today.slice(0, 8)}01`;
  const day = Number(today.slice(8));
  const prevFirst = `${addDays(first, -1).slice(0, 8)}01`;
  const prevEnd = [addDays(prevFirst, day - 1), addDays(first, -1)].sort()[0];
  const now = totals(first, today, f); const before = totals(prevFirst, prevEnd, f);
  const cov = coverage();
  return { revenue: now.revenue, before: before.revenue, growth: cov.first && cov.first <= prevFirst ? pct(now.revenue, before.revenue) : null };
};

module.exports = { coverage, totals, compare, series, monthly, breakdown, movers, filterOptions, monthTotals };
