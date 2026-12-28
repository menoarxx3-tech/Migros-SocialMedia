'use strict';
const fs = require('fs');
const path = require('path');
const AdmZip = require('adm-zip');
const db = require('../../models/db');
const paths = require('../../config/paths');
const settings = require('./settings');
const { AppError, isoDateTime, stamp, withLock, token } = require('../../utils');

const NAME = /^[\w-]+\.zip$/;
const INCLUDE = ['config', 'excel', 'uploads', 'data'];
const dir = () => paths.resolve('backups');
const fileOf = (name) => { if (!NAME.test(name)) throw new AppError('Backup not found', 404); const f = path.join(dir(), name); if (!fs.existsSync(f)) throw new AppError('Backup not found', 404); return f; };
const list = () => fs.readdirSync(dir()).filter((f) => NAME.test(f)).map((name) => { const s = fs.statSync(path.join(dir(), name)); return { name, size: s.size, created: isoDateTime(s.mtime) }; }).sort((a, b) => b.created.localeCompare(a.created) || b.name.localeCompare(a.name));

const make = async (label) => {
  const snap = path.join(dir(), `.snap-${token(4)}.sqlite`);
  try {
    db.snapshot(snap);
    const zip = new AdmZip();
    zip.addLocalFile(snap, 'database', 'application.sqlite');
    for (const d of INCLUDE) { const p = paths.resolve(d); if (fs.existsSync(p) && fs.readdirSync(p).length) zip.addLocalFolder(p, d, (f) => !/\.tmp$|(^|\/)imports\//.test(f)); }
    zip.addFile('manifest.json', Buffer.from(JSON.stringify({ app: 'migros-ai-hub', created: isoDateTime() })));
    const name = `${label}-${stamp()}.zip`; const out = path.join(dir(), name);
    await zip.writeZipPromise(`${out}.tmp`, { overwrite: true });
    fs.renameSync(`${out}.tmp`, out);
    return { name, size: fs.statSync(out).size };
  } finally { fs.rmSync(snap, { force: true }); }
};
const create = (label = 'backup') => withLock('backup', async () => {
  const r = await make(label);
  // Retention applies per label, so automatic backups never push out manual ones.
  list().filter((b) => b.name.startsWith(`${label}-`)).slice(settings.load().backup.keep).forEach((b) => fs.rmSync(path.join(dir(), b.name), { force: true }));
  return r;
});

/** Validates first, saves the current state, then swaps the files. */
const restore = (name) => withLock('backup', async () => {
  const zip = new AdmZip(fileOf(name));
  const entries = zip.getEntries().filter((e) => !e.isDirectory);
  const names = entries.map((e) => e.entryName);
  if (!names.includes('manifest.json') || !names.includes('database/application.sqlite')) throw new AppError('This file is not a MIGROS AI HUB backup.', 422, 'BAD_FILE');
  const tmp = path.join(dir(), `.restore-${token(4)}`);
  try {
    for (const e of entries) {
      const top = e.entryName.split('/')[0];
      if (![...INCLUDE, 'database'].includes(top)) continue;
      const out = path.resolve(tmp, e.entryName);
      if (!out.startsWith(tmp + path.sep)) throw new AppError('The backup contains unsafe paths.', 422, 'BAD_FILE');
      fs.mkdirSync(path.dirname(out), { recursive: true });
      fs.writeFileSync(out, e.getData());
    }
    const nextDb = path.join(tmp, 'database', 'application.sqlite');
    let ok = false; try { ok = db.integrity(nextDb); } catch { /* reported below */ }
    if (!ok) throw new AppError('The database inside this backup is damaged. Nothing was changed.', 422, 'BAD_FILE');
    const safety = await make('before-restore');
    db.close();
    try {
      for (const s of ['', '-wal', '-shm']) fs.rmSync(paths.db + s, { force: true });
      fs.copyFileSync(nextDb, paths.db);
      for (const d of INCLUDE) { const src = path.join(tmp, d); if (fs.existsSync(src)) fs.cpSync(src, paths.resolve(d), { recursive: true, force: true }); }
    } finally { db.open(); settings.reset(); paths.ensure(); }
    return { safety: safety.name };
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});
const remove = (name) => fs.rmSync(fileOf(name), { force: true });
module.exports = { create, restore, list, remove, fileOf };
