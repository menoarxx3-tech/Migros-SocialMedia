'use strict';
const { Router } = require('express');
const c = require('../controllers/campaigns');
const { need } = require('../middleware/auth');

const r = Router();
const w = need('campaigns.write');
r.get('/campaigns', c.page);
r.get('/campaigns/:id', c.detailPage);
r.get('/api/campaigns', c.list);
r.post('/api/campaigns', w, c.create);
r.post('/api/campaigns/propose', w, c.propose);
r.get('/api/campaigns/:id', c.detail);
r.put('/api/campaigns/:id', w, c.update);
r.delete('/api/campaigns/:id', w, c.remove);
r.post('/api/campaigns/:id/results', w, c.addResult);
module.exports = r;
