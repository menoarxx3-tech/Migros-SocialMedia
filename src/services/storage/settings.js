'use strict';
const fs = require('fs');
const paths = require('../../config/paths');
const { writeFileAtomic } = require('../../utils');

const DEFAULTS = {
  dataMode: 'demo', // 'demo' = sample rows only, 'live' = imported company rows only
  language: 'sq',
  theme: 'dark',
  currency: 'EUR',
  company: { name: '', industry: 'FMCG distribution & retail', address: '', phone: '', email: '', website: '' },
  alerts: { dropPct: 20, minUnits: 20, expiryDays: 30 },
  forecast: { reviewDays: 7, defaultLeadDays: 7, serviceZ: 1.65 },
  support: { mode: 'approve', greeting: '' },
  backup: { keep: 10 },
  roles: null, // role -> permission list; null = defaults from middleware/permissions
};

const file = () => paths.resolve('config', 'settings.json');
let cache = null;

const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
const merge = (a, b) => {
  const out = { ...a };
  for (const [k, v] of Object.entries(b || {})) out[k] = isObj(a?.[k]) && isObj(v) ? merge(a[k], v) : v;
  return out;
};

function load() {
  if (cache) return cache;
  let saved = {};
  if (fs.existsSync(file())) {
    try { saved = JSON.parse(fs.readFileSync(file(), 'utf8')); } catch {
      fs.copyFileSync(file(), `${file()}.corrupt`);
    }
  }
  cache = merge(DEFAULTS, saved);
  return cache;
}
function save(patch) {
  cache = merge(load(), patch);
  writeFileAtomic(file(), JSON.stringify(cache, null, 2));
  return cache;
}
function init() { load(); if (!fs.existsSync(file())) save({}); }

module.exports = { load, save, init, reset: () => { cache = null; }, isDemo: () => (load().dataMode === 'demo' ? 1 : 0) };
