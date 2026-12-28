'use strict';
const db = require('../../models/db');
const gateway = require('../ai/gateway');
const templates = require('./templates');
const { AppError } = require('../../utils');

const KINDS = {
  facebook_post: 'Facebook post', instagram_post: 'Instagram post', tiktok_script: 'TikTok video script', reels_script: 'Instagram Reels script', product_description: 'Product description',
  promo_campaign: 'Promotional campaign', headline: 'Marketing headlines', ad_copy: 'Advertising copy', cta: 'Calls to action', hashtags: 'Hashtags', story: 'Story content', email: 'Email marketing',
  storyboard: 'Storyboard', reels_concept: 'Reels concept', tiktok_ideas: 'TikTok ideas', video_plan: 'Promotional video plan', captions: 'Video captions', voiceover: 'Voiceover script',
};
const VIDEO = ['tiktok_script', 'reels_script', 'storyboard', 'reels_concept', 'tiktok_ideas', 'video_plan', 'captions', 'voiceover'];
const LANGUAGES = { sq: 'Albanian', en: 'English', mk: 'Macedonian', sr: 'Serbian', de: 'German', it: 'Italian', tr: 'Turkish' };
const HINT = {
  storyboard: 'Return a numbered list of scenes: visual, on-screen text, voice, duration in seconds.', captions: 'Return short timed captions.', voiceover: 'Return only text to be read aloud, with pauses marked (…).',
  hashtags: 'Return 12-18 relevant hashtags on one line.', headline: 'Return 6 headlines.', cta: 'Return 8 short calls to action.', email: 'Include subject line, preview text and body.',
  tiktok_script: 'Hook in the first 3 seconds, then scenes with timings, then a call to action.', reels_script: 'Hook in the first 3 seconds, then scenes with timings, then a call to action.', promo_campaign: 'Include concept, key message, mechanics, channels, timeline.',
};
const lang = (l) => LANGUAGES[l] || 'Albanian';
const RULES = 'Never invent facts: no prices, discounts, ingredients, certifications, awards, health claims or dates unless given in the brief. Where a needed fact is missing, write a [placeholder]. No markdown headings.';

async function generate(input, user) {
  if (!KINDS[input.kind]) throw new AppError('Choose a content type.', 422, 'VALIDATION', { kind: 'Required' });
  const n = Math.min(Math.max(input.variations || 1, 1), 5);
  if (!gateway.available('content')) {
    if (!templates.supports(input.language)) throw gateway.notConfigured('Templates exist only in Albanian and English. Other languages need an AI provider.');
    return { source: 'template', engine: null, variations: Array.from({ length: n }, (_, i) => ({ title: KINDS[input.kind], body: templates.render(input, i + (input.seed || 0)) })) };
  }
  const brand = input.brand && db.get('SELECT * FROM brands WHERE name=? ORDER BY is_demo', input.brand);
  const brief = Object.entries({ Brand: input.brand, 'Brand tone': brand?.tone, 'Brand notes': brand?.description, Product: input.product, Audience: input.audience, Objective: input.objective, Tone: input.tone, Platform: input.platform, 'Campaign type': input.campaignType, 'Extra instructions': input.instructions })
    .filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`).join('\n');
  const r = await gateway.chatJson({ task: 'content', temperature: 0.9, maxTokens: Math.max(1500, 700 * n), messages: [
    { role: 'system', content: `You are a senior FMCG copywriter. Write in ${lang(input.language)}. ${RULES} Reply only with JSON: {"variations":[{"title":"short internal title","body":"content"}]}. "body" is always a plain string.` },
    { role: 'user', content: `Write ${n} clearly different variation(s) of: ${KINDS[input.kind]}. ${HINT[input.kind] || ''}\n${brief}` }] });
  const variations = (Array.isArray(r.data) ? r.data : r.data.variations || []).filter((v) => v?.body).map((v) => ({ title: String(v.title || KINDS[input.kind]), body: typeof v.body === 'string' ? v.body : JSON.stringify(v.body, null, 2) }));
  if (!variations.length) throw new AppError('The model returned no usable content. Try again.', 502, 'AI_PROVIDER');
  return { source: 'ai', engine: `${r.providerLabel} · ${r.model}`, variations };
}

const TRANSFORMS = {
  improve: (l) => `Improve clarity, rhythm and persuasion. Keep the language${l ? ` (${lang(l)})` : ''} and the facts.`,
  shorten: () => 'Shorten to about half the length. Keep the language, key message and call to action.',
  translate: (l) => `Translate into natural ${lang(l)}. Keep brand names and hashtags that are brand names.`,
};
async function transform({ action, body, language }) {
  if (!TRANSFORMS[action]) throw new AppError('Unknown action');
  if (!gateway.available('content')) {
    if (action === 'shorten') return { source: 'template', engine: null, body: templates.shorten(body) };
    throw gateway.notConfigured();
  }
  const r = await gateway.chat({ task: 'content', temperature: 0.5, messages: [
    { role: 'system', content: `You edit marketing copy. ${RULES} Return only the edited text.` }, { role: 'user', content: `${TRANSFORMS[action](language)}\n\nTEXT:\n${body}` }] });
  return { source: 'ai', engine: `${r.providerLabel} · ${r.model}`, body: r.text };
}

const save = (row, user) => db.insert('contents', { ...row, user_id: user.id }).id;
function list({ kind, q } = {}) {
  const c = ['1=1']; const p = [];
  if (kind) { c.push('kind=?'); p.push(kind); }
  if (q) { c.push('(title LIKE ? OR body LIKE ? OR brand LIKE ? OR product LIKE ?)'); p.push(...Array(4).fill(`%${q}%`)); }
  return db.all(`SELECT * FROM contents WHERE ${c.join(' AND ')} ORDER BY id DESC LIMIT 200`, p);
}
module.exports = { KINDS, VIDEO, LANGUAGES, generate, transform, save, list };
