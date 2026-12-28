'use strict';
const db = require('../models/db');
const content = require('../services/marketing/content');
const media = require('../services/marketing/media');
const gateway = require('../services/ai/gateway');
const settings = require('../services/storage/settings');
const secrets = require('../services/storage/secrets');
const { filterOptions } = require('../services/sales/sales');
const { toBuffer, col } = require('../services/storage/workbooks');
const { activity } = require('../services/notify');
const { validate } = require('../utils/validate');
const { AppError, isoDate, addDays, stamp } = require('../utils');

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const TABS = { content: 'Content generator', images: 'Image Studio', video: 'Video Studio', calendar: 'Content calendar', library: 'Library' };
const STATUS = ['draft', 'scheduled', 'published', 'due', 'failed'];
const CAL = { title: { required: true, max: 200 }, body: { type: 'text' }, platform: { max: 30 }, category: { max: 60 }, status: { enum: STATUS, default: 'draft' }, scheduled_at: { type: 'datetime', required: true }, campaign_id: { type: 'int' }, account_id: { type: 'int' } };
const kinds = (list) => Object.fromEntries(Object.entries(content.KINDS).filter(([k]) => content.VIDEO.includes(k) === list));
const send = (res, buf, name, type) => res.set({ 'Content-Type': type, 'Content-Disposition': `attachment; filename="${name}"` }).send(buf);
const visible = () => db.all('SELECT id, name FROM campaigns WHERE is_demo<=? ORDER BY name', settings.isDemo());

function page(tab) {
  return (req, res) => {
    const o = filterOptions(); const v = media.videoConfig();
    res.page(`marketing/${tab}`, {
      active: 'marketing', title: req.t('AI Marketing Studio'), tab, tabs: TABS, scripts: [`marketing-${tab === 'video' ? 'content' : tab}`], connected: gateway.available('content'), imageReady: gateway.imageAvailable(), video: { ...v, key: undefined, hasKey: !!v.key }, videoAdapters: Object.entries(media.VIDEO_ADAPTERS).map(([id, a]) => ({ id, label: a.label })),
      kinds: kinds(tab === 'video'), allKinds: content.KINDS, languages: content.LANGUAGES, brands: db.all('SELECT name, color FROM brands WHERE is_demo=? ORDER BY name', settings.isDemo()), products: o.products, campaigns: visible(), accounts: db.all("SELECT id, name, platform FROM social_accounts WHERE is_demo=0 AND status='connected'"), statuses: STATUS,
    });
  };
}
module.exports = {
  TABS, page,
  async generate(req, res) {
    const b = validate({ kind: { required: true }, brand: {}, product: {}, audience: {}, objective: {}, language: { default: 'sq' }, tone: {}, platform: {}, campaignType: {}, instructions: { type: 'text', max: 3000 }, variations: { type: 'int', min: 1, max: 5, default: 2 }, seed: { type: 'int', default: 0 } }, req.body);
    res.json(await content.generate(b, req.user));
  },
  async transform(req, res) { res.json(await content.transform(validate({ action: { required: true }, body: { type: 'text', required: true }, language: {} }, req.body))); },
  list: (req, res) => res.json({ items: content.list(req.query) }),
  save(req, res) {
    const b = validate({ kind: { required: true, enum: Object.keys(content.KINDS) }, title: {}, body: { type: 'text', required: true }, brand: {}, product: {}, language: {}, platform: {}, source: { enum: ['ai', 'template', 'manual'], default: 'manual' }, model: {} }, req.body);
    const id = content.save(b, req.user); activity(req.user, 'Saved marketing content', b.title); res.status(201).json({ id });
  },
  update(req, res) { const b = validate({ title: {}, body: { type: 'text', required: true } }, req.body); if (!db.update('contents', Number(req.params.id), b).changes) throw new AppError('Content not found', 404); res.json({ ok: true }); },
  remove(req, res) { db.remove('contents', Number(req.params.id)); res.json({ ok: true }); },
  async exportLibrary(req, res) {
    const rows = content.list(req.query).map((r) => ({ ...r, kind: req.t(content.KINDS[r.kind] || r.kind) })); const { t } = req;
    if (req.query.format === 'txt') return send(res, Buffer.from(`\uFEFF${rows.map((r) => `=== ${r.title || r.kind} (${r.created_at}) ===\r\n${r.body.replace(/\n/g, '\r\n')}`).join('\r\n\r\n')}`), `content-${stamp()}.txt`, 'text/plain; charset=utf-8');
    return send(res, await toBuffer({ cols: [col(t('Created'), 'created_at', 20), col(t('Type'), 'kind', 22), col(t('Title'), 'title', 30), col(t('Brand'), 'brand'), col(t('Product'), 'product', 24), col(t('Language'), 'language', 10), col(t('Text'), 'body', 90), col(t('Source'), 'source')] }, rows), `content-${stamp()}.xlsx`, XLSX);
  },
  // ----- media -----
  assets: (req, res) => res.json({ items: media.list(req.query.kind === 'video' ? ['video'] : ['image', 'product', 'composition']) }),
  uploadImage(req, res) {
    if (!req.file) throw new AppError('Choose a file.', 422);
    const kind = req.body.kind === 'composition' ? 'composition' : 'product';
    res.status(201).json({ asset: media.store(req.file.buffer, { kind, name: req.file.originalname.replace(/\.\w+$/, ''), source: kind === 'composition' ? 'Creative composer' : 'Upload', folder: kind === 'product' ? 'products' : 'images' }) });
  },
  async generateImage(req, res) { const b = validate({ prompt: { type: 'text', required: true, max: 2000 }, purpose: { enum: Object.keys(media.PURPOSE), default: 'creative' }, size: { enum: ['1024x1024', '1024x1536', '1536x1024'], default: '1024x1024' }, referenceId: { type: 'int' }, brand: {} }, req.body); const r = await media.generateImage(b); activity(req.user, 'Generated an image', b.prompt.slice(0, 80)); res.status(201).json(r); },
  removeAsset(req, res) { media.removeAsset(req.params.id); res.json({ ok: true }); },
  file(req, res) { const { asset, full } = media.fileOf(req.params.id); res.type(asset.mime); if (req.query.download) res.attachment(full.split(/[\\/]/).pop()); res.set('Cache-Control', 'private, max-age=3600').sendFile(full); },
  async startVideo(req, res) { res.status(201).json({ asset: await media.startVideo(validate({ prompt: { type: 'text', required: true, max: 3000 }, duration: { type: 'int', min: 1, max: 60 } }, req.body)) }); },
  saveVideoConfig(req, res) {
    const b = validate({ adapter: { enum: Object.keys(media.VIDEO_ADAPTERS) }, endpoint: { type: 'url' }, model: {}, key: { max: 500 } }, req.body);
    settings.save({ video: { adapter: b.adapter || '', endpoint: b.endpoint || '', model: b.model || '' } }); if (b.key) secrets.set('video.key', b.key); res.json({ ready: media.videoConfig().ready });
  },
  // ----- calendar -----
  calendar(req, res) {
    const from = req.query.from || addDays(isoDate(), -31); const to = req.query.to || addDays(isoDate(), 31);
    res.json({ items: db.all('SELECT i.*, c.name campaign FROM calendar_items i LEFT JOIN campaigns c ON c.id=i.campaign_id WHERE i.is_demo<=? AND substr(i.scheduled_at,1,10) BETWEEN ? AND ? ORDER BY scheduled_at', [settings.isDemo(), from, to]) });
  },
  createItem(req, res) { const id = db.insert('calendar_items', validate(CAL, req.body)).id; activity(req.user, 'Added a calendar item', req.body.title); res.status(201).json({ id }); },
  updateItem(req, res) { const b = validate(CAL, req.body, { partial: true }); if (!db.update('calendar_items', Number(req.params.id), b).changes) throw new AppError('Item not found', 404); res.json({ ok: true }); },
  removeItem(req, res) { db.remove('calendar_items', Number(req.params.id)); res.json({ ok: true }); },
  async exportCalendar(req, res) {
    const { t } = req; const rows = db.all('SELECT i.*, c.name campaign FROM calendar_items i LEFT JOIN campaigns c ON c.id=i.campaign_id WHERE i.is_demo<=? ORDER BY scheduled_at', settings.isDemo()).map((r) => ({ ...r, status: t(`status.${r.status}`), demo: r.is_demo ? 'DEMO' : '' }));
    send(res, await toBuffer({ cols: [col(t('Date'), 'scheduled_at', 20), col(t('Title'), 'title', 34), col(t('Platform'), 'platform'), col(t('Category'), 'category'), col(t('Status'), 'status'), col(t('Campaign'), 'campaign', 28), col(t('Text'), 'body', 70), col('Demo', 'demo', 8)] }, rows, t('Content calendar').slice(0, 31)), `calendar-${stamp()}.xlsx`, XLSX);
  },
};
