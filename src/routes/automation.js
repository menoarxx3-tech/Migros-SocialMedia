'use strict';
const { Router } = require('express');
const c = require('../controllers/automation');
const { need } = require('../middleware/auth');

const r = Router();
const w = need('automation.manage');
r.get('/automation', c.page);
r.get('/api/workflows', c.list);
r.post('/api/workflows', w, c.create);
r.patch('/api/workflows/:id', w, c.update);
r.delete('/api/workflows/:id', w, c.remove);
r.post('/api/workflows/:id/run', w, c.run);
module.exports = r;
