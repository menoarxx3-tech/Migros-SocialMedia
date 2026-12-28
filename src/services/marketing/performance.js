'use strict';
const db = require('../../models/db');
const settings = require('../storage/settings');
const { round, pct, ratio } = require('../../utils');

const derive = (r) => ({
  ...r,
  ctr: r.impressions ? round((r.clicks / r.impressions) * 100) : null,
  engagementRate: r.impressions ? round((r.engagements / r.impressions) * 100) : null,
  conversionRate: r.clicks ? round((r.conversions / r.clicks) * 100) : null,
  cpc: ratio(r.cost, r.clicks), cpa: ratio(r.cost, r.conversions),
  roi: r.cost ? round(((r.revenue - r.cost) / r.cost) * 100, 1) : null,
});
const SUMS = ['impressions', 'clicks', 'engagements', 'conversions', 'cost', 'revenue'].map((c) => `IFNULL(SUM(r.${c}),0) ${c}`).join(', ');

/** Campaign results grouped by campaign in a date range. ROI = (attributed revenue - cost) / cost. */
const campaigns = (from, to) => db.all(`SELECT c.id, c.name, c.brand, c.product, c.status, c.budget, ${SUMS} FROM campaign_results r JOIN campaigns c ON c.id = r.campaign_id
  WHERE r.is_demo=? AND r.date BETWEEN ? AND ? GROUP BY c.id`, [settings.isDemo(), from, to]).map(derive).sort((a, b) => (b.roi ?? -1e9) - (a.roi ?? -1e9));

const campaignTotals = (id) => derive(db.get(`SELECT ${SUMS}, COUNT(*) n FROM campaign_results r WHERE campaign_id=?`, id));
const variants = (id) => db.all(`SELECT r.variant, ${SUMS} FROM campaign_results r WHERE campaign_id=? AND variant<>'' GROUP BY r.variant ORDER BY r.variant`, id).map(derive);
const daily = (id) => db.all('SELECT date, SUM(cost) cost, SUM(revenue) revenue, SUM(clicks) clicks FROM campaign_results WHERE campaign_id=? GROUP BY date ORDER BY date', id);

function totals(from, to) {
  const d = settings.isDemo();
  const c = derive(db.get(`SELECT ${SUMS} FROM campaign_results r WHERE is_demo=? AND date BETWEEN ? AND ?`, [d, from, to]));
  const other = db.get('SELECT IFNULL(SUM(amount),0) a FROM marketing_spend WHERE is_demo=? AND date BETWEEN ? AND ?', [d, from, to]).a;
  return { ...c, otherSpend: round(other), spend: round(c.cost + other) };
}
function spendByChannel(range) {
  const q = (from, to) => db.all(`SELECT channel, SUM(a) amount FROM (
      SELECT channel, amount a FROM marketing_spend WHERE is_demo=?1 AND date BETWEEN ?2 AND ?3
      UNION ALL SELECT IFNULL(channel,'–'), cost FROM campaign_results WHERE is_demo=?1 AND date BETWEEN ?2 AND ?3) GROUP BY channel ORDER BY amount DESC`, [settings.isDemo(), from, to]);
  const before = new Map(q(range.prevFrom, range.prevTo).map((r) => [r.channel, r.amount]));
  return q(range.from, range.to).filter((r) => r.amount).map((r) => ({ channel: r.channel, amount: round(r.amount), before: round(before.get(r.channel) || 0), growth: pct(r.amount, before.get(r.channel)) }));
}
const series = (from, to) => db.all(`SELECT date, SUM(cost) cost, SUM(revenue) revenue, SUM(clicks) clicks FROM campaign_results WHERE is_demo=? AND date BETWEEN ? AND ? GROUP BY date ORDER BY date`, [settings.isDemo(), from, to]);

// ---------- A/B testing ----------
const MIN_IMPRESSIONS = 1000;
const MIN_EVENTS = 25;
function normCdf(z) { // Abramowitz-Stegun 7.1.26
  const x = Math.abs(z) / Math.SQRT2; const t = 1 / (1 + 0.3275911 * x);
  const erf = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return z >= 0 ? (1 + erf) / 2 : (1 - erf) / 2;
}
function twoProportion(x1, n1, x2, n2) {
  const p = (x1 + x2) / (n1 + n2);
  const se = Math.sqrt(p * (1 - p) * (1 / n1 + 1 / n2));
  if (!se) return 1;
  return 2 * (1 - normCdf(Math.abs((x1 / n1 - x2 / n2) / se)));
}
/** Pairwise two-proportion z-tests with Bonferroni correction. Refuses a verdict on small samples. */
function abTest(rows) {
  const metric = (key, x, n) => {
    const v = rows.filter((r) => r[n] > 0);
    if (v.length < 2) return { metric: key, verdict: 'no_data' };
    const best = [...v].sort((a, b) => b[x] / b[n] - a[x] / a[n])[0];
    if (v.some((r) => r[n] < (n === 'impressions' ? MIN_IMPRESSIONS : 100) || r[x] < MIN_EVENTS)) return { metric: key, verdict: 'insufficient', leader: best.variant };
    const pairs = (v.length * (v.length - 1)) / 2;
    const others = v.filter((r) => r !== best).map((r) => ({ versus: r.variant, p: Math.min(1, twoProportion(best[x], best[n], r[x], r[n]) * pairs) }));
    const worst = Math.max(...others.map((o) => o.p));
    return { metric: key, verdict: worst < 0.05 ? 'significant' : 'not_significant', leader: best.variant, p: round(worst, 4), others };
  };
  return [metric('CTR', 'clicks', 'impressions'), metric('Conversion rate', 'conversions', 'clicks')];
}

module.exports = { campaigns, campaignTotals, variants, daily, totals, spendByChannel, series, abTest, derive, twoProportion };
