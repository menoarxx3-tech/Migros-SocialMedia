'use strict';
const fs = require('fs');
const db = require('../models/db');
const settings = require('../services/storage/settings');
const importer = require('../services/storage/importer');
const workbooks = require('../services/storage/workbooks');
const backup = require('../services/storage/backup');
const datacenter = require('../services/storage/datacenter');
const engine = require('../services/automation/engine');
const seed = require('../models/seed');
const { activity } = require('../services/notify');
const { AppError } = require('../utils');

module.exports = {
  page: (req, res) => res.page('data/index', { active: 'data', title: req.t('Local Data Center'), scripts: ['data'], types: Object.fromEntries(Object.entries(importer.TYPES).map(([k, v]) => [k, v.label])) }),
  status: (req, res) => res.json(datacenter.status()),
  async upload(req, res) { if (!req.file) throw new AppError('Choose a file.', 422); res.json(await importer.upload(req.file.path, req.file.originalname, { type: req.body.type })); },
  async reanalyse(req, res) { const f = importer.tempFile(req.params.id); res.json({ id: req.params.id, ...(await importer.analyse(f, String(req.body.filename || req.params.id).replace(/\.\w+$/, `.${req.params.id.split('.')[1]}`), { type: req.body.type, sheet: req.body.sheet })) }); },
  async commit(req, res) { const r = await importer.commit(req.params.id, req.body, req.user); activity(req.user, 'Imported data', `${req.body.filename || ''}: ${r.inserted + r.updated}/${r.total}`); res.json({ ...r, dataMode: settings.load().dataMode }); },
  async template(req, res) {
    const d = importer.TYPES[req.params.type]; if (!d) throw new AppError('Choose a data type.', 404);
    const buf = await workbooks.toBuffer({ cols: Object.values(d.fields).map((f, i) => workbooks.col(f.label, `c${i}`, 20)) }, []); res.set({ 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': `attachment; filename="template-${req.params.type}.xlsx"` }).send(buf);
  },
  async exportBook(req, res) { const rows = await workbooks.exportBook(req.params.name); activity(req.user, 'Updated an Excel workbook', req.params.name); res.json({ rows }); },
  async importBook(req, res) { const r = await workbooks.importBook(req.params.name, req.user); activity(req.user, 'Imported an Excel workbook', req.params.name); res.json(r); },
  downloadBook(req, res) { const f = workbooks.fileOf(req.params.name); if (!fs.existsSync(f)) throw new AppError('File not found', 404); res.download(f); },
  async createBackup(req, res) { const b = await backup.create(); activity(req.user, 'Created a backup', b.name); res.status(201).json(b); },
  async restore(req, res) { const r = await backup.restore(req.params.name); engine.stop(); engine.start(); activity(req.user, 'Restored a backup', req.params.name); res.json(r); },
  downloadBackup: (req, res) => res.download(backup.fileOf(req.params.name)),
  removeBackup(req, res) { backup.remove(req.params.name); activity(req.user, 'Deleted a backup', req.params.name); res.json({ ok: true }); },
  async moveRoot(req, res) { const r = await datacenter.moveRoot(String(req.body.root || '').trim()); activity(req.user, 'Changed the storage folder', r.root); res.json(r); },
  mode(req, res) {
    const m = req.body.mode; if (!['demo', 'live'].includes(m)) throw new AppError('Unknown data mode');
    settings.save({ dataMode: m }); if (m === 'demo') seed.refreshIfStale(); activity(req.user, 'Changed the data mode', m); res.json({ mode: m });
  },
  reseed(req, res) { seed.seed(); activity(req.user, 'Regenerated sample data'); res.json({ ok: true, rows: db.get('SELECT COUNT(*) n FROM sales WHERE is_demo=1').n }); },
};
