'use strict';
const fs = require('fs');
const paths = require('../../config/paths');
const secrets = require('../storage/secrets');
const { writeFileAtomic, AppError } = require('../../utils');

const OPENAI_LIKE = './providers/openai-compatible';
// Adding a provider = one entry here (plus an adapter file when it does not speak the OpenAI protocol).
const CATALOG = {
  ollama: { label: 'Ollama (local)', adapter: './providers/ollama', keyless: true, endpoint: 'http://127.0.0.1:11434', model: 'llama3.2', embedModel: 'nomic-embed-text', imageModel: '', local: true, docs: 'https://ollama.com/download' },
  openai: { label: 'OpenAI', adapter: OPENAI_LIKE, env: 'OPENAI_API_KEY', endpoint: 'https://api.openai.com/v1', model: 'gpt-4.1-mini', embedModel: 'text-embedding-3-small', imageModel: 'gpt-image-1', docs: 'https://platform.openai.com/api-keys' },
  gemini: { label: 'Google Gemini', adapter: './providers/gemini', env: 'GEMINI_API_KEY', endpoint: 'https://generativelanguage.googleapis.com/v1beta', model: 'gemini-2.5-flash', embedModel: 'gemini-embedding-001', imageModel: 'gemini-2.5-flash-image', docs: 'https://aistudio.google.com/apikey' },
  groq: { label: 'Groq', adapter: OPENAI_LIKE, env: 'GROQ_API_KEY', endpoint: 'https://api.groq.com/openai/v1', model: 'llama-3.3-70b-versatile', embedModel: '', imageModel: '', docs: 'https://console.groq.com/keys' },
  huggingface: { label: 'Hugging Face', adapter: OPENAI_LIKE, env: 'HUGGINGFACE_API_KEY', endpoint: 'https://router.huggingface.co/v1', model: 'meta-llama/Llama-3.1-8B-Instruct', embedModel: '', imageModel: 'black-forest-labs/FLUX.1-schnell', docs: 'https://huggingface.co/settings/tokens' },
  custom: { label: 'Custom (OpenAI-compatible)', adapter: OPENAI_LIKE, env: 'CUSTOM_API_KEY', keyless: true, endpoint: '', model: '', embedModel: '', imageModel: '', docs: '' },
};
const TASKS = {
  chat: 'AI Assistant', content: 'Marketing content', analysis: 'Business analysis', support: 'Customer support', classification: 'Classification', embeddings: 'Embeddings', image: 'Image generation',
};

const file = () => paths.resolve('config', 'ai-providers.json');
function read() {
  let saved = {};
  try { saved = JSON.parse(fs.readFileSync(file(), 'utf8')); } catch { /* first launch or damaged file: defaults */ }
  const providers = {};
  for (const [id, c] of Object.entries(CATALOG)) {
    providers[id] = { enabled: false, endpoint: c.endpoint, model: c.model, embedModel: c.embedModel, imageModel: c.imageModel, temperature: 0.7, maxTokens: 1500, priceIn: null, priceOut: null, lastTest: null, ...(saved.providers?.[id] || {}) };
  }
  return { default: saved.default || null, fallback: saved.fallback || [], tasks: saved.tasks || {}, providers };
}
const write = (cfg) => writeFileAtomic(file(), JSON.stringify(cfg, null, 2));

const apiKey = (id) => secrets.get(`ai.${id}`) || (CATALOG[id].env && process.env[CATALOG[id].env]) || null;
const usable = (id, cfg = read()) => {
  const p = cfg.providers[id];
  return !!(p && p.enabled && p.endpoint && p.model && (CATALOG[id].keyless || apiKey(id)));
};
function statusOf(id, cfg = read()) {
  const p = cfg.providers[id];
  if (!CATALOG[id].keyless && !apiKey(id)) return 'missing_key';
  if (!p.endpoint || !p.model) return 'incomplete';
  if (!p.enabled) return 'disabled';
  if (!p.lastTest) return 'untested';
  return p.lastTest.ok ? 'connected' : 'error';
}

/** Provider list that is safe to send to the browser: keys are reduced to a boolean. */
function publicConfig() {
  const cfg = read();
  return {
    default: cfg.default, fallback: cfg.fallback, tasks: cfg.tasks, taskLabels: TASKS,
    providers: Object.entries(CATALOG).map(([id, c]) => ({
      id, label: c.label, docs: c.docs, local: !!c.local, keyless: !!c.keyless, ...cfg.providers[id],
      hasKey: !!apiKey(id), keySource: secrets.has(`ai.${id}`) ? 'saved' : (c.env && process.env[c.env] ? 'env' : null), status: statusOf(id, cfg),
    })),
  };
}

function saveProvider(id, patch, key) {
  if (!CATALOG[id]) throw new AppError('Unknown provider', 404);
  const cfg = read();
  cfg.providers[id] = { ...cfg.providers[id], ...patch, lastTest: null };
  if (key) secrets.set(`ai.${id}`, key);
  if (!cfg.default && cfg.providers[id].enabled) cfg.default = id;
  if (cfg.default === id && !cfg.providers[id].enabled) cfg.default = Object.keys(CATALOG).find((x) => cfg.providers[x].enabled) || null;
  write(cfg);
}
function saveRouting({ default: def, fallback, tasks }) {
  const cfg = read();
  const known = (x) => !x || CATALOG[x];
  if (!known(def) || !(fallback || []).every(known)) throw new AppError('Unknown provider');
  cfg.default = def || null;
  cfg.fallback = [...new Set(fallback || [])];
  cfg.tasks = {};
  for (const t of Object.keys(TASKS)) {
    const r = tasks?.[t];
    if (r?.provider && CATALOG[r.provider]) cfg.tasks[t] = { provider: r.provider, model: String(r.model || '').slice(0, 200) };
  }
  write(cfg);
}
function setTest(id, result) { const cfg = read(); cfg.providers[id].lastTest = result; write(cfg); }

/** Ordered provider attempts for a task: task override, default, then fallbacks. */
function chain(task) {
  const cfg = read();
  const list = [];
  const t = cfg.tasks[task];
  if (t) list.push({ id: t.provider, model: t.model });
  for (const id of [cfg.default, ...cfg.fallback]) if (id && !list.some((x) => x.id === id)) list.push({ id });
  return list.filter((x) => usable(x.id, cfg)).map((x) => context(x.id, x.model, cfg));
}
function context(id, model, cfg = read()) {
  const p = cfg.providers[id];
  return { id, label: CATALOG[id].label, adapter: require(CATALOG[id].adapter), cfg: { ...p, id, endpoint: p.endpoint.replace(/\/+$/, ''), apiKey: apiKey(id) }, model: model || null };
}
function status() {
  const cfg = read();
  const active = chain('chat')[0];
  return active ? { state: statusOf(active.id, cfg), provider: active.label, model: active.model || active.cfg.model } : { state: 'none', provider: null, model: null };
}

module.exports = { CATALOG, TASKS, read, publicConfig, saveProvider, saveRouting, setTest, chain, context, usable, status, apiKey };
