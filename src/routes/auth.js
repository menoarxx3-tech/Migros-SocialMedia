'use strict';
const { Router } = require('express');
const c = require('../controllers/auth');
const { requireLogin } = require('../middleware/auth');
const { loginLimiter } = require('../middleware/security');

const r = Router();
r.get('/login', c.loginPage);
r.post('/login', loginLimiter, c.login);
r.post('/logout', c.logout);
r.get('/setup', c.setupPage);
r.post('/setup', loginLimiter, c.setup);
r.patch('/api/me', requireLogin, c.updateMe);
r.post('/api/me/password', requireLogin, loginLimiter, c.password);
module.exports = r;
