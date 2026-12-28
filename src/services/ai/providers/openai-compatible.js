'use strict';
// OpenAI, Groq, Hugging Face router and any OpenAI-style endpoint (LM Studio, vLLM, LocalAI, OpenRouter...).
const { request } = require('./http');
const { AppError } = require('../../../utils');

const headers = (cfg) => (cfg.apiKey ? { Authorization: `Bearer ${cfg.apiKey}` } : {});

async function chat(cfg, { model, messages, temperature, maxTokens, json, tools }) {
  const body = { model, messages, temperature };
  body[cfg.id === 'openai' ? 'max_completion_tokens' : 'max_tokens'] = maxTokens;
  if (json) body.response_format = { type: 'json_object' };
  if (tools?.length) body.tools = tools.map((t) => ({ type: 'function', function: t }));
  const send = () => request({ method: 'post', url: `${cfg.endpoint}/chat/completions`, headers: headers(cfg), data: body });
  let res;
  try { res = await send(); } catch (e) {
    // Some models accept only the default temperature or have no JSON mode: retry once without those options.
    if (e.upstream === 400 && /temperature|response_format/i.test(e.detail)) { delete body.temperature; delete body.response_format; res = await send(); } else throw e;
  }
  const m = res.data?.choices?.[0]?.message;
  if (!m) throw new AppError('The provider returned an empty answer.', 502, 'AI_PROVIDER');
  return {
    text: m.content || '',
    toolCalls: (m.tool_calls || []).map((c) => ({ id: c.id, name: c.function.name, args: c.function.arguments })),
    raw: m,
    usage: { in: res.data.usage?.prompt_tokens ?? null, out: res.data.usage?.completion_tokens ?? null },
  };
}
const toolResult = (call, content) => ({ role: 'tool', tool_call_id: call.id, content });

async function listModels(cfg) {
  const { data } = await request({ url: `${cfg.endpoint}/models`, headers: headers(cfg), timeout: 15000 });
  return (data.data || []).map((m) => m.id).sort();
}
async function embed(cfg, { model, input }) {
  const { data } = await request({ method: 'post', url: `${cfg.endpoint}/embeddings`, headers: headers(cfg), data: { model, input } });
  return { vectors: data.data.map((d) => d.embedding), usage: { in: data.usage?.prompt_tokens ?? null, out: 0 } };
}

async function image(cfg, { model, prompt, size, reference }) {
  if (cfg.id === 'huggingface') {
    const url = `${new URL(cfg.endpoint).origin}/hf-inference/models/${model}`;
    const res = await request({ method: 'post', url, headers: { ...headers(cfg), Accept: 'image/png' }, data: { inputs: prompt }, responseType: 'arraybuffer', timeout: 240000 });
    return { buffer: Buffer.from(res.data), mime: res.headers['content-type'] || 'image/png' };
  }
  let res;
  if (reference) {
    const form = new FormData();
    form.append('model', model); form.append('prompt', prompt); form.append('size', size);
    form.append('image', new Blob([reference.buffer], { type: reference.mime }), 'product.png');
    res = await request({ method: 'post', url: `${cfg.endpoint}/images/edits`, headers: headers(cfg), data: form, timeout: 240000 });
  } else {
    res = await request({ method: 'post', url: `${cfg.endpoint}/images/generations`, headers: headers(cfg), data: { model, prompt, size, n: 1 }, timeout: 240000 });
  }
  const d = res.data?.data?.[0];
  if (d?.b64_json) return { buffer: Buffer.from(d.b64_json, 'base64'), mime: 'image/png' };
  if (d?.url) { const r = await request({ url: d.url, responseType: 'arraybuffer' }); return { buffer: Buffer.from(r.data), mime: r.headers['content-type'] || 'image/png' }; }
  throw new AppError('The provider returned no image.', 502, 'AI_PROVIDER');
}

module.exports = { chat, toolResult, listModels, embed, image };
