'use strict';
const db = require('../models/db');
const campaigns = require('../services/marketing/campaigns');
const settings = require('../services/storage/settings');
const { filterOptions } = require('../services/sales/sales');
const gateway = require('../services/ai/gateway');
const { activity } = require('../services/notify');
const { validate } = require('../utils/validate');
const { AppError, hash, token } = require('../utils');

const STATUS = ['planned', 'active', 'paused', 'completed'];
const S = { name: { required: true, max: 150 }, brand: {}, product: {}, objective: {}, audience: {}, start_date: { type: 'date' }, end_date: { type: 'date' }, budget: { type: 'number', min: 0 }, platforms: { type: 'array' }, creatives: { type: 'array' }, message: { type: 'text', max: 3000 }, expected_kpis: { type: 'object' }, status: { enum: STATUS, default: 'planned' }, strategy: { type: 'object' } };
const check = (b) => { if (b.start_date && b.end_date && b.end_date < b.start_date) throw new AppError('The end date is before the start date.', 422, 'VALIDATION', { end_date: 'Before start date' }); return b; };
const opts = () => { const o = filterOptions(); return { products: o.products, brands: db.all('SELECT name FROM brands WHERE is_demo=?', settings.isDemo()).map((b) => b.name), statuses: STATUS, connected: gateway.available('content') }; };
module.exports = {
  page: (req, res) => res.page('campaigns/index', { active: 'campaigns', title: req.t('Campaign Manager'), scripts: ['campaigns'], ...opts() }),
  detailPage: (req, res) => { const c = campaigns.detail(req.params.id); res.page('campaigns/detail', { active: 'campaigns', title: c.name, scripts: ['campaign-detail'], c, ...opts() }); },
  list: (req, res) => res.json({ items: campaigns.list() }),
  detail: (req, res) => res.json(campaigns.detail(req.params.id)),
  create(req, res) { const { id } = db.insert('campaigns', check(validate(S, req.body))); activity(req.user, 'Created a campaign', req.body.name); res.status(201).json({ id }); },
  update(req, res) { if (!db.update('campaigns', Number(req.params.id), check(validate(S, req.body, { partial: true }))).changes) throw new AppError('Campaign not found', 404); activity(req.user, 'Updated a campaign', req.body.name); res.json({ ok: true }); },
  remove(req, res) { const c = campaigns.detail(req.params.id); db.remove('campaigns', c.id); activity(req.user, 'Deleted a campaign', c.name); res.json({ ok: true }); },
  async propose(req, res) { res.json(await campaigns.propose(validate({ ...S, name: {} }, req.body), req.t)); },
  addResult(req, res) {
    const c = campaigns.detail(req.params.id); const n = { type: 'number', min: 0, default: 0 };
    const b = validate({ date: { type: 'date', required: true }, variant: { enum: ['', 'A', 'B', 'C'], default: '' }, channel: {}, impressions: n, clicks: n, engagements: n, conversions: n, cost: n, revenue: n }, req.body);
    if (b.clicks > b.impressions) throw new AppError('Clicks cannot exceed impressions.', 422, 'VALIDATION', { clicks: 'More than impressions' });
    db.insert('campaign_results', { ...b, campaign_id: c.id, is_demo: c.is_demo, row_hash: hash(token()) }); res.status(201).json({ ok: true });
  },
};
