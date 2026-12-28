'use strict';
const fs = require('fs');
const ExcelJS = require('exceljs');
const { AppError } = require('../../utils');

/** RFC 4180 parser with delimiter detection (comma, semicolon, tab, pipe). */
function parseCsv(text) {
  const s = text.replace(/^\uFEFF/, '');
  const first = s.split(/\r?\n/, 1)[0];
  const delim = [',', ';', '\t', '|'].map((d) => [d, first.split(d).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = []; let row = []; let cell = ''; let q = false;
  for (let i = 0; i < s.length; i += 1) {
    const c = s[i];
    if (q) { if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i += 1; } else q = false; } else cell += c; } else if (c === '"' && cell === '') q = true;
    else if (c === delim) { row.push(cell); cell = ''; } else if (c === '\n' || c === '\r') { if (c === '\r' && s[i + 1] === '\n') i += 1; row.push(cell); rows.push(row); row = []; cell = ''; } else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows;
}
const decode = (buf) => { const u = buf.toString('utf8'); return u.includes('\uFFFD') ? new TextDecoder('windows-1250').decode(buf) : u; };
function cellValue(v) {
  if (v === null || v === undefined) return null;
  if (v instanceof Date || typeof v !== 'object') return v;
  if ('result' in v) return cellValue(v.result);
  if (v.richText) return v.richText.map((r) => r.text).join('');
  if ('text' in v) return cellValue(v.text);
  return null; // formula errors and unknown objects
}
/** Reads CSV/XLSX into { headers, rows, sheet, sheets }. Header = first row with at least two filled cells. */
async function readTable(file, ext, sheetName) {
  let grid; let sheets = []; let sheet = null;
  if (ext === 'csv' || ext === 'txt') grid = parseCsv(decode(fs.readFileSync(file)));
  else if (ext === 'xlsx') {
    const wb = new ExcelJS.Workbook();
    try { await wb.xlsx.readFile(file); } catch { throw new AppError('This Excel file could not be read. Save it again as .xlsx and retry.', 422, 'BAD_FILE'); }
    sheets = wb.worksheets.map((w) => w.name);
    const ws = (sheetName && wb.getWorksheet(sheetName)) || wb.worksheets.find((w) => w.actualRowCount > 1) || wb.worksheets[0];
    if (!ws) throw new AppError('The workbook has no sheets.', 422, 'BAD_FILE');
    sheet = ws.name; grid = [];
    ws.eachRow({ includeEmpty: false }, (r) => { const a = []; for (let c = 1; c <= ws.columnCount; c += 1) a.push(cellValue(r.getCell(c).value)); grid.push(a); });
  } else throw new AppError('Supported files: XLSX and CSV. Save old .xls files as .xlsx.', 415, 'BAD_FILE');
  const full = (r) => r.filter((v) => v !== null && String(v).trim() !== '').length;
  let h = grid.slice(0, 15).findIndex((r) => full(r) >= 2);
  if (h < 0) h = 0;
  const headers = (grid[h] || []).map((v, i) => (v === null || String(v).trim() === '' ? `Column ${i + 1}` : String(v).trim()));
  const rows = grid.slice(h + 1).filter((r) => full(r) > 0).map((r) => headers.map((_, i) => r[i] ?? null));
  if (!rows.length) throw new AppError('The file has no data rows.', 422, 'EMPTY_FILE');
  return { headers, rows, sheet, sheets, headerRow: h + 1 };
}
module.exports = { readTable, parseCsv };
