'use strict';
const { Store } = require('express-session');
const db = require('../models/db');

const TTL = 12 * 3600 * 1000;
module.exports = class SqliteStore extends Store {
  get(sid, cb) { try { const r = db.get('SELECT data, expires FROM sessions WHERE sid=?', sid); cb(null, r && r.expires > Date.now() ? JSON.parse(r.data) : null); } catch (e) { cb(e); } }

  set(sid, sess, cb) { try { const exp = sess.cookie?.expires ? new Date(sess.cookie.expires).getTime() : Date.now() + TTL; db.run('INSERT INTO sessions(sid,data,expires) VALUES(?,?,?) ON CONFLICT(sid) DO UPDATE SET data=excluded.data, expires=excluded.expires', [sid, JSON.stringify(sess), exp]); cb?.(null); } catch (e) { cb?.(e); } }

  touch(sid, sess, cb) { this.set(sid, sess, cb); }

  destroy(sid, cb) { try { db.run('DELETE FROM sessions WHERE sid=?', sid); cb?.(null); } catch (e) { cb?.(e); } }
};
module.exports.TTL = TTL;
