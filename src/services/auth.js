'use strict';
const crypto = require('crypto');
const { promisify } = require('util');
const db = require('../models/db');
const { AppError, isoDateTime } = require('../utils');

const scrypt = promisify(crypto.scrypt);
const PARAMS = { N: 32768, r: 8, p: 1, maxmem: 128 * 1024 * 1024 };

async function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const h = await scrypt(pw, salt, 64, PARAMS);
  return `scrypt$${PARAMS.N}$${salt.toString('base64')}$${h.toString('base64')}`;
}
async function verifyPassword(pw, stored) {
  const [, N, salt, h] = stored.split('$');
  const expected = Buffer.from(h, 'base64');
  const actual = await scrypt(pw, Buffer.from(salt, 'base64'), expected.length, { ...PARAMS, N: Number(N) });
  return crypto.timingSafeEqual(actual, expected);
}
function checkPassword(pw) {
  if (typeof pw !== 'string' || pw.length < 10) throw new AppError('The password needs at least 10 characters.', 422, 'VALIDATION', { password: 'At least 10 characters' });
}

const hasUsers = () => !!db.get('SELECT 1 x FROM users LIMIT 1');
const publicUser = (u) => u && ({ id: u.id, username: u.username, name: u.name, role: u.role, active: u.active, lang: u.lang, theme: u.theme, last_login: u.last_login, created_at: u.created_at });

async function createUser({ username, name, role, password }) {
  checkPassword(password);
  if (!/^[\w.@-]{3,60}$/.test(username || '')) throw new AppError('Username: 3-60 letters, digits or . _ - @', 422, 'VALIDATION', { username: 'Invalid username' });
  if (db.get('SELECT 1 x FROM users WHERE username=?', username)) throw new AppError('This username already exists.', 409, 'DUPLICATE', { username: 'Already exists' });
  const { id } = db.insert('users', { username, name: name || username, role, password_hash: await hashPassword(password) });
  return publicUser(db.byId('users', id));
}

let dummy;
async function login(username, password) {
  const u = db.get('SELECT * FROM users WHERE username=? AND active=1', String(username || ''));
  dummy ||= await hashPassword(crypto.randomBytes(8).toString('hex'));
  // Always run one hash so timing does not reveal whether the username exists.
  const ok = await verifyPassword(String(password || ''), u ? u.password_hash : dummy);
  if (!u || !ok) return null;
  db.update('users', u.id, { last_login: isoDateTime() });
  return publicUser(u);
}

/** Sign a user out everywhere, except optionally the session making the change. */
function dropSessions(userId, exceptSid) {
  for (const s of db.all('SELECT sid,data FROM sessions')) {
    if (s.sid !== exceptSid && JSON.parse(s.data).userId === userId) db.run('DELETE FROM sessions WHERE sid=?', s.sid);
  }
}
async function setPassword(id, password, exceptSid) {
  checkPassword(password);
  db.update('users', id, { password_hash: await hashPassword(password) });
  dropSessions(id, exceptSid);
}

module.exports = { hashPassword, verifyPassword, hasUsers, publicUser, createUser, login, setPassword, dropSessions };
