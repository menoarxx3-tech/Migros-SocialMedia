'use strict';
// Lists interface texts that have no Albanian translation: node scripts/check-i18n.js
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
const files = ['src', 'views', 'public/js'].flatMap((d) => walk(path.join(root, d))).filter((f) => /\.(js|ejs)$/.test(f));
const keys = new Set();
const STR = "'((?:[^'\\\\]|\\\\.)+)'";
const add = (s) => keys.add(s.replace(/\\(.)/g, '$1'));
for (const f of files) {
  const s = fs.readFileSync(f, 'utf8');
  for (const m of s.matchAll(new RegExp(`\\bt\\(\\s*${STR}`, 'g'))) add(m[1]);
  for (const m of s.matchAll(/\bt\("([^"]+)"/g)) add(m[1]);
  for (const m of s.matchAll(new RegExp(`\\? ${STR} : ${STR}`, 'g'))) if (/\bt\([^)]*$/.test(s.slice(Math.max(0, m.index - 60), m.index))) { add(m[1]); add(m[2]); }
  if (f.includes(`${path.sep}src${path.sep}`)) {
    for (const m of s.matchAll(new RegExp(`(?:AppError|notConfigured|activity\\([^,]+,|label:|title:|limiter\\([^,]+, [^,]+,)\\(?\\s*${STR}`, 'g'))) add(m[1]);
    for (const m of s.matchAll(new RegExp(`(?:fail\\(|num\\()${STR}`, 'g'))) add(m[1]);
  }
}
module.exports = { keys };
if (require.main === module) {
  const sq = JSON.parse(fs.readFileSync(path.join(root, 'locales/sq.json'), 'utf8'));
  const missing = [...keys].filter((k) => !(k in sq) && /[a-z]{2}/.test(k)).sort();
  console.log(JSON.stringify(missing, null, 0)); console.error(`${missing.length} missing of ${keys.size}`);
}
