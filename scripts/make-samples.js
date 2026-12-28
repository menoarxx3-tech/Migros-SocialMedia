'use strict';
// Writes fictional import files to /samples so every import type can be tried: npm run samples
const fs = require('fs');
const path = require('path');
const { toBuffer, col } = require('../src/services/storage/workbooks');
const { addDays, isoDate } = require('../src/utils');

const dir = path.join(__dirname, '..', 'samples');
fs.mkdirSync(dir, { recursive: true });
let s = 20260; const rnd = () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; }; const pick = (a) => a[Math.floor(rnd() * a.length)];
const dmy = (d) => d.split('-').reverse().join('.'); const dec = (n) => n.toFixed(2).replace('.', ',');
const csv = (name, head, rows) => fs.writeFileSync(path.join(dir, name), `\ufeff${[head, ...rows].map((r) => r.map((v) => (/[;"\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : v)).join(';')).join('\r\n')}\r\n`);
const xlsx = async (name, heads, rows) => fs.writeFileSync(path.join(dir, name), await toBuffer({ cols: heads.map((h, i) => col(h, `c${i}`, 20)) }, rows.map((r) => Object.fromEntries(r.map((v, i) => [`c${i}`, v])))));

const P = [['TEST-101', 'Ujë Shembull 0.5L', 'Marka Test', 'Pije', 0.35, 0.2, 60], ['TEST-102', 'Lëng Shembull Mollë 1L', 'Marka Test', 'Pije', 1.45, 0.95, 25], ['TEST-201', 'Kafe Shembull 200g', 'Kafe Test', 'Kafe', 2.9, 1.9, 18], ['TEST-301', 'Biskota Shembull 150g', 'Snack Test', 'Snack', 0.95, 0.55, 32], ['TEST-302', 'Çips Shembull 100g', 'Snack Test', 'Snack', 1.1, 0.65, 28], ['TEST-401', 'Detergjent Shembull 1L', 'Pastrim Test', 'Pastrim', 3.6, 2.4, 9]];
const B = ['Dega Test Veri', 'Dega Test Jug']; const to = addDays(isoDate(), -1); const DAYS = 120;

async function main() {
  const sales = []; let doc = 1000;
  for (let i = DAYS - 1; i >= 0; i -= 1) { const d = addDays(to, -i); const wk = [1.3, 0.85, 0.9, 0.95, 1, 1.15, 1.35][new Date(`${d}T12:00:00`).getDay()]; for (const b of B) for (const p of P) { const drop = p[0] === 'TEST-302' && i < 20 ? 0.55 : 1; const q = Math.max(1, Math.round(p[6] * wk * drop * (b === B[0] ? 1.2 : 0.8) * (0.8 + rnd() * 0.4))); doc += 1; sales.push([dmy(d), `T${doc}`, p[0], p[1], p[2], p[3], b, q, dec(q * p[4])]); } }
  csv('shitjet.csv', ['Data', 'Nr. fature', 'Kodi', 'Produkti', 'Marka', 'Kategoria', 'Dega', 'Sasia', 'Vlera'], sales);
  await xlsx('produktet.xlsx', ['Kodi', 'Produkti', 'Marka', 'Kategoria', 'Çmimi', 'Kosto'], P.map((p) => p.slice(0, 6)));
  await xlsx('stoku.xlsx', ['Kodi', 'Produkti', 'Dega', 'Stoku', 'Minimumi', 'Skadenca'], B.flatMap((b) => P.map((p) => [p[0], p[1], b, Math.round(p[6] * (4 + rnd() * 20)), p[6] * 5, addDays(to, 15 + Math.floor(rnd() * 300))])));
  await xlsx('deget.xlsx', ['Dega', 'Qyteti', 'Adresa', 'Telefoni', 'Orari'], [[B[0], 'Qyteti Shembull', 'Rruga Test 1', '000 000 001', 'E hënë–E diel 08:00–22:00'], [B[1], 'Qyteti Shembull', 'Rruga Test 2', '000 000 002', 'E hënë–E shtunë 08:00–21:00']]);
  csv('marketingu.csv', ['Data', 'Kanali', 'Përshkrimi', 'Shuma'], Array.from({ length: 12 }, (_, i) => ['Facebook', 'Instagram', 'Radio'].map((c) => [dmy(addDays(to, -i * 10)), c, `Reklamë test ${c}`, dec(40 + rnd() * 90)])).flat());
  csv('fushatat.csv', ['Data', 'Fushata', 'Kreativi', 'Kanali', 'Shfaqje', 'Klikime', 'Angazhime', 'Konvertime', 'Kosto', 'Të ardhura'], Array.from({ length: 21 }, (_, i) => ['A', 'B', 'C'].map((v) => { const im = Math.round(2500 + rnd() * 1500); const ck = Math.round(im * ({ A: 0.015, B: 0.023, C: 0.016 }[v] + rnd() * 0.003)); const cv = Math.round(ck * 0.08); return [dmy(addDays(to, -i)), 'Fushata Test', v, 'Facebook', im, ck, Math.round(im * 0.04), cv, dec(ck * 0.24), dec(cv * 7.5)]; })).flat());
  csv('rrjetet-sociale.csv', ['Data', 'Ora', 'Platforma', 'ID e postimit', 'Teksti', 'Lloji', 'Shtrirja', 'Shikime', 'Pëlqime', 'Komente', 'Shpërndarje', 'Klikime'], Array.from({ length: 40 }, (_, i) => { const r = Math.round(800 + rnd() * 4000); return [dmy(addDays(to, -i * 2)), pick(['09:30', '12:00', '18:30', '20:00']), pick(['Facebook', 'Instagram', 'TikTok']), `test-${i + 1}`, `Postim test ${i + 1} #shembull #${pick(['oferta', 'receta', 'kafe'])}`, pick(['Reel', 'Foto', 'Video']), r, Math.round(r * 0.6), Math.round(r * (0.02 + rnd() * 0.05)), Math.round(r * 0.004), Math.round(r * 0.003), Math.round(r * 0.01)]; }));
  await xlsx('konkurrentet.xlsx', ['Konkurrenti', 'Produkti', 'Çmimi', 'Promocion', 'Data'], ['Konkurrent Test 1', 'Konkurrent Test 2'].flatMap((c) => P.map((p) => [c, p[1], Math.round(p[4] * (0.88 + rnd() * 0.22) * 100) / 100, rnd() > 0.8 ? 'po' : 'jo', addDays(to, -3)])));
  fs.writeFileSync(path.join(dir, 'pyetje-te-shpeshta.txt'), 'PYETJE TË SHPESHTA (dokument test, rregulla fiktive)\n\nKthimi i produkteve\nProduktet e pahapura mund të kthehen brenda 7 ditëve me kuponin fiskal. Produktet ushqimore të freskëta nuk kthehen.\n\nPorositë me shumicë\nPorositë me shumicë pranohen nga 10 karton e lart. Dorëzimi bëhet brenda 2 ditëve pune.\n\nMënyrat e pagesës\nPranohen para në dorë dhe karta bankare.\n');
  console.log(`Sample files written to ${dir}`);
}
main().catch((e) => { console.error(e); process.exit(1); });
