'use strict';
const { Router } = require('express');
const c = require('../controllers/social');
const { need } = require('../middleware/auth');

const r = Router();
const w = need('social.write');
r.get('/social', c.page);
r.get('/social/oauth/:platform/start', w, c.start);
r.get('/social/oauth/:platform/callback', w, c.callback);
r.get('/api/social', c.data);
r.put('/api/social/app', w, c.saveApp);
r.post('/api/social/accounts', w, c.addAccount);
r.delete('/api/social/accounts/:id', w, c.removeAccount);
r.post('/api/social/accounts/:id/sync', w, c.sync);
r.patch('/api/social/interactions/:id', w, c.handled);
r.post('/api/social/analyst', need('ai.use'), c.analyst);
module.exports = r;
