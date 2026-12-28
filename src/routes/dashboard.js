'use strict';
const { Router } = require('express');
const c = require('../controllers/dashboard');
const { need } = require('../middleware/auth');

const r = Router();
r.get('/', c.page);
r.get('/api/dashboard', c.data);
r.post('/api/insights/narrate', need('ai.use'), c.narrate);
r.get('/api/search', c.search);
r.get('/api/notifications', c.notifications);
r.post('/api/notifications/read', c.readNotifications);
r.get('/api/status', c.status);
module.exports = r;
