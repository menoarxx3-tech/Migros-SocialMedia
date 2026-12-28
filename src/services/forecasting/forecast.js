'use strict';
const { spawn } = require('child_process');
const path = require('path');
const db = require('../../models/db');
const settings = require('../storage/settings');
const { pythonBin, APP_ROOT } = require('../../config');
const { AppError, addDays, eachDay, isoDate, dayDiff, mean, sum, stdev, round } = require('../../utils');

// ---------- Statistical methods: each returns `h` future values ----------
const METHODS = {
  moving_average: (y, h) => Array(h).fill(mean(y.slice(-14))),
  exponential_smoothing: (y, h) => {
    let best = { e: Infinity, l: mean(y) };
    for (let a = 0.05; a <= 0.6; a += 0.05) {
      let l = mean(y.slice(0, 7)); let e = 0;
      for (const v of y) { e += (v - l) ** 2; l += a * (v - l); }
      if (e < best.e) best = { e, l };
    }
    return Array(h).fill(best.l);
  },
  seasonal_smoothing: (y, h) => { // additive Holt-Winters with a damped trend and weekly season
    const m = 7;
    if (y.length < 3 * m) return null;
    const run = (al, be, ga) => {
      let l = mean(y.slice(0, m)); let b = (mean(y.slice(m, 2 * m)) - l) / m; const phi = 0.95;
      const s = y.slice(0, m).map((v) => v - l); let e = 0;
      for (let i = m; i < y.length; i += 1) {
        const f = l + phi * b + s[i % m]; e += (y[i] - f) ** 2;
        const l0 = l; l = al * (y[i] - s[i % m]) + (1 - al) * (l + phi * b); b = be * (l - l0) + (1 - be) * phi * b; s[i % m] = ga * (y[i] - l) + (1 - ga) * s[i % m];
      }
      return { e, f: Array.from({ length: h }, (_, k) => { let t = 0; for (let j = 1; j <= k + 1; j += 1) t += phi ** j; return l + t * b + s[(y.length + k) % m]; }) };
    };
    let best = null;
    for (const al of [0.1, 0.2, 0.4]) for (const be of [0.01, 0.05]) for (const ga of [0.05, 0.15, 0.3]) { const r = run(al, be, ga); if (!best || r.e < best.e) best = r; }
    return best.f;
  },
};
const clamp = (a) => a.map((v) => Math.max(0, v));

/** Rolling-origin backtest: weighted absolute percentage error over the last folds. */
function backtest(fn, y, h) {
  let err = 0; let act = 0; const res = [];
  for (let k = 3; k >= 1; k -= 1) {
    const cut = y.length - k * h;
    if (cut < 21) continue;
    const f = fn(y.slice(0, cut), h);
    if (!f) return null;
    clamp(f).forEach((v, i) => { const a = y[cut + i]; err += Math.abs(a - v); act += a; res.push(a - v); });
  }
  return act ? { wape: (err / act) * 100, sd: stdev(res) } : null;
}

/** Daily units with zero-filled gaps, ending at the last date in the dataset. */
function history({ product, category, branch } = {}, days = 365) {
  const demo = settings.isDemo();
  const last = db.get('SELECT MAX(date) d FROM sales WHERE is_demo=?', demo).d;
  if (!last) return { dates: [], y: [] };
  // Today's figures are still incomplete, so the history ends yesterday when data is up to date.
  const end = last >= isoDate() ? addDays(isoDate(), -1) : last;
  const c = ['s.is_demo=?', 's.date BETWEEN ? AND ?']; const p = [demo, addDays(end, -(days - 1)), end];
  if (product) { c.push('s.product_id=?'); p.push(Number(product)); }
  if (category) { c.push('p.category=?'); p.push(category); }
  if (branch) { c.push('s.branch_id=?'); p.push(Number(branch)); }
  const rows = db.all(`SELECT s.date, SUM(s.quantity) q FROM sales s JOIN products p ON p.id=s.product_id WHERE ${c.join(' AND ')} GROUP BY s.date ORDER BY s.date`, p);
  if (!rows.length) return { dates: [], y: [] };
  const m = new Map(rows.map((r) => [r.date, r.q]));
  const dates = eachDay(rows[0].date, end);
  return { dates, y: dates.map((d) => m.get(d) || 0) };
}

function confidence(wape, n) {
  if (wape === null || n < 42) return 'low';
  if (wape <= 20 && n >= 90) return 'high';
  return wape <= 40 ? 'medium' : 'low';
}

function statistical(y, h, method = 'auto') {
  const testH = Math.min(h, 14);
  const names = method === 'auto' ? Object.keys(METHODS) : [method];
  const scored = names.map((name) => ({ name, bt: backtest(METHODS[name], y, testH) })).filter((x) => METHODS[x.name](y, 1));
  if (!scored.length) throw new AppError('This method needs at least 21 days of history.', 422, 'NOT_ENOUGH_DATA');
  scored.sort((a, b) => (a.bt?.wape ?? 1e9) - (b.bt?.wape ?? 1e9));
  const best = scored[0];
  return { method: best.name, values: clamp(METHODS[best.name](y, h)), wape: best.bt ? round(best.bt.wape, 1) : null, sd: best.bt?.sd ?? stdev(y), compared: scored.map((s) => ({ method: s.name, wape: s.bt ? round(s.bt.wape, 1) : null })) };
}

function python(payload) {
  return new Promise((resolve, reject) => {
    const p = spawn(pythonBin, [path.join(APP_ROOT, 'python', 'forecast.py')], { windowsHide: true });
    let out = ''; let err = '';
    const timer = setTimeout(() => p.kill(), 60000);
    p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { err += d; });
    p.on('error', () => { clearTimeout(timer); reject(new AppError('Python was not found. Install Python 3 or set PYTHON_BIN in .env.', 409, 'PYTHON_MISSING')); });
    p.on('close', () => {
      clearTimeout(timer);
      let r; try { r = JSON.parse(out); } catch { return reject(new AppError(`The Python model failed: ${err.trim().split('\n').pop() || 'no output'}`, 502, 'PYTHON_FAILED')); }
      return r.error ? reject(new AppError(r.error, r.code === 'missing' ? 409 : 502, r.code === 'missing' ? 'PYTHON_MISSING' : 'PYTHON_FAILED')) : resolve(r);
    });
    p.stdin.on('error', () => {});
    p.stdin.end(JSON.stringify(payload));
  });
}

async function forecast({ product, category, branch, horizon = 30, method = 'auto' }) {
  const h = Math.min(Math.max(Number(horizon) || 30, 7), 90);
  const { dates, y } = history({ product, category, branch });
  if (y.length < 14 || !sum(y)) throw new AppError('Not enough sales history. At least 14 days of sales are needed.', 422, 'NOT_ENOUGH_DATA');
  let r;
  if (method === 'python') r = await python({ y, horizon: h });
  else { if (method !== 'auto' && !METHODS[method]) throw new AppError('Unknown forecasting method'); r = statistical(y, h, method); }
  const end = dates[dates.length - 1];
  const points = r.values.map((v, i) => {
    const band = 1.28 * r.sd * Math.sqrt(1 + i * 0.03);
    return { date: addDays(end, i + 1), value: round(v, 1), low: round(r.lower ? Math.max(0, r.lower[i]) : Math.max(0, v - band), 1), high: round(r.upper ? r.upper[i] : v + band, 1) };
  });
  return {
    method: r.method, wape: r.wape, compared: r.compared || [], confidence: confidence(r.wape, y.length), historyDays: y.length, dataUntil: end, staleDays: Math.max(0, dayDiff(end, isoDate()) - 1), total: round(sum(r.values)),
    history: dates.slice(-90).map((d, i, a) => ({ date: d, value: y[y.length - a.length + i] })), points, seasonality: seasonality(dates, y),
  };
}

const index = (pairs, keys, min) => { const all = mean(pairs.map((p) => p[1])); return keys.map((k) => { const v = pairs.filter((p) => p[0] === k).map((p) => p[1]); return v.length >= min && all ? round((mean(v) / all) * 100, 0) : null; }); };
/** Index 100 = average day. Month index appears only for months that are present in the history. */
function seasonality(dates, y) {
  const d = dates.map((s) => new Date(`${s}T12:00:00`));
  return { weekday: index(d.map((x, i) => [(x.getDay() + 6) % 7, y[i]]), [0, 1, 2, 3, 4, 5, 6], 3), month: index(d.map((x, i) => [x.getMonth(), y[i]]), [...Array(12).keys()], 20), fullYear: dates.length >= 360 };
}

module.exports = { forecast, statistical, history, METHODS, backtest, confidence };
