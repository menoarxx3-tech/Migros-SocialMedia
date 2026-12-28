'use strict';
const db = require('../../models/db');
const settings = require('../storage/settings');
const { statistical, history, confidence } = require('./forecast');
const { isoDate, addDays, dayDiff, round, sum } = require('../../utils');

/**
 * Stock position per product. Speed = average daily units over the last 30 days of data.
 * Suggested order = expected demand over lead time + review period, plus safety stock, minus usable stock.
 */
function overview() {
  const demo = settings.isDemo(); const cfg = settings.load();
  const today = isoDate();
  const last = db.get('SELECT MAX(date) d FROM sales WHERE is_demo=?', demo).d;
  const from = last ? addDays(last, -29) : today;
  const speed = new Map(db.all('SELECT product_id id, SUM(quantity)/30.0 v FROM sales WHERE is_demo=? AND date BETWEEN ? AND ? GROUP BY product_id', [demo, from, last || today]).map((r) => [r.id, r.v]));
  const rows = db.all(`SELECT p.id, p.sku, p.name, p.brand, p.category, p.cost, SUM(CASE WHEN i.expiry_date IS NULL OR i.expiry_date >= ? THEN i.quantity ELSE 0 END) stock, SUM(CASE WHEN i.expiry_date < ? THEN i.quantity ELSE 0 END) expired,
      SUM(i.min_stock) min_stock, MAX(i.lead_time_days) lead, MIN(CASE WHEN i.quantity>0 THEN i.expiry_date END) expiry, MAX(i.updated_at) updated_at
      FROM inventory i JOIN products p ON p.id=i.product_id WHERE i.is_demo=? GROUP BY p.id ORDER BY p.name`, [today, today, demo]);
  const speeds = rows.map((r) => speed.get(r.id) || 0).filter(Boolean).sort((a, b) => a - b);
  const q = (x) => speeds[Math.floor(x * (speeds.length - 1))] || 0;
  const fast = q(0.75); const slow = q(0.25);
  return rows.map((r) => {
    const v = speed.get(r.id) || 0;
    const lead = r.lead ?? cfg.forecast.defaultLeadDays;
    const cover = v ? r.stock / v : null;
    let status = 'ok';
    if (r.stock <= 0) status = 'out';
    else if ((r.min_stock !== null && r.stock < r.min_stock) || (cover !== null && cover < lead)) status = 'low';
    else if (cover !== null && cover > 120) status = 'over';
    let suggested = null; let conf = null;
    if (v > 0) {
      const { y } = history({ product: r.id }, 120);
      if (y.length >= 14) {
        const horizon = lead + cfg.forecast.reviewDays;
        const f = statistical(y, horizon);
        const safety = cfg.forecast.serviceZ * f.sd * Math.sqrt(horizon);
        suggested = Math.max(0, Math.ceil(sum(f.values) + safety - r.stock));
        conf = confidence(f.wape, y.length);
      }
    }
    return { ...r, stock: round(r.stock), expired: round(r.expired), speed: round(v, 1), cover: round(cover, 0), lead, status, movement: !v ? 'none' : v >= fast ? 'fast' : v <= slow ? 'slow' : 'normal', suggested, confidence: conf, value: r.cost !== null ? round(r.stock * r.cost) : null };
  });
}
function expiring(days = settings.load().alerts.expiryDays) {
  const today = isoDate();
  return db.all(`SELECT i.id, p.id product_id, p.name, p.sku, b.name branch, i.quantity, i.expiry_date FROM inventory i JOIN products p ON p.id=i.product_id LEFT JOIN branches b ON b.id=i.branch_id
    WHERE i.is_demo=? AND i.quantity>0 AND i.expiry_date IS NOT NULL AND i.expiry_date<=? ORDER BY i.expiry_date`, [settings.isDemo(), addDays(today, days)]).map((r) => ({ ...r, daysLeft: dayDiff(today, r.expiry_date) }));
}
const lowStock = () => overview().filter((r) => ['low', 'out'].includes(r.status));

module.exports = { overview, expiring, lowStock };
