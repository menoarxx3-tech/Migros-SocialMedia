'use strict';
const db = require('../../models/db');
const settings = require('../storage/settings');
const perf = require('./performance');
const gateway = require('../ai/gateway');
const { AppError, parseJson, dayDiff, round } = require('../../utils');

const parse = (c) => c && ({ ...c, platforms: parseJson(c.platforms, []), expected_kpis: parseJson(c.expected_kpis, {}), creatives: parseJson(c.creatives, []), strategy: parseJson(c.strategy, null) });
/** User-created campaigns are always listed; sample campaigns only in demo mode. */
const list = () => db.all('SELECT * FROM campaigns WHERE is_demo<=? ORDER BY start_date DESC, id DESC', settings.isDemo()).map(parse).map((c) => ({ ...c, actual: perf.campaignTotals(c.id) }));
function detail(id) {
  const c = parse(db.byId('campaigns', Number(id)));
  if (!c) throw new AppError('Campaign not found', 404);
  const variants = perf.variants(c.id);
  return { ...c, actual: perf.campaignTotals(c.id), variants, tests: variants.length > 1 ? perf.abTest(variants) : [], daily: perf.daily(c.id) };
}

/** Planning skeleton from simple arithmetic; used when no AI model is connected and labelled as such in the UI. */
function outline(i, t) {
  const p = i.platforms?.length ? i.platforms : ['Facebook', 'Instagram'];
  const days = i.start_date && i.end_date ? dayDiff(i.start_date, i.end_date) + 1 : null;
  const each = i.budget ? round(i.budget / p.length) : null;
  return {
    summary: t('Planning outline for {p}. Add your own message, offer and creative idea.', { p: [i.brand, i.product].filter(Boolean).join(' ') || i.name || '–' }),
    message: i.message || '', audience: i.audience || '',
    phases: [t('Teaser: introduce the product and collect reactions.'), t('Launch: main offer with paid support and in-store display.'), t('Reminder: repeat the best creative and close with a call to action.')],
    channels: p.map((x) => ({ name: x, budget: each, idea: days && each ? t('About {m} per day.', { m: t.money(each / days, 2) }) : '' })),
    tests: [t('Creative A: product photo'), t('Creative B: people using it'), t('Creative C: price or offer first')], risks: [t('Check stock before launch.')],
  };
}
async function propose(i, t) {
  if (!gateway.available('content')) return { source: 'template', engine: null, plan: outline(i, t) };
  const r = await gateway.chatJson({ task: 'content', maxTokens: 2500, messages: [
    { role: 'system', content: `You are an FMCG campaign strategist. Write in ${t.lang === 'sq' ? 'Albanian' : 'English'}. Never invent product facts, discounts or guaranteed results. Reply only with JSON: {"summary":"","message":"","audience":"","phases":["",""],"channels":[{"name":"","budget":0,"idea":""}],"tests":["Creative A ...","Creative B ...","Creative C ..."],"risks":[""]}. Channel budgets must add up to the given budget.` },
    { role: 'user', content: JSON.stringify({ ...i, currency: settings.load().currency }) }] });
  const arr = (x) => (Array.isArray(x) ? x : []);
  const d = r.data;
  return { source: 'ai', engine: `${r.providerLabel} · ${r.model}`, plan: { summary: String(d.summary || ''), message: String(d.message || ''), audience: String(d.audience || ''), phases: arr(d.phases).map(String), channels: arr(d.channels).map((c) => ({ name: String(c.name || ''), budget: Number(c.budget) || null, idea: String(c.idea || '') })), tests: arr(d.tests).map(String), risks: arr(d.risks).map(String) } };
}
module.exports = { list, detail, propose };
