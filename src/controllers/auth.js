'use strict';
const auth = require('../services/auth');
const settings = require('../services/storage/settings');
const seed = require('../models/seed');
const db = require('../models/db');
const { activity } = require('../services/notify');
const { LANGS } = require('../utils/i18n');
const { AppError } = require('../utils');

const local = (p) => (typeof p === 'string' && /^\/(?![/\\])/.test(p) ? p : '/');
/** New session id on privilege change prevents session fixation. */
const signIn = (req, user) => new Promise((ok, bad) => { req.session.regenerate((e) => { if (e) { bad(e); return; } req.session.userId = user.id; ok(); }); });

module.exports = {
  loginPage(req, res) { if (!auth.hasUsers()) return res.redirect('/setup'); if (req.user) return res.redirect('/'); return res.page('auth/login', { bare: true, title: req.t('Sign in'), next: local(req.query.next), error: null }); },
  async login(req, res) {
    const next = local(req.body.next);
    const user = await auth.login(req.body.username, req.body.password);
    if (!user) return res.status(401).page('auth/login', { bare: true, title: req.t('Sign in'), next, error: req.t('Wrong username or password.') });
    await signIn(req, user); activity(user, 'Signed in');
    return res.redirect(next);
  },
  logout(req, res) { req.session.destroy(() => { res.clearCookie('hub.sid'); res.redirect('/login'); }); },
  setupPage(req, res) { if (auth.hasUsers()) return res.redirect('/login'); if (LANGS[req.query.lang]) { req.session.lang = req.query.lang; return res.redirect('/setup'); } return res.page('auth/setup', { bare: true, title: req.t('First-time setup'), error: null, values: {} }); },
  async setup(req, res) {
    if (auth.hasUsers()) return res.redirect('/login');
    const b = req.body;
    try {
      if (b.password !== b.password2) throw new AppError('The two passwords do not match.', 422);
      const user = await auth.createUser({ username: b.username, name: b.name, role: 'admin', password: b.password });
      settings.save({ company: { name: String(b.company || '').slice(0, 120) }, language: req.t.lang, dataMode: b.mode === 'live' ? 'live' : 'demo' });
      if (b.mode === 'live') seed.clear();
      await signIn(req, user); activity(user, 'Created the administrator account');
      return res.redirect('/');
    } catch (e) { if (!(e instanceof AppError)) throw e; return res.status(e.status).page('auth/setup', { bare: true, title: req.t('First-time setup'), error: req.t(e.message), values: { ...b, password: '', password2: '' } }); }
  },
  async updateMe(req, res) {
    const p = {};
    if (['dark', 'light'].includes(req.body.theme)) p.theme = req.body.theme;
    if (LANGS[req.body.lang]) p.lang = req.body.lang;
    if (typeof req.body.name === 'string' && req.body.name.trim()) p.name = req.body.name.trim().slice(0, 80);
    if (Object.keys(p).length) db.update('users', req.user.id, p);
    res.json({ ok: true });
  },
  async password(req, res) {
    const u = db.byId('users', req.user.id);
    if (!(await auth.verifyPassword(String(req.body.current || ''), u.password_hash))) throw new AppError('The current password is wrong.', 422, 'VALIDATION', { current: 'Wrong password' });
    await auth.setPassword(u.id, req.body.password, req.sessionID); activity(req.user, 'Changed own password'); res.json({ ok: true });
  },
};
