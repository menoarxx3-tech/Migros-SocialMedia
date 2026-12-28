'use strict';
const { request } = require('./http');
const { AppError, parseJson } = require('../../../utils');

const headers = (cfg) => ({ 'x-goog-api-key': cfg.apiKey });
const modelPath = (m) => (m.startsWith('models/') ? m : `models/${m}`);

/** OpenAI-style messages -> Gemini contents. Raw Gemini turns pass through untouched. */
function convert(messages) {
  const system = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');
  const contents = [];
  for (const m of messages) {
    if (m.role === 'system') continue;
    if (m.parts) { contents.push(m); continue; }
    contents.push({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] });
  }
  return { contents, ...(system && { systemInstruction: { parts: [{ text: system }] } }) };
}

async function chat(cfg, { model, messages, temperature, maxTokens, json, tools }) {
  const body = { ...convert(messages), generationConfig: { temperature, maxOutputTokens: maxTokens, ...(json && { responseMimeType: 'application/json' }) } };
  if (tools?.length) {
    body.tools = [{ functionDeclarations: tools.map((t) => (Object.keys(t.parameters.properties).length ? t : { name: t.name, description: t.description })) }];
  }
  const { data } = await request({ method: 'post', url: `${cfg.endpoint}/${modelPath(model)}:generateContent`, headers: headers(cfg), data: body });
  const c = data.candidates?.[0];
  if (!c?.content?.parts) throw new AppError(`Gemini returned no content (${c?.finishReason || data.promptFeedback?.blockReason || 'unknown reason'}).`, 502, 'AI_PROVIDER');
  return {
    text: c.content.parts.filter((p) => p.text && !p.thought).map((p) => p.text).join(''),
    toolCalls: c.content.parts.filter((p) => p.functionCall).map((p, i) => ({ id: `call_${i}`, name: p.functionCall.name, args: p.functionCall.args })),
    raw: c.content,
    usage: { in: data.usageMetadata?.promptTokenCount ?? null, out: data.usageMetadata?.candidatesTokenCount ?? null },
  };
}
const toolResult = (call, content) => ({ role: 'user', parts: [{ functionResponse: { name: call.name, response: { result: parseJson(content, content) } } }] });

async function listModels(cfg) {
  const { data } = await request({ url: `${cfg.endpoint}/models?pageSize=200`, headers: headers(cfg), timeout: 15000 });
  return (data.models || []).map((m) => m.name.replace('models/', '')).sort();
}
async function embed(cfg, { model, input }) {
  const { data } = await request({ method: 'post', url: `${cfg.endpoint}/${modelPath(model)}:batchEmbedContents`, headers: headers(cfg), data: { requests: input.map((text) => ({ model: modelPath(model), content: { parts: [{ text }] } })) } });
  return { vectors: data.embeddings.map((e) => e.values), usage: { in: null, out: 0 } };
}
async function image(cfg, { model, prompt, reference }) {
  const parts = [{ text: prompt }];
  if (reference) parts.push({ inlineData: { mimeType: reference.mime, data: reference.buffer.toString('base64') } });
  const { data } = await request({ method: 'post', url: `${cfg.endpoint}/${modelPath(model)}:generateContent`, headers: headers(cfg), data: { contents: [{ role: 'user', parts }] }, timeout: 240000 });
  const p = (data.candidates?.[0]?.content?.parts || []).find((x) => x.inlineData);
  if (!p) throw new AppError('Gemini returned no image. Check that the image model name is correct.', 502, 'AI_PROVIDER');
  return { buffer: Buffer.from(p.inlineData.data, 'base64'), mime: p.inlineData.mimeType };
}

module.exports = { chat, toolResult, listModels, embed, image };
