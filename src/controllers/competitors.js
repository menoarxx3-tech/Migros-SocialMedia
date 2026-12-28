'use strict';
const db = require('../models/db');
const comp = require('../services/competitors/competitors');
const { filterOptions } = require('../services/sales/sales');
const { activity } = require('../services/notify');
const { validate } = require('../utils/validate');
const { AppError, isoDate } = require('../utils');

const S = { name: { required: true, max: 120 }, website: { type: 'url' }, segment: {}, strengths: { type: 'text', max: 2000 }, weaknesses: { type: 'text', max: 2000 }, notes: { type: 'text', max: 4000 } };
const exists = (id) => { if (!db.byId('competitors', Number(id))) throw new AppError('Choose a competitor.', 422, 'VALIDATION', { competitor_id: 'Required' }); };
module.exports = {
  page: (req, res) => res.page('competitors/index', { active: 'competitors', title: req.t('Competitor Intelligence'), scripts: ['competitors'], products: filterOptions().products }),
  data: (req, res) => res.json({ items: comp.list(), comparison: comp.comparison(), activity: comp.activity(), watches: comp.watches() }),
  create(req, res) { const { id } = db.insert('competitors', validate(S, req.body)); activity(req.user, 'Added a competitor', req.body.name); res.status(201).json({ id }); },
  update(req, res) { db.update('competitors', Number(req.params.id), validate(S, req.body)); res.json({ ok: true }); },
  remove(req, res) { db.remove('competitors', Number(req.params.id)); res.json({ ok: true }); },
  addPrice(req, res) {
    const b = validate({ competitor_id: { type: 'int', required: true }, product_id: { type: 'int' }, product_name: {}, price: { type: 'number', required: true, min: 0.01 }, promo: { type: 'bool', default: 0 }, date: { type: 'date', default: isoDate() } }, req.body); exists(b.competitor_id);
    const p = b.product_id && db.byId('products', b.product_id); b.product_name = b.product_name || p?.name; if (!b.product_name) throw new AppError('Choose a product or enter a name.', 422, 'VALIDATION', { product_name: 'Required' });
    if (!comp.addPrice({ ...b, is_demo: db.byId('competitors', b.competitor_id).is_demo })) throw new AppError('This price is already recorded.', 409, 'DUPLICATE'); res.status(201).json({ ok: true });
  },
  addActivity(req, res) { const b = validate({ competitor_id: { type: 'int', required: true }, kind: { enum: ['promotion', 'social', 'price', 'opening', 'product', 'other'], default: 'other' }, title: { required: true }, detail: { type: 'text', max: 2000 }, url: { type: 'url' }, date: { type: 'date', default: isoDate() } }, req.body); exists(b.competitor_id); res.status(201).json({ id: db.insert('competitor_activity', b).id }); },
  removeActivity(req, res) { db.remove('competitor_activity', Number(req.params.id)); res.json({ ok: true }); },
  addWatch(req, res) { const b = validate({ competitor_id: { type: 'int', required: true }, product_id: { type: 'int' }, label: { required: true }, url: { type: 'url', required: true } }, req.body); exists(b.competitor_id); res.status(201).json({ id: db.insert('competitor_watch', b).id }); },
  checkWatch: async (req, res) => res.json(await comp.checkWatch(req.params.id)),
  removeWatch(req, res) { db.remove('competitor_watch', Number(req.params.id)); res.json({ ok: true }); },
};
