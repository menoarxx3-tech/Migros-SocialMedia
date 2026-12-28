'use strict';
const crypto = require('crypto');
const db = require('../../models/db');
const { appSecret } = require('../../config');

// AES-256-GCM; the key is derived from APP_SECRET or from .local/master.key, never stored beside the data.
let key;
const getKey = () => (key ||= crypto.scryptSync(appSecret, 'migros-ai-hub.secrets.v1', 32));

function set(name, value) {
  if (!value) return remove(name);
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', getKey(), iv);
  const data = Buffer.concat([c.update(String(value), 'utf8'), c.final()]);
  const packed = [iv, c.getAuthTag(), data].map((b) => b.toString('base64')).join('.');
  db.run("INSERT INTO secrets(name,value) VALUES(?,?) ON CONFLICT(name) DO UPDATE SET value=excluded.value, updated_at=datetime('now','localtime')", [name, packed]);
  return undefined;
}

/** Returns null when missing or when it was encrypted on another machine (key mismatch). */
function get(name) {
  const row = db.get('SELECT value FROM secrets WHERE name=?', name);
  if (!row) return null;
  try {
    const [iv, tag, data] = row.value.split('.').map((s) => Buffer.from(s, 'base64'));
    const d = crypto.createDecipheriv('aes-256-gcm', getKey(), iv);
    d.setAuthTag(tag);
    return Buffer.concat([d.update(data), d.final()]).toString('utf8');
  } catch { return null; }
}

const has = (name) => get(name) !== null;
const remove = (name) => { db.run('DELETE FROM secrets WHERE name=?', name); };

module.exports = { set, get, has, remove };
