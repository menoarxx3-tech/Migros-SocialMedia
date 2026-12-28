'use strict';
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

class AppError extends Error {
  constructor(message, status = 400, code = 'BAD_REQUEST', details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

const pad = (n) => String(n).padStart(2, '0');
/** Local calendar date as YYYY-MM-DD (never UTC, so "today" matches the PC clock). */
const isoDate = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const isoDateTime = (d = new Date()) => `${isoDate(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
const parseDay = (s) => { const [y, m, d] = String(s).slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (s, n) => { const d = parseDay(s); d.setDate(d.getDate() + n); return isoDate(d); };
const dayDiff = (a, b) => Math.round((parseDay(b) - parseDay(a)) / 86400000);
const eachDay = (from, to) => { const out = []; for (let d = from; d <= to; d = addDays(d, 1)) out.push(d); return out; };

const round = (n, p = 2) => (n === null || n === undefined || !Number.isFinite(Number(n)) ? null : Math.round(Number(n) * 10 ** p) / 10 ** p);
const pct = (now, before) => (before ? round(((now - before) / Math.abs(before)) * 100, 1) : null);
const ratio = (a, b, p = 2) => (b ? round(a / b, p) : null);
const sum = (a) => a.reduce((x, y) => x + (Number(y) || 0), 0);
const mean = (a) => (a.length ? sum(a) / a.length : 0);
const stdev = (a) => { if (a.length < 2) return 0; const m = mean(a); return Math.sqrt(sum(a.map((x) => (x - m) ** 2)) / (a.length - 1)); };

const hash = (s) => crypto.createHash('sha1').update(String(s)).digest('hex');
const token = (n = 24) => crypto.randomBytes(n).toString('hex');
const fold = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const slug = (s) => fold(s).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'file';
const stamp = () => isoDateTime().replace(/[-: ]/g, '').replace(/^(\d{8})/, '$1-');

const parseJson = (s, fallback) => { try { return s === null || s === undefined || s === '' ? fallback : JSON.parse(s); } catch { return fallback; } };

/** Write via a temp file + rename so a crash never leaves a half-written file. */
function writeFileAtomic(file, data, opts) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${token(4)}.tmp`;
  try {
    fs.writeFileSync(tmp, data, opts);
    fs.renameSync(tmp, file);
  } catch (e) {
    fs.rmSync(tmp, { force: true });
    if (['EBUSY', 'EPERM', 'EACCES'].includes(e.code)) {
      throw new AppError(`"${path.basename(file)}" is open in another program or not writable. Close it and try again.`, 409, 'FILE_LOCKED');
    }
    throw e;
  }
}

/** Per-key async lock: operations on the same file are queued one after another. */
const locks = new Map();
function withLock(key, fn) {
  const prev = locks.get(key) || Promise.resolve();
  const run = prev.catch(() => {}).then(fn);
  const tail = run.catch(() => {});
  locks.set(key, tail);
  tail.then(() => { if (locks.get(key) === tail) locks.delete(key); });
  return run;
}

module.exports = {
  AppError, isoDate, isoDateTime, parseDay, addDays, dayDiff, eachDay, round, pct, ratio, sum, mean, stdev,
  hash, token, fold, slug, stamp, parseJson, writeFileAtomic, withLock,
};
