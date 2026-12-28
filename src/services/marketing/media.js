'use strict';
const fs = require('fs');
const axios = require('axios');
const db = require('../../models/db');
const paths = require('../../config/paths');
const gateway = require('../ai/gateway');
const secrets = require('../storage/secrets');
const settings = require('../storage/settings');
const { AppError, slug, stamp, token, parseJson, writeFileAtomic } = require('../../utils');
const { notify } = require('../notify');

const EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'video/mp4': 'mp4' };
const PURPOSE = {
  background: 'Empty product-photography background. No products, no packaging, no text, no logos. Leave clear space in the centre for a product.',
  advertisement: 'Professional product advertisement scene.', creative: 'Promotional creative.', social: 'Social media artwork concept.', campaign: 'Brand campaign key visual.',
};

/** Detect the real type from the first bytes; the browser-supplied MIME type is not trusted. */
function sniff(buf) {
  if (buf.length > 8 && buf.readUInt32BE(0) === 0x89504e47) return 'image/png';
  if (buf[0] === 0xff && buf[1] === 0xd8) return 'image/jpeg';
  if (buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}
function store(buffer, { kind, name, prompt = null, source, folder = 'images' }) {
  const mime = sniff(buffer);
  if (!mime) throw new AppError('Only PNG, JPEG or WebP images are supported.', 415, 'BAD_FILE');
  const rel = `uploads/${folder}/${stamp()}-${slug(name)}-${token(3)}.${EXT[mime]}`;
  writeFileAtomic(paths.resolve(rel), buffer);
  return db.byId('media_assets', db.insert('media_assets', { kind, name, file: rel, mime, prompt, source }).id);
}
const list = (kinds) => db.all(`SELECT * FROM media_assets WHERE kind IN (${kinds.map(() => '?').join(',')}) ORDER BY id DESC LIMIT 100`, kinds);
function fileOf(id) {
  const a = db.byId('media_assets', Number(id));
  if (!a?.file) throw new AppError('File not found', 404);
  const full = paths.resolve(a.file);
  if (!fs.existsSync(full)) throw new AppError('File not found', 404);
  return { asset: a, full };
}

async function generateImage({ prompt, purpose, size, referenceId, brand }) {
  let reference = null;
  if (referenceId) { const { asset, full } = fileOf(referenceId); reference = { buffer: fs.readFileSync(full), mime: asset.mime }; }
  const guard = reference ? ' Keep the supplied product packaging, label, logo and proportions exactly as in the photo; change only the surroundings.' : ' Do not depict real brand packaging or written claims.';
  const full = `${PURPOSE[purpose] || PURPOSE.creative} ${prompt}.${brand ? ` Brand mood: ${brand}.` : ''}${guard}`;
  const r = await gateway.image({ prompt: full, size: size || '1024x1024', reference });
  return { asset: store(r.buffer, { kind: 'image', name: prompt.slice(0, 50), prompt, source: `${r.providerLabel} · ${r.model}` }) };
}
function removeAsset(id) {
  const a = db.byId('media_assets', Number(id));
  if (!a) throw new AppError('File not found', 404);
  if (a.file) fs.rmSync(paths.resolve(a.file), { force: true });
  db.remove('media_assets', a.id);
}

// ---------- Video: modular adapters. Contract: start() -> {job}, poll(job) -> {status, url?, error?} ----------
const VIDEO_ADAPTERS = {
  replicate: {
    label: 'Replicate',
    async start(cfg, { prompt, duration }) { const { data } = await axios.post(`https://api.replicate.com/v1/models/${cfg.model}/predictions`, { input: { prompt, ...(duration && { duration }) } }, { headers: { Authorization: `Bearer ${cfg.key}` }, timeout: 60000 }); return { job: data.id }; },
    async poll(cfg, job) { const { data } = await axios.get(`https://api.replicate.com/v1/predictions/${job}`, { headers: { Authorization: `Bearer ${cfg.key}` }, timeout: 30000 }); return { status: data.status === 'succeeded' ? 'ready' : ['failed', 'canceled'].includes(data.status) ? 'failed' : 'processing', url: [data.output].flat()[0], error: data.error }; },
  },
  // Your own service: POST {endpoint} {prompt,duration,model} -> {id}; GET {endpoint}/{id} -> {status: processing|ready|failed, url, error}
  custom: {
    label: 'Custom HTTP service',
    async start(cfg, body) { const { data } = await axios.post(cfg.endpoint, { ...body, model: cfg.model }, { headers: cfg.key ? { Authorization: `Bearer ${cfg.key}` } : {}, timeout: 60000 }); return { job: String(data.id) }; },
    async poll(cfg, job) { const { data } = await axios.get(`${cfg.endpoint.replace(/\/$/, '')}/${encodeURIComponent(job)}`, { headers: cfg.key ? { Authorization: `Bearer ${cfg.key}` } : {}, timeout: 30000 }); return data; },
  },
};
function videoConfig() {
  const v = settings.load().video || {};
  const key = secrets.get('video.key');
  const ready = !!(v.adapter && VIDEO_ADAPTERS[v.adapter] && (v.adapter === 'custom' ? v.endpoint : key && v.model));
  return { adapter: v.adapter || '', endpoint: v.endpoint || '', model: v.model || '', key, ready };
}
const upstream = (e) => new AppError(`Video provider: ${e.response?.data?.detail || e.response?.data?.error || e.message}`.slice(0, 300), 502, 'AI_PROVIDER');
async function startVideo({ prompt, duration }) {
  const cfg = videoConfig();
  if (!cfg.ready) throw new AppError('Video generation needs a connected video provider.', 409, 'AI_NOT_CONFIGURED');
  let r; try { r = await VIDEO_ADAPTERS[cfg.adapter].start(cfg, { prompt, duration }); } catch (e) { throw upstream(e); }
  return db.byId('media_assets', db.insert('media_assets', { kind: 'video', name: prompt.slice(0, 60), prompt, source: VIDEO_ADAPTERS[cfg.adapter].label, status: 'processing', job: { adapter: cfg.adapter, id: r.job } }).id);
}
/** Called every minute by the scheduler while jobs are open. */
async function pollVideos() {
  const cfg = videoConfig();
  for (const a of db.all("SELECT * FROM media_assets WHERE kind='video' AND status='processing'")) {
    const job = parseJson(a.job, {});
    if (!cfg.ready || cfg.adapter !== job.adapter) continue;
    try {
      const r = await VIDEO_ADAPTERS[job.adapter].poll(cfg, job.id);
      if (r.status === 'ready' && r.url) {
        const res = await axios.get(r.url, { responseType: 'arraybuffer', timeout: 180000, maxContentLength: 500 * 1024 * 1024 });
        const rel = `uploads/images/${stamp()}-video-${token(3)}.mp4`;
        writeFileAtomic(paths.resolve(rel), Buffer.from(res.data));
        db.update('media_assets', a.id, { status: 'ready', file: rel, mime: 'video/mp4' });
        notify({ level: 'success', title: 'Video is ready', body: a.name, link: '/marketing/video' });
      } else if (r.status === 'failed') db.update('media_assets', a.id, { status: 'failed', error: String(r.error || 'failed').slice(0, 300) });
    } catch (e) { db.update('media_assets', a.id, { error: upstream(e).message }); }
  }
}

module.exports = { store, list, fileOf, generateImage, removeAsset, videoConfig, startVideo, pollVideos, VIDEO_ADAPTERS, PURPOSE, sniff };
