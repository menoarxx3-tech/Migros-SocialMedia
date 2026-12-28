'use strict';
const { Router } = require('express');
const { requireLogin } = require('../middleware/auth');

const r = Router();
r.use(require('./auth'));
r.use(requireLogin);
for (const m of ['dashboard', 'assistant', 'marketing', 'social', 'campaigns', 'support', 'analytics', 'competitors', 'reports', 'automation', 'ai', 'data', 'settings']) r.use(require(`./${m}`));
module.exports = r;
