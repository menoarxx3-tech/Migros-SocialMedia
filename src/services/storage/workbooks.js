'use strict';
const fs = require('fs');
const ExcelJS = require('exceljs');
const db = require('../../models/db');
const paths = require('../../config/paths');
const settings = require('./settings');
const importer = require('./importer');
const { AppError, withLock, writeFileAtomic, isoDateTime } = require('../../utils');

const c = (header, key, width = 16, fmt) => ({ header, key, width, ...(fmt && { style: { numFmt: fmt } }) });
const M = '#,##0.00';
// Workbooks in /excel are an editable mirror. SQLite stays the source of truth: "export" rewrites a file, "import" reads edits back.
const BOOKS = {
  'sales.xlsx': { label: 'Sales', type: 'sales', cols: [c('Date', 'date', 12), c('SKU', 'sku'), c('Product', 'product', 30), c('Brand', 'brand'), c('Category', 'category'), c('Branch', 'branch', 20), c('Quantity', 'quantity', 12), c('Revenue', 'revenue', 14, M), c('Invoice', 'doc_no')], rows: (d) => db.all('SELECT s.date,p.sku,p.name product,p.brand,p.category,b.name branch,s.quantity,s.revenue,s.doc_no FROM sales s JOIN products p ON p.id=s.product_id LEFT JOIN branches b ON b.id=s.branch_id WHERE s.is_demo=? ORDER BY s.date DESC, s.id LIMIT 1000000', d) },
  'products.xlsx': { label: 'Products', type: 'products', cols: [c('SKU', 'sku'), c('Product', 'name', 32), c('Brand', 'brand'), c('Category', 'category'), c('Price', 'price', 12, M), c('Cost', 'cost', 12, M), c('Description', 'description', 40)], rows: (d) => db.all('SELECT * FROM products WHERE is_demo=? ORDER BY name', d) },
  'campaigns.xlsx': { label: 'Campaign results', type: 'campaigns', cols: [c('Date', 'date', 12), c('Campaign', 'campaign', 30), c('Creative', 'variant'), c('Channel', 'channel'), c('Impressions', 'impressions'), c('Clicks', 'clicks'), c('Engagement', 'engagements'), c('Conversions', 'conversions'), c('Cost', 'cost', 12, M), c('Revenue', 'revenue', 12, M)], rows: (d) => db.all('SELECT r.*, c.name campaign FROM campaign_results r JOIN campaigns c ON c.id=r.campaign_id WHERE r.is_demo=? ORDER BY r.date DESC', d) },
  'marketing.xlsx': { label: 'Marketing expenditure', type: 'marketing', cols: [c('Date', 'date', 12), c('Channel', 'channel', 20), c('Description', 'description', 40), c('Amount', 'amount', 14, M)], rows: (d) => db.all('SELECT * FROM marketing_spend WHERE is_demo=? ORDER BY date DESC', d) },
  'social-media.xlsx': { label: 'Social media posts', type: 'social', cols: [c('Date', 'published_at', 20), c('Platform', 'platform'), c('Account', 'account', 20), c('Post ID', 'external_id', 24), c('Text', 'content', 50), c('Type', 'type'), c('Reach', 'reach'), c('Impressions', 'impressions'), c('Views', 'views'), c('Likes', 'likes'), c('Comments', 'comments'), c('Shares', 'shares'), c('Clicks', 'clicks')], rows: (d) => db.all('SELECT p.*, a.name account FROM social_posts p LEFT JOIN social_accounts a ON a.id=p.account_id WHERE p.is_demo=? ORDER BY published_at DESC', d) },
  'kpi-reports.xlsx': { label: 'KPI report', type: null, cols: [c('Month', 'month', 12), c('Revenue', 'revenue', 16, M), c('Units', 'units', 14), c('Marketing cost', 'cost', 16, M)], rows: (d) => db.all(`SELECT m.month, m.revenue, m.units, (SELECT IFNULL(SUM(cost),0) FROM campaign_results r WHERE r.is_demo=?1 AND substr(r.date,1,7)=m.month)+(SELECT IFNULL(SUM(amount),0) FROM marketing_spend k WHERE k.is_demo=?1 AND substr(k.date,1,7)=m.month) cost
      FROM (SELECT substr(date,1,7) month, SUM(revenue) revenue, SUM(quantity) units FROM sales WHERE is_demo=?1 GROUP BY 1) m ORDER BY 1 DESC`, d) },
};
const fileOf = (name) => { if (!BOOKS[name]) throw new AppError('Unknown workbook', 404); return paths.resolve('excel', name); };

/** Strings that start like a formula are prefixed so a spreadsheet never executes imported text. */
const safeCell = (v) => (typeof v === 'string' && /^[=+\-@\t\r]/.test(v) ? `'${v}` : v);
function styleHeader(ws) {
  const r = ws.getRow(1); r.font = { bold: true, color: { argb: 'FFFFFFFF' } }; r.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A8A' } };
  ws.views = [{ state: 'frozen', ySplit: 1 }];
}
async function toBuffer(def, rows, sheet = 'Data') {
  const wb = new ExcelJS.Workbook(); wb.creator = 'MIGROS AI HUB'; wb.created = new Date();
  const ws = wb.addWorksheet(sheet); ws.columns = def.cols;
  for (const r of rows) ws.addRow(Object.fromEntries(def.cols.map((x) => [x.key, safeCell(r[x.key] ?? null)])));
  styleHeader(ws); if (rows.length) ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: def.cols.length } };
  return Buffer.from(await wb.xlsx.writeBuffer());
}
async function ensure() {
  for (const [n, d] of Object.entries(BOOKS)) if (!fs.existsSync(fileOf(n))) writeFileAtomic(fileOf(n), await toBuffer(d, []));
}
const exportBook = (name) => withLock(`xlsx:${name}`, async () => { const rows = BOOKS[name] ? BOOKS[name].rows(settings.isDemo()) : []; writeFileAtomic(fileOf(name), await toBuffer(BOOKS[name], rows)); return rows.length; });
const importBook = (name, user) => withLock(`xlsx:${name}`, async () => {
  if (settings.isDemo()) throw new AppError('Switch to company data first: in demo mode these files contain sample rows.', 409, 'DEMO_MODE');
  const { type } = BOOKS[name] || {};
  if (!type) throw new AppError('This workbook is an output only.', 409);
  const file = fileOf(name);
  const a = await importer.analyse(file, name, { type });
  return importer.commitFile(file, { ext: 'xlsx', type, mapping: a.mapping, sheet: a.sheet, filename: name }, user);
});
const status = () => Object.entries(BOOKS).map(([name, d]) => { const f = fileOf(name); const ok = fs.existsSync(f); const s = ok && fs.statSync(f); return { name, label: d.label, importable: !!d.type, exists: ok, size: ok ? s.size : 0, updated: ok ? isoDateTime(s.mtime) : null }; });

module.exports = { BOOKS, ensure, exportBook, importBook, status, fileOf, toBuffer, safeCell, styleHeader, col: c };
