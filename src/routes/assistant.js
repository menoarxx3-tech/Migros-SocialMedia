'use strict';
const { Router } = require('express');
const c = require('../controllers/assistant');
const { need } = require('../middleware/auth');

const r = Router();
r.get('/assistant', c.page);
r.get('/api/assistant/threads', need('ai.use'), c.threads);
r.get('/api/assistant/threads/:id', need('ai.use'), c.messages);
r.delete('/api/assistant/threads/:id', need('ai.use'), c.remove);
r.post('/api/assistant/send', need('ai.use'), c.send);
r.get('/api/assistant/embed-check', c.embedCheck);
module.exports = r;
