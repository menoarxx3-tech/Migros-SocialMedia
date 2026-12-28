'use strict';
const fs = require('fs');
const path = require('path');
const { APP_ROOT, LOCAL_DIR } = require('./index');

const POINTER = path.join(LOCAL_DIR, 'storage-location.json');

const FOLDERS = [
  'database',
  'data/sales', 'data/products', 'data/marketing', 'data/campaigns', 'data/social', 'data/customers', 'data/analytics',
  'excel',
  'uploads/documents', 'uploads/images', 'uploads/products', 'uploads/imports',
  'exports/excel', 'exports/pdf', 'exports/reports',
  'logs', 'backups', 'config',
];

function readRoot() {
  if (process.env.STORAGE_ROOT) return path.resolve(process.env.STORAGE_ROOT);
  try {
    const { root } = JSON.parse(fs.readFileSync(POINTER, 'utf8'));
    if (root && fs.existsSync(root)) return root;
  } catch { /* first launch: no pointer yet */ }
  return path.join(APP_ROOT, 'storage');
}

let root = readRoot();

const paths = {
  FOLDERS,
  get root() { return root; },
  /** Resolve a path inside the storage root; throws when it would escape. */
  resolve(...parts) {
    const full = path.resolve(root, ...parts);
    if (full !== root && !full.startsWith(root + path.sep)) throw new Error('Path outside storage root');
    return full;
  },
  relative: (full) => path.relative(root, full).split(path.sep).join('/'),
  get db() { return path.join(root, 'database', 'application.sqlite'); },
  ensure(target = root) {
    for (const f of FOLDERS) fs.mkdirSync(path.join(target, f), { recursive: true });
  },
  setRoot(next) {
    fs.writeFileSync(POINTER, JSON.stringify({ root: next }, null, 2));
    root = next;
  },
};

module.exports = paths;
