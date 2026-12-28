'use strict';
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

const APP_ROOT = path.resolve(__dirname, '../..');
if (process.env.NODE_ENV !== 'test') require('dotenv').config({ path: path.join(APP_ROOT, '.env'), quiet: true });

// .local holds machine-specific files: the encryption key and the pointer to the storage folder.
// It lives outside the storage root so that backups never contain the key that opens their secrets.
const LOCAL_DIR = process.env.LOCAL_DIR || path.join(APP_ROOT, '.local');
fs.mkdirSync(LOCAL_DIR, { recursive: true });

function keyFromFile(name) {
  const file = path.join(LOCAL_DIR, name);
  if (fs.existsSync(file)) return fs.readFileSync(file, 'utf8').trim();
  const value = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(file, value, { mode: 0o600 });
  return value;
}

module.exports = {
  APP_ROOT,
  LOCAL_DIR,
  port: Number(process.env.PORT) || 3000,
  host: process.env.HOST || '127.0.0.1',
  allowedHosts: (process.env.ALLOWED_HOSTS || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean),
  appSecret: process.env.APP_SECRET || keyFromFile('master.key'),
  sessionSecret: process.env.SESSION_SECRET || keyFromFile('session.key'),
  pythonBin: process.env.PYTHON_BIN || (process.platform === 'win32' ? 'python' : 'python3'),
  metaGraphVersion: process.env.META_GRAPH_VERSION || 'v24.0',
  maxUploadBytes: 50 * 1024 * 1024,
};
