'use strict';
const net = require('net');
const crypto = require('crypto');
const helmet = require('helmet');
const { rateLimit } = require('express-rate-limit');
const config = require('../config');
const { AppError, token } = require('../utils');

/** Rejects unknown Host headers: protects a localhost app from DNS-rebinding websites. */
function hostGuard(req, res, next) {
  const host = (req.headers.host || '').toLowerCase().replace(/:\d+$/, '').replace(/^\[|\]$/g, '');
  const ok = ['localhost', '127.0.0.1', '::1', config.host].includes(host) || config.allowedHosts.includes(host) || (config.host === '0.0.0.0' && net.isIP(host));
  if (!ok) { res.status(421).type('text').send('Unknown host. Add it to ALLOWED_HOSTS in .env.'); return; }
  next();
}
const csp = (ancestors) => helmet({
  contentSecurityPolicy: { useDefaults: false, directives: { defaultSrc: ["'self'"], scriptSrc: ["'self'"], styleSrc: ["'self'", "'unsafe-inline'"], imgSrc: ["'self'", 'data:', 'blob:'], mediaSrc: ["'self'"], fontSrc: ["'self'"], connectSrc: ["'self'", 'ws:', 'wss:'], frameSrc: ["'self'", 'https://chatgpt.com'], objectSrc: ["'none'"], baseUri: ["'self'"], formAction: ["'self'"], frameAncestors: ancestors } },
  strictTransportSecurity: false, crossOriginEmbedderPolicy: false, xFrameOptions: ancestors[0] === "'self'" ? { action: 'sameorigin' } : false, crossOriginResourcePolicy: { policy: ancestors[0] === "'self'" ? 'same-origin' : 'cross-origin' }, crossOriginOpenerPolicy: { policy: 'same-origin-allow-popups' },
});
const strict = csp(["'self'"]); const embeddable = csp(['*']);
const headers = (req, res, next) => (req.path === '/widget' ? embeddable : strict)(req, res, next);

const same = (a, b) => { const x = Buffer.from(String(a || '')); const y = Buffer.from(String(b || '')); return x.length === y.length && crypto.timingSafeEqual(x, y); };
/** Synchroniser token: header for fetch(), hidden field for plain forms. */
function csrf(req, res, next) {
  req.session.csrf ||= token();
  res.locals.csrf = req.session.csrf;
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (!same(req.get('x-csrf-token') || req.body?._csrf, req.session.csrf)) return next(new AppError('Your session has expired. Reload the page.', 403, 'CSRF'));
  return next();
}
const limiter = (limit, windowMs, message) => rateLimit({ windowMs, limit, standardHeaders: true, legacyHeaders: false, handler: (req, res, next) => next(new AppError(message, 429, 'RATE_LIMIT')) });
module.exports = {
  hostGuard, headers, csrf, same,
  loginLimiter: limiter(10, 10 * 60000, 'Too many attempts. Try again in 10 minutes.'),
  pollLimiter: limiter(900, 60000, 'Too many messages. Please wait a moment.'),
  publicLimiter: limiter(40, 60000, 'Too many messages. Please wait a moment.'),
};
