'use strict';
const { DatabaseSync } = require('node:sqlite');
const fs = require('fs');
const paths = require('../config/paths');
const { SCHEMA, MIGRATIONS } = require('./schema');

let conn = null;
let cache = new Map();

function open() {
  if (conn) return;
  paths.ensure();
  conn = new DatabaseSync(paths.db);
  conn.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA synchronous = NORMAL;');
  conn.exec(SCHEMA);
  let { user_version: v } = conn.prepare('PRAGMA user_version').get();
  for (; v < MIGRATIONS.length; v += 1) { conn.exec(MIGRATIONS[v]); conn.exec(`PRAGMA user_version = ${v + 1}`); }
}

function close() {
  if (!conn) return;
  cache = new Map();
  conn.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  conn.close();
  conn = null;
}

function stmt(sql) {
  open();
  let s = cache.get(sql);
  if (!s) {
    s = conn.prepare(sql);
    if (cache.size > 500) cache.clear();
    cache.set(sql, s);
  }
  return s;
}

const args = (p) => (Array.isArray(p) ? p : p === undefined ? [] : [p]);
// node:sqlite returns null-prototype rows; plain objects are friendlier for EJS and JSON.
const all = (sql, p) => stmt(sql).all(...args(p)).map((r) => ({ ...r }));
const get = (sql, p) => { const r = stmt(sql).get(...args(p)); return r ? { ...r } : undefined; };
const run = (sql, p) => { const r = stmt(sql).run(...args(p)); return { changes: Number(r.changes), id: Number(r.lastInsertRowid) }; };
const exec = (sql) => { open(); conn.exec(sql); };

let depth = 0;
/** Synchronous transaction; nested calls join the outer one. */
function tx(fn) {
  if (depth) return fn();
  exec('BEGIN IMMEDIATE');
  depth = 1;
  try { const r = fn(); conn.exec('COMMIT'); return r; } catch (e) { conn.exec('ROLLBACK'); throw e; } finally { depth = 0; }
}

const clean = (v) => (v === undefined ? null : typeof v === 'boolean' ? Number(v) : v !== null && typeof v === 'object' && !Buffer.isBuffer(v) && !(v instanceof Uint8Array) ? JSON.stringify(v) : v);
const ident = (s) => { if (!/^[a-z_]+$/i.test(s)) throw new Error(`Bad identifier ${s}`); return s; };

function insert(table, row, { ignore = false } = {}) {
  const keys = Object.keys(row).map(ident);
  return run(`INSERT ${ignore ? 'OR IGNORE ' : ''}INTO ${ident(table)} (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`, keys.map((k) => clean(row[k])));
}
function update(table, id, row) {
  const keys = Object.keys(row).map(ident);
  if (!keys.length) return { changes: 0 };
  return run(`UPDATE ${ident(table)} SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`, [...keys.map((k) => clean(row[k])), id]);
}
const remove = (table, id) => run(`DELETE FROM ${ident(table)} WHERE id = ?`, id);
const byId = (table, id) => get(`SELECT * FROM ${ident(table)} WHERE id = ?`, id);

/** Consistent snapshot of the live database into a new file. */
function snapshot(file) {
  open();
  fs.rmSync(file, { force: true });
  conn.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
}
function integrity(file) {
  const d = new DatabaseSync(file, { readOnly: true });
  try {
    const ok = d.prepare('PRAGMA integrity_check').get().integrity_check === 'ok';
    return ok && !!d.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='sales'").get();
  } finally { d.close(); }
}

module.exports = { open, close, all, get, run, exec, tx, insert, update, remove, byId, snapshot, integrity };
