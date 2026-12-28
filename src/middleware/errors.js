'use strict';
const logger = require('../utils/logger');
const { AppError } = require('../utils');
const { translator } = require('../utils/i18n');

const notFound = (req, res, next) => next(new AppError('Page not found', 404, 'NOT_FOUND'));
// eslint-disable-next-line no-unused-vars
function handler(err, req, res, next) {
  let e = err;
  if (err.code === 'LIMIT_FILE_SIZE') e = new AppError('The file is larger than 50 MB.', 413, 'TOO_LARGE');
  else if (err.type === 'entity.parse.failed') e = new AppError('Invalid request data.', 400);
  else if (err.type === 'entity.too.large') e = new AppError('The request is too large.', 413, 'TOO_LARGE');
  else if (/UNIQUE constraint/.test(err.message || '')) e = new AppError('This record already exists.', 409, 'DUPLICATE');
  const known = e instanceof AppError;
  const status = known ? e.status : 500;
  if (!known) logger.error(`${req.method} ${req.path}`, err);
  if (res.headersSent) { res.end(); return; }
  const t = req.t || translator();
  const message = known ? t.error(e.message) : t('Something went wrong. Details are in the log file.');
  if (req.originalUrl.startsWith('/api/') || req.get('x-csrf-token')) {
    const details = e.details && Object.fromEntries(Object.entries(e.details).map(([k, v]) => [k, t(v)]));
    res.status(status).json({ error: { code: known ? e.code : 'INTERNAL', message, details } });
  } else if (res.page) res.status(status).page('errors/error', { title: String(status), status, message, bare: !req.user });
  else res.status(status).type('text').send(message);
}
module.exports = { notFound, handler };
