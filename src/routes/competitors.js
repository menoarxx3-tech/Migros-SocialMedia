'use strict';
const { Router } = require('express');
const c = require('../controllers/competitors');
const { need } = require('../middleware/auth');

const r = Router();
const w = need('competitors.write');
r.get('/competitors', c.page);
r.get('/api/competitors', c.data);
r.post('/api/competitors', w, c.create);
r.post('/api/competitors/prices', w, c.addPrice);
r.post('/api/competitors/activity', w, c.addActivity);
r.delete('/api/competitors/activity/:id', w, c.removeActivity);
r.post('/api/competitors/watches', w, c.addWatch);
r.post('/api/competitors/watches/:id/check', w, c.checkWatch);
r.delete('/api/competitors/watches/:id', w, c.removeWatch);
r.put('/api/competitors/:id', w, c.update);
r.delete('/api/competitors/:id', w, c.remove);
module.exports = r;
