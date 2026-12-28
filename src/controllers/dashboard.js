'use strict';
const db = require('../models/db');
const settings = require('../services/storage/settings');
const sales = require('../services/sales/sales');
const marketing = require('../services/marketing/performance');
const social = require('../services/social/analytics');
const insights = require('../services/analytics/insights');
const { resolveRange } = require('../services/analytics/range');
const { forecast } = require('../services/forecasting/forecast');
const registry = require('../services/ai/registry');
const gateway = require('../services/ai/gateway');
const nav = require('../config/navigation');
const { pct } = require('../utils');

module.exports = {
  page: (req, res) => res.page('dashboard/index', { active: 'dashboard', title: req.t('Overview'), scripts: ['dashboard'] }),
  async data(req, res) {
    const r = resolveRange(req.query); const { t } = req; const demo = settings.isDemo();
    const m = marketing.totals(r.from, r.to); const mp = marketing.totals(r.prevFrom, r.prevTo);
    const msg = (a, b) => db.get('SELECT (SELECT COUNT(*) FROM conversation_messages x JOIN conversations c ON c.id=x.conversation_id WHERE c.is_demo=?1 AND x.role=\'customer\' AND substr(x.created_at,1,10) BETWEEN ?2 AND ?3) + (SELECT COUNT(*) FROM social_interactions WHERE is_demo=?1 AND substr(created_at,1,10) BETWEEN ?2 AND ?3) n', [demo, a, b]).n;
    const runs = db.get("SELECT COUNT(*) total, IFNULL(SUM(status='success'),0) ok FROM workflow_runs WHERE substr(started_at,1,10) BETWEEN ? AND ?", [r.from, r.to]);
    const ai = db.get("SELECT COUNT(*) calls, IFNULL(SUM(ok),0) ok FROM ai_usage WHERE task<>'test' AND substr(created_at,1,10) BETWEEN ? AND ?", [r.from, r.to]);
    const f = await forecast({ horizon: 14 }).catch(() => null);
    const alerts = db.all("SELECT * FROM notifications WHERE level IN ('warning','error') ORDER BY id DESC LIMIT 6");
    res.json({
      range: r, coverage: sales.coverage(), sales: sales.compare(r), month: sales.monthTotals(), marketing: { ...m, change: pct(m.spend, mp.spend), roiBefore: mp.roi }, social: social.compare(r),
      messages: { n: msg(r.from, r.to), change: pct(msg(r.from, r.to), msg(r.prevFrom, r.prevTo)) }, automation: { ...runs, active: db.get('SELECT COUNT(*) n FROM workflows WHERE enabled=1').n, aiCalls: ai.calls, aiOk: ai.ok },
      movers: sales.movers(r), alerts, activity: db.all('SELECT * FROM activity ORDER BY id DESC LIMIT 8').map((a) => ({ ...a, action: t(a.action) })), insights: insights.build(r, t),
      charts: { sales: sales.series(r.from, r.to), previous: sales.series(r.prevFrom, r.prevTo), monthly: sales.monthly(12), marketing: marketing.series(r.from, r.to), campaigns: marketing.campaigns(r.from, r.to).slice(0, 8), social: social.series(r.from, r.to), products: sales.breakdown('product', r).slice(0, 8), categories: sales.breakdown('category', r), forecast: f && { history: f.history.slice(-28), points: f.points, method: f.method, confidence: f.confidence, wape: f.wape } },
    });
  },
  narrate: async (req, res) => res.json(await insights.narrate(resolveRange(req.body), req.t)),
  search(req, res) {
    const q = String(req.query.q || '').trim(); if (q.length < 2) return res.json({ results: [] });
    const { t } = req; const like = `%${q.replace(/[%_\\]/g, '\\$&')}%`; const d = settings.isDemo();
    const f = q.toLowerCase(); const out = [];
    nav.flatMap((g) => g.items).filter((i) => t(i.label).toLowerCase().includes(f) || i.label.toLowerCase().includes(f)).forEach((i) => out.push({ type: t('Page'), title: t(i.label), href: i.href, icon: i.icon }));
    const add = (type, icon, sql, p, href) => db.all(sql, p).forEach((r) => out.push({ type: t(type), icon, title: r.title, sub: r.sub, href: href(r) }));
    add('Product', 'package', "SELECT id, name title, sku sub FROM products WHERE is_demo=? AND (name LIKE ? ESCAPE '\\' OR sku LIKE ? ESCAPE '\\') LIMIT 6", [d, like, like], (r) => `/products?product=${r.id}`);
    add('Campaign', 'megaphone', "SELECT id, name title, status sub FROM campaigns WHERE is_demo<=? AND name LIKE ? ESCAPE '\\' LIMIT 5", [d, like], (r) => `/campaigns/${r.id}`);
    add('Content', 'sparkles', "SELECT id, IFNULL(title,substr(body,1,60)) title, kind sub FROM contents WHERE title LIKE ?1 ESCAPE '\\' OR body LIKE ?1 ESCAPE '\\' ORDER BY id DESC LIMIT 5", [like], (r) => `/marketing/library?id=${r.id}`);
    add('Conversation', 'headset', "SELECT id, IFNULL(customer,channel) title, status sub FROM conversations WHERE is_demo<=? AND customer LIKE ? ESCAPE '\\' LIMIT 5", [d, like], (r) => `/support?c=${r.id}`);
    add('Report', 'file-text', "SELECT id, title, date_from||' – '||date_to sub FROM reports WHERE title LIKE ? ESCAPE '\\' ORDER BY id DESC LIMIT 5", [like], () => '/reports');
    add('Competitor', 'radar', "SELECT id, name title, segment sub FROM competitors WHERE is_demo<=? AND name LIKE ? ESCAPE '\\' LIMIT 5", [d, like], () => '/competitors');
    return res.json({ results: out.slice(0, 25) });
  },
  notifications: (req, res) => res.json({ unread: db.get('SELECT COUNT(*) n FROM notifications WHERE is_read=0').n, items: db.all('SELECT * FROM notifications ORDER BY id DESC LIMIT 30') }),
  readNotifications(req, res) { if (req.body.id) db.update('notifications', Number(req.body.id), { is_read: 1 }); else db.run('UPDATE notifications SET is_read=1 WHERE is_read=0'); res.json({ ok: true }); },
  status: (req, res) => res.json({ ai: registry.status(), images: gateway.imageAvailable() }),
};
