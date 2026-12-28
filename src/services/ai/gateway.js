'use strict';
// Single door for every AI request: routing, fallback, usage and cost tracking.
const db = require('../../models/db');
const registry = require('./registry');
const logger = require('../../utils/logger');
const { AppError, isoDateTime, parseJson } = require('../../utils');

const notConfigured = (message = 'This action needs an AI provider. Connect one in AI Models & API.') => new AppError(message, 409, 'AI_NOT_CONFIGURED');

function track(ctx, model, task, usage, ms, error) {
  const { priceIn, priceOut } = ctx.cfg;
  const known = usage?.in !== null && usage?.in !== undefined && priceIn !== null && priceOut !== null;
  const cost = known ? (usage.in * priceIn + (usage.out || 0) * priceOut) / 1e6 : null;
  db.insert('ai_usage', { provider: ctx.id, model, task, tokens_in: usage?.in ?? null, tokens_out: usage?.out ?? null, cost, ok: error ? 0 : 1, error: error ? String(error).slice(0, 500) : null, ms });
}

async function attempt(task, field, call, candidates) {
  const errors = [];
  for (const ctx of candidates) {
    const model = ctx.model || ctx.cfg[field];
    if (!model) continue;
    const t0 = Date.now();
    try {
      const r = await call(ctx, model);
      track(ctx, model, task, r.usage, Date.now() - t0);
      return { ...r, provider: ctx.id, providerLabel: ctx.label, model, ctx };
    } catch (e) {
      track(ctx, model, task, null, Date.now() - t0, e.message);
      logger.warn(`AI ${ctx.id}/${model} failed for ${task}`, { error: e.message });
      errors.push(`${ctx.label}: ${e.message}`);
      if (!(e instanceof AppError)) throw e;
    }
  }
  if (!errors.length) throw notConfigured();
  throw new AppError(errors.join(' | '), 502, 'AI_PROVIDER');
}

/** Chat completion. When `tools` + `runTool` are given, tool calls are executed on the server and fed back. */
async function chat({ task = 'chat', messages, json = false, maxTokens, temperature, tools, runTool }) {
  const used = [];
  const result = await attempt(task, 'model', async (ctx, model) => {
    used.length = 0;
    const opts = { model, json, maxTokens: maxTokens || ctx.cfg.maxTokens, temperature: temperature ?? ctx.cfg.temperature };
    const history = [...messages];
    const usage = { in: null, out: null };
    const add = (u) => { for (const k of ['in', 'out']) if (u[k] !== null) usage[k] = (usage[k] || 0) + u[k]; };
    for (let step = 0; step < 6; step += 1) {
      const r = await ctx.adapter.chat(ctx.cfg, { ...opts, messages: history, tools: step < 5 ? tools : undefined });
      add(r.usage);
      if (!r.toolCalls.length || !runTool) return { text: r.text.trim(), usage };
      history.push(r.raw);
      for (const c of r.toolCalls) {
        const args = typeof c.args === 'string' ? parseJson(c.args, {}) : c.args || {};
        let out;
        try { out = await runTool(c.name, args); } catch (e) { out = { error: e.message }; }
        used.push({ name: c.name, args });
        history.push(ctx.adapter.toolResult(c, JSON.stringify(out).slice(0, 24000)));
      }
    }
    return { text: '', usage };
  }, registry.chain(task));
  if (!result.text) throw new AppError('The model returned an empty answer. Try again or choose another model.', 502, 'AI_PROVIDER');
  return { text: result.text, provider: result.provider, providerLabel: result.providerLabel, model: result.model, tools: used };
}

/** Chat completion that must return JSON; tolerates code fences and surrounding prose. */
async function chatJson(opts) {
  const r = await chat({ ...opts, json: true });
  const m = r.text.match(/[[{][\s\S]*[\]}]/);
  const data = m && parseJson(m[0], null);
  if (!data) throw new AppError('The model did not return valid structured data. Try again or choose a stronger model.', 502, 'AI_PROVIDER');
  return { ...r, data };
}

async function embed(input) {
  const r = await attempt('embeddings', 'embedModel', (ctx, model) => ctx.adapter.embed(ctx.cfg, { model, input }), registry.chain('embeddings').map((c) => ({ ...c })));
  return { vectors: r.vectors, id: `${r.provider}/${r.model}` };
}
const embeddingsAvailable = () => registry.chain('embeddings').some((c) => c.model || c.cfg.embedModel);

const imageChain = () => registry.chain('image').filter((c) => c.adapter.image && (c.model || c.cfg.imageModel));
const imageAvailable = () => imageChain().length > 0;
async function image(opts) {
  const list = imageChain();
  if (!list.length) throw notConfigured('Image generation needs OpenAI, Gemini, Hugging Face or a compatible service with an image model.');
  return attempt('image', 'imageModel', (ctx, model) => ctx.adapter.image(ctx.cfg, { ...opts, model }), list);
}

async function test(id) {
  const ctx = registry.context(id);
  const cat = registry.CATALOG[id];
  if (!cat.keyless && !ctx.cfg.apiKey) throw new AppError('Add an API key first.', 409, 'AI_NOT_CONFIGURED');
  if (!ctx.cfg.endpoint || !ctx.cfg.model) throw new AppError('Endpoint and model name are required.', 422, 'VALIDATION');
  const t0 = Date.now();
  let result;
  try {
    const r = await ctx.adapter.chat(ctx.cfg, { model: ctx.cfg.model, messages: [{ role: 'user', content: 'Reply with the single word: OK' }], temperature: 0, maxTokens: 200 });
    track(ctx, ctx.cfg.model, 'test', r.usage, Date.now() - t0);
    result = { ok: true, at: isoDateTime(), ms: Date.now() - t0, message: r.text.trim().slice(0, 120) || '(empty reply)' };
  } catch (e) {
    track(ctx, ctx.cfg.model, 'test', null, Date.now() - t0, e.message);
    result = { ok: false, at: isoDateTime(), ms: Date.now() - t0, message: e.message };
  }
  registry.setTest(id, result);
  return result;
}
const listModels = (id) => { const c = registry.context(id); return c.adapter.listModels(c.cfg); };

const available = (task = 'chat') => registry.chain(task).length > 0;

module.exports = { chat, chatJson, embed, embeddingsAvailable, image, imageAvailable, test, listModels, available, notConfigured };
