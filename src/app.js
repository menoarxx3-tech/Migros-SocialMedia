'use strict';
const path = require('path');
const express = require('express');
const session = require('express-session');
const ejs = require('ejs');
const config = require('./config');
const settings = require('./services/storage/settings');
const registry = require('./services/ai/registry');
const nav = require('./config/navigation');
const SqliteStore = require('./middleware/session-store');
const sec = require('./middleware/security');
const { loadUser } = require('./middleware/auth');
const { can } = require('./middleware/permissions');
const errors = require('./middleware/errors');
const { translator, LANGS, LOCALES, dict } = require('./utils/i18n');
const { version } = require('../package.json');

const sessions = session({ name: 'hub.sid', secret: config.sessionSecret, store: new SqliteStore(), resave: false, saveUninitialized: false, rolling: true, cookie: { httpOnly: true, sameSite: 'lax', maxAge: SqliteStore.TTL } });

/** res.page(view, data): renders a page template inside the main or the bare layout. */
function pages(req, res, next) {
  res.page = (view, data = {}) => {
    const cfg = settings.load();
    const locals = {
      user: req.user || null, can: (p) => can(req.user, p), t: req.t, lang: req.t.lang, langs: LANGS, nav, active: '', title: 'MIGROS AI HUB', scripts: [], bare: false, version,
      theme: req.user?.theme || cfg.theme, settings: cfg, isDemo: cfg.dataMode === 'demo', csrf: res.locals.csrf || '', aiStatus: req.user ? registry.status() : null, ...data,
    };
    locals.json = (o) => JSON.stringify(o).replace(/</g, '\\u003c');
    const root = path.join(__dirname, '../views');
    const opts = { root, views: [root], cache: process.env.NODE_ENV === 'production' };
    ejs.renderFile(path.join(root, `${view}.ejs`), locals, opts).then((body) => ejs.renderFile(path.join(root, 'layouts', `${locals.bare ? 'bare' : 'main'}.ejs`), { ...locals, body }, opts)).then((html) => res.type('html').send(html)).catch(next);
  };
  next();
}

function create() {
  const app = express();
  app.disable('x-powered-by');
  app.use(sec.hostGuard, sec.headers);
  const mod = (p) => path.join(config.APP_ROOT, 'node_modules', p);
  const stat = { maxAge: '1h', index: false };
  app.use('/vendor/bootstrap', express.static(mod('bootstrap/dist'), stat));
  app.use('/vendor/chartjs', express.static(mod('chart.js/dist'), stat));
  app.use('/vendor/lucide', express.static(mod('lucide/dist/umd'), stat));
  app.use('/vendor/inter', express.static(mod('@fontsource-variable/inter'), stat));
  app.use(express.static(path.join(config.APP_ROOT, 'public'), { maxAge: 0, index: false }));
  app.get('/i18n/:lang.js', (req, res) => { const l = LANGS[req.params.lang] ? req.params.lang : 'en'; res.set('Cache-Control', 'no-cache').type('js').send(`window.I18N=${JSON.stringify({ lang: l, locale: LOCALES[l], dict: dict[l] })};`); });
  app.use((req, res, next) => { req.t = translator(); next(); });
  app.use(express.json({ limit: '30mb', verify: (req, res, buf) => { if (req.originalUrl.startsWith('/webhooks/')) req.rawBody = buf; } }), express.urlencoded({ extended: false, limit: '100kb' }), pages);
  app.use(require('./routes/public'));
  app.use(sessions, loadUser, (req, res, next) => { req.t = translator(req.user?.lang || req.session.lang); next(); }, sec.csrf);
  app.use(require('./routes'));
  app.use(errors.notFound, errors.handler);
  return app;
}
module.exports = { create, sessions };
