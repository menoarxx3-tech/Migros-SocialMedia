'use strict';
const engine = require('../services/automation/engine');
const { TASKS } = require('../services/automation/tasks');
const { activity } = require('../services/notify');
const { validate } = require('../utils/validate');

const S = { name: { required: true, max: 120 }, task: { required: true }, cron: { required: true, max: 60 }, params: { type: 'object', default: {} }, enabled: { type: 'bool', default: 1 } };
module.exports = {
  page: (req, res) => res.page('automation/index', { active: 'automation', title: req.t('Automation Center'), scripts: ['automation'], tasks: Object.entries(TASKS).map(([id, x]) => ({ id, label: req.t(x.label), params: x.params, cron: x.cron })) }),
  list: (req, res) => res.json({ items: engine.list().map((w) => ({ ...w, label: req.t(w.label) })), runs: engine.runs() }),
  create(req, res) { const id = engine.create(validate(S, req.body)); activity(req.user, 'Created a workflow', req.body.name); res.status(201).json({ id }); },
  update(req, res) { engine.change(req.params.id, validate(S, req.body, { partial: true })); res.json({ ok: true }); },
  remove(req, res) { engine.remove(req.params.id); activity(req.user, 'Deleted a workflow'); res.json({ ok: true }); },
  run: async (req, res) => res.json({ run: await engine.run(req.params.id) }),
};
