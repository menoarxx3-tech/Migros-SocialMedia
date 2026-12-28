'use strict';
const { Router } = require('express');
const c = require('../controllers/ai');
const { need } = require('../middleware/auth');

const r = Router();
const w = need('ai.manage');
r.get('/ai', w, c.page);
r.get('/api/ai/config', w, c.config);
r.get('/api/ai/usage', w, c.usage);
r.put('/api/ai/routing', w, c.routing);
r.put('/api/ai/providers/:id', w, c.save);
r.delete('/api/ai/providers/:id/key', w, c.removeKey);
r.post('/api/ai/providers/:id/test', w, c.test);
r.get('/api/ai/providers/:id/models', w, c.models);
module.exports = r;
