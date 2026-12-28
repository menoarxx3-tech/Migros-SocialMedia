'use strict';
const fs = require('fs');
const ExcelJS = require('exceljs');
const PDFDocument = require('pdfkit');
const db = require('../../models/db');
const paths = require('../../config/paths');
const { styleHeader, safeCell } = require('../storage/workbooks');
const { AppError, stamp, slug, writeFileAtomic, token } = require('../../utils');

const FORMATS = { pdf: ['exports/pdf', 'application/pdf'], xlsx: ['exports/excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'], csv: ['exports/reports', 'text/csv; charset=utf-8'], json: ['exports/reports', 'application/json'] };
const show = (v, fmt, t) => (v === null || v === undefined ? '–' : fmt === 'money' ? t.money(v) : fmt === 'num' ? t.num(v) : fmt === 'pct' ? t.pct(v) : fmt === 'share' ? `${t.num(v, 1)}%` : String(v));
const demoLabel = (r, t) => (r.dataMode === 'demo' ? t('DEMO – sample data, not real company figures') : null);

async function xlsx(r, t) {
  const wb = new ExcelJS.Workbook(); wb.creator = 'MIGROS AI HUB';
  const s = wb.addWorksheet(t('Summary').slice(0, 31)); s.columns = [{ width: 44 }, { width: 22 }, { width: 16 }];
  s.addRow([r.title]).font = { bold: true, size: 16, color: { argb: 'FF1E3A8A' } };
  s.addRow([`${r.company ? `${r.company} · ` : ''}${t.date(r.from)} – ${t.date(r.to)}`]);
  if (demoLabel(r, t)) s.addRow([demoLabel(r, t)]).font = { bold: true, color: { argb: 'FFB45309' } };
  s.addRow([]);
  const names = new Set([s.name.toLowerCase()]);
  for (const x of r.sections) {
    if (x.kpis) { s.addRow([x.title]).font = { bold: true, size: 12 }; x.kpis.forEach((k) => s.addRow([k.label, k.value, k.change === undefined ? '' : t.pct(k.change)])); s.addRow([]); } else if (x.list) { s.addRow([x.title]).font = { bold: true, size: 12 }; x.list.forEach((l) => { const row = s.addRow([safeCell(`• ${l}`)]); s.mergeCells(row.number, 1, row.number, 3); row.getCell(1).alignment = { wrapText: true, vertical: 'top' }; row.height = 15 * Math.max(1, Math.ceil(l.length / 85)); }); s.addRow([]); } else {
      const table = x.table || { cols: [{ key: 'label', label: t('Name'), w: 3 }, { key: 'value', label: t('Value'), fmt: x.fmt }], rows: x.bars };
      let n = x.title.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31); for (let i = 2; names.has(n.toLowerCase()); i += 1) n = `${x.title.slice(0, 27)} ${i}`; names.add(n.toLowerCase());
      const ws = wb.addWorksheet(n);
      ws.columns = table.cols.map((c) => ({ header: c.label, key: c.key, width: Math.max(14, (c.w || 1) * 12), style: { numFmt: { money: '#,##0.00', num: '#,##0', pct: '0.0"%"', share: '0.0"%"' }[c.fmt] || 'General' } }));
      table.rows.forEach((row) => ws.addRow(Object.fromEntries(table.cols.map((c) => [c.key, safeCell(row[c.key] ?? null)]))));
      styleHeader(ws);
    }
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}
function csv(r, t) {
  const q = (v) => { const s = String(safeCell(v ?? '')); return /[",;\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const out = [[r.title], [t('Period'), r.from, r.to]]; if (demoLabel(r, t)) out.push([demoLabel(r, t)]);
  for (const x of r.sections) {
    out.push([], [x.title]);
    if (x.kpis) x.kpis.forEach((k) => out.push([k.label, k.value, k.change === undefined ? '' : t.pct(k.change)]));
    else if (x.list) x.list.forEach((l) => out.push([l]));
    else if (x.bars) x.bars.forEach((b) => out.push([b.label, b.value]));
    else { out.push(x.table.cols.map((c) => c.label)); x.table.rows.forEach((row) => out.push(x.table.cols.map((c) => row[c.key]))); }
  }
  return Buffer.from(`\uFEFF${out.map((l) => l.map(q).join(',')).join('\r\n')}`, 'utf8');
}

// Standard PDF fonts cover Western European characters (incl. ë and ç); the rest is mapped or dropped.
const ansi = (s) => String(s).replace(/→/g, '->').replace(/[−‑]/g, '-').replace(/÷/g, '/').replace(/[\u00a0\u202f\u2009]/g, ' ').replace(/[^\x20-\x7e\u00a1-\u00ff–—‘’“”•…€]/g, '');
function pdf(r, t) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margins: { top: 48, bottom: 48, left: 46, right: 46 }, bufferPages: true, info: { Title: ansi(r.title), Creator: 'MIGROS AI HUB' } });
    const chunks = []; doc.on('data', (d) => chunks.push(d)); doc.on('end', () => resolve(Buffer.concat(chunks))); doc.on('error', reject);
    const X = 46; const W = doc.page.width - 92; const bottom = () => doc.page.height - 64;
    const need = (h) => { if (doc.y + h > bottom()) { doc.addPage(); doc.y = 48; } };
    const text = (s, x, y, o = {}) => doc.text(ansi(s), x, y, { lineBreak: false, ellipsis: true, height: 12, ...o });
    doc.rect(0, 0, doc.page.width, 112).fill('#0b1330'); doc.rect(0, 109, doc.page.width, 3).fill('#6d5df6');
    doc.fillColor('#9db4ff').font('Helvetica-Bold').fontSize(9).text('MIGROS AI HUB', X, 32, { characterSpacing: 1.5 });
    doc.fillColor('#fff').fontSize(22).text(ansi(r.title), X, 48); doc.font('Helvetica').fontSize(10).fillColor('#cbd5f5').text(ansi(`${r.company ? `${r.company}  |  ` : ''}${t.date(r.from)} – ${t.date(r.to)}   |   ${t('Compared with')} ${t.date(r.previous[0])} – ${t.date(r.previous[1])}`), X, 80);
    doc.y = 128;
    if (demoLabel(r, t)) { doc.roundedRect(X, doc.y, W, 22, 4).fill('#fef3c7'); doc.fillColor('#92400e').font('Helvetica-Bold').fontSize(9).text(ansi(demoLabel(r, t)), X + 10, doc.y + 7); doc.y += 16; }
    const heading = (s) => { need(64); doc.fillColor('#1e3a8a').font('Helvetica-Bold').fontSize(12.5).text(ansi(s), X, doc.y + 12); doc.y += 6; };
    for (const x of r.sections) {
      heading(x.title);
      if (x.note) { doc.fillColor('#64748b').font('Helvetica-Oblique').fontSize(8.5).text(ansi(x.note), X, doc.y, { width: W }); doc.y += 4; }
      if (x.kpis) {
        const bw = (W - 24) / 4;
        for (let i = 0; i < x.kpis.length; i += 4) {
          need(56); const y = doc.y;
          x.kpis.slice(i, i + 4).forEach((k, j) => {
            const bx = X + j * (bw + 8); doc.roundedRect(bx, y, bw, 48, 5).fill('#f1f5fd');
            doc.fillColor('#64748b').font('Helvetica').fontSize(8); text(k.label, bx + 8, y + 7, { width: bw - 14 });
            doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(12); text(k.value, bx + 8, y + 18, { width: bw - 14, height: 16 });
            if (k.change !== undefined && k.change !== null) { doc.fillColor(k.change >= 0 ? '#047857' : '#b91c1c').font('Helvetica').fontSize(8); text(t.pct(k.change), bx + 8, y + 35, { width: bw - 14 }); }
          });
          doc.y = y + 56;
        }
      } else if (x.bars) {
        const max = Math.max(...x.bars.map((b) => b.value), 1);
        for (const b of x.bars) { need(18); const y = doc.y; doc.fillColor('#334155').font('Helvetica').fontSize(8.5); text(b.label, X, y + 3, { width: 128 }); doc.roundedRect(X + 135, y + 1, Math.max(2, (W - 225) * (b.value / max)), 11, 2).fill('#2f6fed'); doc.fillColor('#0f172a'); text(show(b.value, x.fmt, t), X + W - 85, y + 3, { width: 85, align: 'right' }); doc.y = y + 17; }
        if (!x.bars.length) doc.fillColor('#64748b').font('Helvetica').fontSize(9).text(ansi(t('No data in this period.')), X, doc.y);
      } else if (x.list) {
        doc.font('Helvetica').fontSize(9.5);
        for (const l of x.list) { const s = ansi(l); const h = doc.font('Helvetica').fontSize(9.5).heightOfString(s, { width: W - 14 }); need(h + 6); const y = doc.y; doc.circle(X + 3, y + 5, 1.6).fill('#6d5df6'); doc.fillColor('#1e293b').font('Helvetica').fontSize(9.5).text(s, X + 14, y, { width: W - 14 }); doc.y = y + h + 5; }
      } else {
        const { cols, rows } = x.table;
        if (!rows.length) { doc.fillColor('#64748b').font('Helvetica').fontSize(9).text(ansi(t('No data in this period.')), X, doc.y); continue; }
        const tw = cols.reduce((a, c) => a + (c.w || 1), 0); const ws = cols.map((c) => ((c.w || 1) / tw) * W);
        const line = (vals, head, shade) => {
          const y = doc.y; if (head) doc.rect(X, y, W, 17).fill('#1e3a8a'); else if (shade) doc.rect(X, y, W, 15).fill('#f6f8fd');
          let cx = X; vals.forEach((v, i) => { doc.font(head ? 'Helvetica-Bold' : 'Helvetica').fontSize(head ? 8 : 8.2).fillColor(head ? '#fff' : '#1e293b'); text(String(v).replace(/\s+/g, ' '), cx + 5, y + (head ? 5 : 4), { width: ws[i] - 9, align: cols[i].fmt ? 'right' : 'left' }); cx += ws[i]; });
          doc.y = y + (head ? 17 : 15);
        };
        line(cols.map((c) => c.label), true);
        rows.forEach((row, i) => { if (doc.y + 15 > bottom()) { doc.addPage(); doc.y = 48; line(cols.map((c) => c.label), true); } line(cols.map((c) => show(row[c.key], c.fmt, t)), false, i % 2); });
      }
    }
    const { count } = doc.bufferedPageRange();
    for (let i = 0; i < count; i += 1) { doc.switchToPage(i); doc.page.margins.bottom = 0; doc.fillColor('#94a3b8').font('Helvetica').fontSize(8); text(`${t('Generated')} ${r.generated}${r.dataMode === 'demo' ? '  |  DEMO' : ''}`, X, doc.page.height - 34, { width: W }); text(`${i + 1} / ${count}`, X, doc.page.height - 34, { width: W, align: 'right' }); }
    doc.end();
  });
}

const render = async (r, format, t) => ({ pdf: () => pdf(r, t), xlsx: () => xlsx(r, t), csv: () => csv(r, t), json: () => Buffer.from(JSON.stringify(r, null, 2)) }[format]());
/** Renders, stores the file under /exports and records it in the report history. */
async function save(report, format, t, origin = 'manual') {
  if (!FORMATS[format]) throw new AppError('Choose a file format.', 422, 'VALIDATION', { format: 'Required' });
  const buf = await render(report, format, t);
  const rel = `${FORMATS[format][0]}/${slug(report.title)}-${report.from}-${report.to}-${stamp().slice(9)}-${token(2)}.${format}`;
  writeFileAtomic(paths.resolve(rel), buf);
  return db.byId('reports', db.insert('reports', { type: report.type, title: report.title, date_from: report.from, date_to: report.to, format, file: rel, data_mode: report.dataMode, origin }).id);
}
function remove(id) { const r = db.byId('reports', Number(id)); if (!r) throw new AppError('Report not found', 404); fs.rmSync(paths.resolve(r.file), { force: true }); db.remove('reports', r.id); }
module.exports = { FORMATS, render, save, remove };
