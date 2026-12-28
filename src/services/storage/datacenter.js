'use strict';
const fs = require('fs');
const path = require('path');
const db = require('../../models/db');
const paths = require('../../config/paths');
const settings = require('./settings');
const workbooks = require('./workbooks');
const backup = require('./backup');
const { AppError, isoDateTime, withLock } = require('../../utils');

function usage(p) {
  let size = 0; let files = 0; let last = 0;
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name); if (e.isDirectory()) walk(f); else { try { const s = fs.statSync(f); size += s.size; files += 1; last = Math.max(last, s.mtimeMs); } catch { /* removed meanwhile */ } } } };
  if (fs.existsSync(p)) walk(p);
  return { size, files, updated: last ? isoDateTime(new Date(last)) : null };
}
const TABLES = [['sales', 'Sales'], ['products', 'Products'], ['branches', 'Branches'], ['inventory', 'Stock'], ['campaigns', 'Campaigns'], ['campaign_results', 'Campaign results'], ['marketing_spend', 'Marketing expenditure'], ['social_posts', 'Social media posts'], ['competitor_prices', 'Competitor prices']];
function status() {
  return {
    root: paths.root, fixed: !!process.env.STORAGE_ROOT, dataMode: settings.load().dataMode,
    folders: ['database', 'data', 'excel', 'uploads', 'exports', 'logs', 'backups', 'config'].map((name) => ({ name, ...usage(paths.resolve(name)) })),
    workbooks: workbooks.status(), backups: backup.list(),
    tables: TABLES.map(([t, label]) => ({ label, real: db.get(`SELECT COUNT(*) n FROM ${t} WHERE is_demo=0`).n, demo: db.get(`SELECT COUNT(*) n FROM ${t} WHERE is_demo=1`).n })),
    imports: db.all('SELECT * FROM imports ORDER BY id DESC LIMIT 20'),
  };
}
/** Copies everything to a new folder, verifies the database there, then switches. The old folder is left untouched. */
const moveRoot = (target) => withLock('backup', async () => {
  if (process.env.STORAGE_ROOT) throw new AppError('The storage folder is fixed by STORAGE_ROOT in .env.', 409);
  if (!target || !path.isAbsolute(target)) throw new AppError('Enter a full folder path, for example D:\\MigrosAIHub.', 422, 'VALIDATION', { root: 'Full path required' });
  const next = path.resolve(target); const old = paths.root;
  if (next === old || next.startsWith(old + path.sep) || old.startsWith(next + path.sep)) throw new AppError('Choose a folder outside the current storage folder.', 422, 'VALIDATION');
  if (fs.existsSync(next) && fs.readdirSync(next).length) throw new AppError('The folder must be empty.', 409, 'NOT_EMPTY');
  try { paths.ensure(next); } catch (e) { throw new AppError(`The folder cannot be created: ${e.code}`, 422, 'VALIDATION'); }
  const dbFile = path.join(next, 'database', 'application.sqlite');
  db.snapshot(dbFile);
  for (const d of fs.readdirSync(old)) if (d !== 'database') fs.cpSync(path.join(old, d), path.join(next, d), { recursive: true });
  if (!db.integrity(dbFile)) throw new AppError('The copy could not be verified. Nothing was changed.', 500);
  db.close(); paths.setRoot(next); db.open(); settings.reset();
  return { root: next, previous: old };
});
module.exports = { status, moveRoot };
