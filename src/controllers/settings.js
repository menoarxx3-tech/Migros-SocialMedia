'use strict';
const db = require('../models/db');
const auth = require('../services/auth');
const settings = require('../services/storage/settings');
const { PERMISSIONS, ROLES, roleMatrix } = require('../middleware/permissions');
const { LANGS } = require('../utils/i18n');
const { activity } = require('../services/notify');
const { validate } = require('../utils/validate');
const { AppError } = require('../utils');

const CURR = ['EUR', 'ALL', 'USD', 'CHF', 'GBP', 'MKD', 'RSD', 'TRY'];
const CATALOG = {
  brands: { name: { required: true, max: 120 }, description: { type: 'text', max: 2000 }, tone: {}, color: { max: 9 } },
  branches: { name: { required: true, max: 120 }, city: {}, address: {}, phone: {}, hours: {} },
  products: { sku: { required: true, max: 60 }, name: { required: true, max: 200 }, brand: {}, category: {}, price: { type: 'number', min: 0 }, cost: { type: 'number', min: 0 }, description: { type: 'text', max: 4000 } },
};
const table = (n) => { if (!CATALOG[n]) throw new AppError('Page not found', 404); return n; };
const admins = () => db.get("SELECT COUNT(*) n FROM users WHERE role='admin' AND active=1").n;
module.exports = {
  page: (req, res) => res.page('settings/index', { active: 'settings', title: req.t('Settings'), scripts: ['settings'], currencies: CURR, roles: ROLES, permissions: PERMISSIONS, matrix: roleMatrix() }),
  save(req, res) {
    const n = (min, max) => ({ type: 'number', min, max });
    const b = validate({ language: { enum: Object.keys(LANGS) }, theme: { enum: ['dark', 'light'] }, currency: { enum: CURR }, name: {}, industry: {}, address: {}, phone: {}, email: {}, website: {}, dropPct: n(5, 95), minUnits: n(1, 100000), expiryDays: n(1, 365), reviewDays: n(1, 60), defaultLeadDays: n(1, 120), serviceZ: n(0, 3), keep: n(1, 100) }, req.body, { partial: true });
    const pick = (ks) => Object.fromEntries(ks.filter((k) => b[k] !== undefined).map((k) => [k, b[k] ?? '']));
    const num = (ks) => Object.fromEntries(ks.filter((k) => typeof b[k] === 'number').map((k) => [k, b[k]]));
    settings.save({ ...Object.fromEntries(['language', 'theme', 'currency'].filter((k) => b[k]).map((k) => [k, b[k]])), company: pick(['name', 'industry', 'address', 'phone', 'email', 'website']), alerts: num(['dropPct', 'minUnits', 'expiryDays']), forecast: num(['reviewDays', 'defaultLeadDays', 'serviceZ']), backup: num(['keep']) });
    activity(req.user, 'Updated settings'); res.json({ ok: true });
  },
  catalog: (req, res) => res.json({ items: db.all(`SELECT * FROM ${table(req.params.type)} WHERE is_demo=? ORDER BY name`, settings.isDemo()) }),
  createCatalog(req, res) { const n = table(req.params.type); res.status(201).json({ id: db.insert(n, { ...validate(CATALOG[n], req.body), is_demo: settings.isDemo() }).id }); },
  updateCatalog(req, res) { const n = table(req.params.type); db.update(n, Number(req.params.id), validate(CATALOG[n], req.body)); res.json({ ok: true }); },
  removeCatalog(req, res) {
    const n = table(req.params.type); const id = Number(req.params.id);
    if (n === 'products' && db.get('SELECT 1 x FROM sales WHERE product_id=? LIMIT 1', id)) throw new AppError('This product has sales history and cannot be deleted.', 409);
    db.remove(n, id); res.json({ ok: true });
  },
  users: (req, res) => res.json({ items: db.all('SELECT * FROM users ORDER BY name').map(auth.publicUser) }),
  async createUser(req, res) { const b = validate({ username: { required: true, max: 60 }, name: { required: true, max: 80 }, role: { required: true, enum: Object.keys(ROLES) }, password: { required: true, max: 200 } }, req.body); const u = await auth.createUser(b); activity(req.user, 'Created a user', u.username); res.status(201).json({ user: u }); },
  async updateUser(req, res) {
    const id = Number(req.params.id); const u = db.byId('users', id); if (!u) throw new AppError('User not found', 404);
    const { password, ...p } = validate({ name: { max: 80 }, role: { enum: Object.keys(ROLES) }, active: { type: 'bool' }, password: { max: 200 } }, req.body, { partial: true });
    for (const k of Object.keys(p)) if (p[k] === null) delete p[k];
    const loses = u.role === 'admin' && u.active && ((p.role && p.role !== 'admin') || p.active === 0);
    if (loses && admins() <= 1) throw new AppError('At least one active administrator is required.', 409);
    db.update('users', id, p); if (password) await auth.setPassword(id, password, id === req.user.id ? req.sessionID : undefined); if (p.active === 0) auth.dropSessions(id);
    activity(req.user, 'Updated a user', u.username); res.json({ ok: true });
  },
  removeUser(req, res) {
    const u = db.byId('users', Number(req.params.id)); if (!u) throw new AppError('User not found', 404); if (u.id === req.user.id) throw new AppError('You cannot delete your own account.', 409); if (u.role === 'admin' && u.active && admins() <= 1) throw new AppError('At least one active administrator is required.', 409);
    auth.dropSessions(u.id); db.remove('users', u.id); activity(req.user, 'Deleted a user', u.username); res.json({ ok: true });
  },
  roles(req, res) {
    const out = {}; for (const r of Object.keys(ROLES)) if (r !== 'admin') out[r] = (Array.isArray(req.body.roles?.[r]) ? req.body.roles[r] : []).filter((p) => PERMISSIONS[p] && p !== 'users.manage');
    settings.save({ roles: out }); activity(req.user, 'Updated role permissions'); res.json({ ok: true });
  },
};
