'use strict';
const { Router } = require('express');
const c = require('../controllers/reports');
const { need } = require('../middleware/auth');

const r = Router();
const w = need('data.export');
r.get('/reports', c.page);
r.get('/api/reports', c.list);
r.get('/api/reports/preview', c.preview);
r.post('/api/reports', w, c.create);
r.get('/api/reports/:id/file', w, c.download);
r.delete('/api/reports/:id', w, c.remove);
module.exports = r;
