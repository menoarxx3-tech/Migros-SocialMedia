'use strict';
const fs = require('fs');
const path = require('path');
const settings = require('../services/storage/settings');

// English text is the key; locales/<lang>.json maps it to the translation. Add a language = add a file here.
const DIR = path.resolve(__dirname, '../../locales');
const LANGS = { sq: 'Shqip', en: 'English' };
const LOCALES = { sq: 'sq-AL', en: 'en-GB' };
const dict = {};
for (const l of Object.keys(LANGS)) { const f = path.join(DIR, `${l}.json`); dict[l] = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : {}; }

const PROVIDER_ERRORS = ['The provider rejected the API key', 'Model or endpoint not found', 'Rate limit or quota reached', 'No service is answering at this address', 'The provider did not answer in time', 'The provider returned an error'];

const fill = (s, p) => (p ? s.replace(/\{(\w+)\}/g, (m, k) => (p[k] ?? m)) : s);
const translate = (lang, key, params) => fill(dict[lang]?.[key] ?? key, params);

function translator(lang) {
  const l = LANGS[lang] ? lang : settings.load().language;
  const loc = LOCALES[l] || 'en-GB';
  const num = l === 'sq' ? 'de-DE' : loc; // the same 1.234,5 pattern the browser uses
  const t = (key, params) => translate(l, key, params);
  /** Provider errors carry variable details, so only their known opening phrase is translated. */
  t.error = (msg) => (dict[l]?.[msg] ? t(msg) : PROVIDER_ERRORS.reduce((s, p) => s.replaceAll(p, t(p)), String(msg ?? '')));
  t.date = (s) => (s ? String(s).slice(0, 10).split('-').reverse().join('.') : '–');
  t.lang = l;
  t.locale = loc;
  t.num = (n, d = 0) => (n === null || n === undefined ? '–' : new Intl.NumberFormat(num, { maximumFractionDigits: d }).format(n));
  t.money = (n, d = 0) => (n === null || n === undefined ? '–' : new Intl.NumberFormat(num, { style: 'currency', currency: settings.load().currency, maximumFractionDigits: d, minimumFractionDigits: d }).format(n));
  t.pct = (n, sign = true) => (n === null || n === undefined ? '–' : `${sign && n > 0 ? '+' : ''}${new Intl.NumberFormat(num, { maximumFractionDigits: 1 }).format(n)}%`);
  return t;
}

module.exports = { translator, translate, LANGS, LOCALES, dict };
