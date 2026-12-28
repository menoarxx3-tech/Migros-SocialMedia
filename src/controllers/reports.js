'use strict';
const fs = require('fs');
const paths = require('../config/paths');
const db = require('../models/db');
const builder = require('../services/reports/builder');
const renderer = require('../services/reports/render');
const { resolveRange } = require('../services/analytics/range');
const { activity } = require('../services/notify');
const { AppError } = require('../utils');

module.exports = {
  page: (req, res) => res.page('reports/index', { active: 'reports', title: req.t('Reports & Documents'), scripts: ['reports'], types: builder.TYPES, formats: Object.keys(renderer.FORMATS) }),
  list: (req, res) => res.json({ items: builder.history() }),
  preview: (req, res) => res.json(builder.build(req.query.type, resolveRange(req.query), req.t)),
  async create(req, res) { const r = await renderer.save(builder.build(req.body.type, resolveRange(req.body), req.t), req.body.format, req.t); activity(req.user, 'Created a report', `${r.title} (${r.format})`); res.status(201).json({ report: r }); },
  download(req, res) { const r = db.byId('reports', Number(req.params.id)); if (!r) throw new AppError('Report not found', 404); const f = paths.resolve(r.file); if (!fs.existsSync(f)) throw new AppError('The report file was deleted from the disk.', 404); res.type(renderer.FORMATS[r.format][1]); if (req.query.inline && r.format === 'pdf') res.sendFile(f); else res.download(f); },
  remove(req, res) { renderer.remove(req.params.id); res.json({ ok: true }); },
};
