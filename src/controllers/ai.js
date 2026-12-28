'use strict';
const db = require('../models/db');
const registry = require('../services/ai/registry');
const gateway = require('../services/ai/gateway');
const secrets = require('../services/storage/secrets');
const { activity } = require('../services/notify');
const { validate } = require('../utils/validate');
const { isoDate, addDays } = require('../utils');

/** Settings for the page: keys are never included, test messages are in the user's language. */
const shown = (req) => { const c = registry.publicConfig(); return { ...c, providers: c.providers.map((p) => (p.lastTest ? { ...p, lastTest: { ...p.lastTest, message: req.t.error(p.lastTest.message) } } : p)) }; };

module.exports = {
  page: (req, res) => res.page('ai/index', { active: 'ai', title: req.t('AI Models & API'), scripts: ['ai'] }),
  config: (req, res) => res.json(shown(req)),
  save(req, res) {
    const b = validate({ enabled: { type: 'bool', default: 0 }, endpoint: { type: 'url' }, model: { max: 200 }, embedModel: { max: 200 }, imageModel: { max: 200 }, temperature: { type: 'number', min: 0, max: 2, default: 0.7 }, maxTokens: { type: 'int', min: 50, max: 64000, default: 1500 }, priceIn: { type: 'number', min: 0 }, priceOut: { type: 'number', min: 0 }, apiKey: { max: 500 } }, req.body);
    const { apiKey, ...p } = b; for (const k of ['endpoint', 'model', 'embedModel', 'imageModel']) p[k] = p[k] || '';
    p.enabled = !!p.enabled; registry.saveProvider(req.params.id, p, apiKey); activity(req.user, 'Updated an AI provider', req.params.id); res.json(shown(req));
  },
  removeKey(req, res) { secrets.remove(`ai.${req.params.id}`); activity(req.user, 'Removed an API key', req.params.id); res.json(shown(req)); },
  async test(req, res) { const result = await gateway.test(req.params.id); res.json({ result: { ...result, message: req.t.error(result.message) }, config: shown(req) }); },
  models: async (req, res) => res.json({ models: await gateway.listModels(req.params.id) }),
  routing(req, res) { registry.saveRouting(req.body); activity(req.user, 'Updated AI routing'); res.json(shown(req)); },
  usage(req, res) {
    const from = addDays(isoDate(), -29);
    res.json({
      byProvider: db.all('SELECT provider, model, COUNT(*) calls, SUM(1-ok) errors, SUM(tokens_in) tokens_in, SUM(tokens_out) tokens_out, SUM(cost) cost, ROUND(AVG(ms)) ms FROM ai_usage WHERE substr(created_at,1,10)>=? GROUP BY provider, model ORDER BY calls DESC', from),
      daily: db.all('SELECT substr(created_at,1,10) date, SUM(IFNULL(tokens_in,0)+IFNULL(tokens_out,0)) tokens, COUNT(*) calls FROM ai_usage WHERE substr(created_at,1,10)>=? GROUP BY 1 ORDER BY 1', from), errors: db.all('SELECT * FROM ai_usage WHERE ok=0 ORDER BY id DESC LIMIT 15'),
    });
  },
};
