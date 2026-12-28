'use strict';
const { request } = require('./http');

async function chat(cfg, { model, messages, temperature, maxTokens, json, tools }) {
  const body = { model, messages, stream: false, options: { temperature, num_predict: maxTokens } };
  if (json) body.format = 'json';
  if (tools?.length) body.tools = tools.map((t) => ({ type: 'function', function: t }));
  const { data } = await request({ method: 'post', url: `${cfg.endpoint}/api/chat`, data: body, timeout: 300000 });
  return {
    text: data.message?.content || '',
    toolCalls: (data.message?.tool_calls || []).map((c, i) => ({ id: `call_${i}`, name: c.function.name, args: c.function.arguments })),
    raw: data.message,
    usage: { in: data.prompt_eval_count ?? null, out: data.eval_count ?? null },
  };
}
const toolResult = (call, content) => ({ role: 'tool', tool_name: call.name, content });
async function listModels(cfg) {
  const { data } = await request({ url: `${cfg.endpoint}/api/tags`, timeout: 8000 });
  return (data.models || []).map((m) => m.name).sort();
}
async function embed(cfg, { model, input }) {
  const { data } = await request({ method: 'post', url: `${cfg.endpoint}/api/embed`, data: { model, input } });
  return { vectors: data.embeddings, usage: { in: data.prompt_eval_count ?? null, out: 0 } };
}

module.exports = { chat, toolResult, listModels, embed };
