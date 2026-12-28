'use strict';
const axios = require('axios');
const assistant = require('../services/ai/assistant');
const gateway = require('../services/ai/gateway');
const { validate } = require('../utils/validate');

let embed = { at: 0 };
module.exports = {
  page: (req, res) => res.page('assistant/index', { active: 'assistant', title: req.t('AI Assistant'), scripts: ['assistant'], connected: gateway.available('chat') }),
  threads: (req, res) => res.json({ threads: assistant.threads(req.user) }),
  messages: (req, res) => res.json({ messages: assistant.messages(req.params.id, req.user) }),
  remove(req, res) { assistant.removeThread(req.params.id, req.user); res.json({ ok: true }); },
  async send(req, res) {
    const b = validate({ text: { type: 'text', required: true, max: 8000 }, threadId: { type: 'int' }, mode: {} }, req.body);
    res.json(await assistant.send({ ...b, user: req.user, t: req.t }));
  },
  /** Reads the real response headers of chatgpt.com to decide whether an iframe can work at all. */
  async embedCheck(req, res) {
    if (Date.now() - embed.at > 600000) {
      try {
        const r = await axios.get('https://chatgpt.com/', { timeout: 8000, validateStatus: () => true, maxRedirects: 3, headers: { 'User-Agent': 'Mozilla/5.0' }, responseType: 'stream' });
        r.data.destroy();
        const xfo = r.headers['x-frame-options']; const fa = /frame-ancestors([^;]*)/i.exec(r.headers['content-security-policy'] || '')?.[1];
        embed = { at: Date.now(), allowed: r.status < 400 && !xfo && (!fa || /\*(\s|$)/.test(fa)), reason: r.status < 400 ? 'blocked' : 'unreachable' };
      } catch { embed = { at: Date.now(), allowed: false, reason: 'unreachable' }; }
    }
    res.json({ allowed: embed.allowed, reason: embed.allowed ? null : embed.reason });
  },
};
