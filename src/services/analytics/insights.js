'use strict';
const sales = require('../sales/sales');
const marketing = require('../marketing/performance');
const social = require('../social/analytics');
const inventory = require('../forecasting/inventory');
const { detect } = require('./anomalies');
const settings = require('../storage/settings');
const gateway = require('../ai/gateway');

/** Rule-based insights: every sentence is computed from stored rows, so they work without any AI provider. */
function build(range, t) {
  const g = { observations: [], anomalies: [], risks: [], opportunities: [], actions: [] };
  const add = (k, text, link) => g[k].push({ text, link });
  const cov = sales.coverage();
  if (!cov.rows) return { groups: g, empty: true };
  const c = sales.compare(range);
  if (c.now.rows) {
    add('observations', c.growth === null
      ? t('Sales reached {r}. There is not enough history to compare with the previous period.', { r: t.money(c.now.revenue) })
      : t('Sales reached {r}, {p} versus the previous {d} days ({b}).', { r: t.money(c.now.revenue), p: t.pct(c.growth), d: range.days, b: t.money(c.before.revenue) }), '/sales');
    const cat = sales.breakdown('category', range)[0];
    add('observations', t('"{c}" is the largest category with {s}% of sales.', { c: cat.name, s: t.num(cat.share, 1) }), '/sales');
    const br = sales.breakdown('branch', range).filter((b) => b.name !== '–');
    if (br.length > 1) add('observations', t('{b} leads the branches with {r} ({s}% of sales).', { b: br[0].name, r: t.money(br[0].revenue), s: t.num(br[0].share, 1) }), '/analytics');
    const weak = br.filter((b) => b.growth !== null && b.growth <= -10).sort((a, b) => a.growth - b.growth)[0];
    if (weak) add('risks', t('{b} is down {p} compared with the previous period.', { b: weak.name, p: t.pct(weak.growth) }), '/analytics');
  }
  const an = detect(range, t);
  for (const d of an.drops.slice(0, 4)) {
    add('anomalies', t('"{n}": units {p} versus the previous period ({a} → {b}).', { n: d.name, p: t.pct(d.unitGrowth), a: t.num(d.prevUnits), b: t.num(d.units) }), '/analytics#anomalies');
    add('actions', `${d.name}: ${d.actions[0]}`, '/analytics#anomalies');
  }
  const camps = marketing.campaigns(range.from, range.to).filter((x) => x.roi !== null);
  if (camps.length) {
    const b = camps[0]; const w = camps[camps.length - 1];
    if (b.roi > 0) add('opportunities', t('Campaign "{c}" returned an ROI of {r}. Consider extending it.', { c: b.name, r: t.pct(b.roi) }), `/campaigns/${b.id}`);
    if (w.roi < 0) { add('risks', t('Campaign "{c}" is losing money: ROI {r} on {m} spent.', { c: w.name, r: t.pct(w.roi), m: t.money(w.cost) }), `/campaigns/${w.id}`); add('actions', t('Review or pause campaign "{c}".', { c: w.name }), `/campaigns/${w.id}`); }
  }
  for (const s of marketing.spendByChannel(range).filter((x) => x.growth >= 25 && x.before >= 100).slice(0, 2)) add('risks', t('{c} spending rose {p} to {m}.', { c: s.channel, p: t.pct(s.growth), m: t.money(s.amount) }), '/analytics');
  for (const s of an.spikes.slice(0, 3)) add('opportunities', t('"{n}" is growing: {p} units versus the previous period.', { n: s.name, p: t.pct(s.unitGrowth) }), '/products');
  const stock = inventory.overview();
  const low = stock.filter((r) => ['low', 'out'].includes(r.status));
  if (low.length) {
    add('risks', t('{n} products are low or out of stock: {l}.', { n: low.length, l: low.slice(0, 3).map((x) => x.name).join(', ') }), '/inventory');
    const top = low.filter((x) => x.suggested).sort((a, b) => b.speed - a.speed)[0];
    if (top) add('actions', t('Order about {q} units of "{n}" (statistical estimate).', { q: t.num(top.suggested), n: top.name }), '/inventory');
  }
  const exp = inventory.expiring();
  if (exp.length) add('risks', t('{n} stock batches expire within {d} days.', { n: exp.length, d: settings.load().alerts.expiryDays }), '/inventory#expiry');
  const s = social.analyse(range);
  if (s.types.length > 1) add('opportunities', t('{a} posts get the best engagement ({r}%), ahead of {b} ({q}%).', { a: s.types[0].name, r: t.num(s.types[0].rate, 1), b: s.types[1].name, q: t.num(s.types[1].rate, 1) }), '/social');
  if (s.negative.length >= 3) add('risks', t('{n} negative comments or messages on social media in this period.', { n: s.negative.length }), '/social#inbox');
  return { groups: g, empty: false };
}

/** Optional AI narrative on top of the computed facts. The model only sees these facts. */
async function narrate(range, t) {
  const { groups } = build(range, t);
  const facts = Object.entries(groups).map(([k, v]) => `${k}:\n${v.map((x) => `- ${x.text}`).join('\n')}`).join('\n');
  const r = await gateway.chat({ task: 'analysis', temperature: 0.3, messages: [
    { role: 'system', content: `You are a senior FMCG business analyst. Answer in ${t.lang === 'sq' ? 'Albanian' : 'English'}. Use ONLY the facts given; never add numbers. Correlation is not causation: say "may". Write at most 180 words: a short summary, then 3 prioritised recommendations as a list.` },
    { role: 'user', content: `Period ${range.from} to ${range.to}. Data: ${settings.isDemo() ? 'DEMO sample data' : 'company data'}.\n${facts}` }] });
  return { text: r.text, engine: `${r.providerLabel} · ${r.model}` };
}
module.exports = { build, narrate };
