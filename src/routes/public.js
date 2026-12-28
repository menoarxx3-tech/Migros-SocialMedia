'use strict';
// Reachable without login: website chat widget and the signed Meta webhook. No cookies are used here.
const { Router } = require('express');
const c = require('../controllers/support');
const { publicLimiter, pollLimiter } = require('../middleware/security');

const r = Router();
r.get('/widget', c.widget);
r.post('/api/public/chat', publicLimiter, c.publicSend);
r.get('/api/public/chat', pollLimiter, c.publicMessages);
r.get('/webhooks/meta', c.verifyWebhook);
r.post('/webhooks/meta', c.webhook);
module.exports = r;
