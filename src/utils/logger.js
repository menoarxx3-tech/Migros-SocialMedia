'use strict';
const fs = require('fs');
const path = require('path');
const paths = require('../config/paths');
const { isoDate, isoDateTime } = require('./index');

// Redact anything that looks like a credential before it reaches a log file.
const redact = (s) => String(s)
  .replace(/(Bearer\s+)[\w.\-]+/gi, '$1***')
  .replace(/\b(sk-|gsk_|hf_|AIza)[\w\-]{8,}/g, '$1***')
  .replace(/((?:access_token|client_secret|key|api_key)=)[^&\s"]+/gi, '$1***');

function write(level, msg, extra) {
  const line = redact(`${isoDateTime()} [${level}] ${msg}${extra ? ` ${extra instanceof Error ? extra.stack : JSON.stringify(extra)}` : ''}`);
  if (process.env.NODE_ENV !== 'test') (level === 'ERROR' ? console.error : console.log)(line);
  try { fs.appendFileSync(path.join(paths.root, 'logs', `app-${isoDate()}.log`), `${line}\n`); } catch { /* logging must never break the app */ }
}

module.exports = {
  redact,
  info: (m, e) => write('INFO', m, e),
  warn: (m, e) => write('WARN', m, e),
  error: (m, e) => write('ERROR', m, e),
  prune(days = 30) {
    const dir = path.join(paths.root, 'logs');
    const limit = Date.now() - days * 86400000;
    for (const f of fs.readdirSync(dir)) {
      const full = path.join(dir, f);
      if (/^app-.*\.log$/.test(f) && fs.statSync(full).mtimeMs < limit) fs.rmSync(full, { force: true });
    }
  },
};
