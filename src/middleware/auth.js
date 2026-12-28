'use strict';
const db = require('../models/db');
const auth = require('../services/auth');
const { can } = require('./permissions');
const { AppError } = require('../utils');

function loadUser(req, res, next) {
  if (req.session.userId) {
    const u = db.byId('users', req.session.userId);
    if (u?.active) req.user = auth.publicUser(u); else delete req.session.userId;
  }
  next();
}
const isApi = (req) => req.originalUrl.startsWith('/api/');
function requireLogin(req, res, next) {
  if (req.user) return next();
  if (isApi(req)) return next(new AppError('Please sign in.', 401, 'UNAUTHENTICATED'));
  return res.redirect(auth.hasUsers() ? `/login?next=${encodeURIComponent(req.originalUrl)}` : '/setup');
}
const need = (perm) => (req, res, next) => next(can(req.user, perm) ? undefined : new AppError('Your role does not allow this action.', 403, 'FORBIDDEN'));
module.exports = { loadUser, requireLogin, need };
