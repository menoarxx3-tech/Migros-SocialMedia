'use strict';
const db = require('../../models/db');
const secrets = require('../storage/secrets');
const settings = require('../storage/settings');
const adapters = require('./adapters');
const { sentiment } = require('./analytics');
const { notify } = require('../notify');
const { AppError, isoDate, isoDateTime, token, parseJson } = require('../../utils');

const appOf = (p) => adapters[p]?.app || p;
const creds = (p) => ({ clientId: (settings.load().socialApps || {})[appOf(p)]?.clientId || '', clientSecret: secrets.get(`social.app.${appOf(p)}`) });
const platforms = () => Object.entries(adapters).map(([id, a]) => { const c = creds(id); return { id, label: a.label, docs: a.docs, app: appOf(id), clientId: c.clientId, hasSecret: !!c.clientSecret, ready: !!(c.clientId && c.clientSecret), canPublish: !!a.publish }; });
const list = () => db.all('SELECT * FROM social_accounts WHERE is_demo=? ORDER BY platform, name', settings.isDemo());

const pending = new Map();
function begin(platform, redirectUri, userId) {
  const a = adapters[platform]; const c = creds(platform);
  if (!a) throw new AppError('Unknown platform', 404);
  if (!c.clientId || !c.clientSecret) throw new AppError(`${a.label}: enter the Client ID and Client Secret first.`, 409, 'SOCIAL_NOT_CONFIGURED');
  const state = token(); const verifier = token(32);
  pending.set(state, { platform, verifier, redirectUri, userId, at: Date.now() });
  for (const [k, v] of pending) if (Date.now() - v.at > 600000) pending.delete(k);
  return a.authUrl({ clientId: c.clientId, redirectUri, state, verifier });
}
const saveToken = (id, x) => { secrets.set(`social.token.${id}`, JSON.stringify({ token: x.token, refresh: x.refresh || null })); db.update('social_accounts', id, { expires_at: x.expiresIn ? isoDateTime(new Date(Date.now() + x.expiresIn * 1000)) : null }); };
async function finish(platform, { code, state }, userId) {
  const p = pending.get(state); pending.delete(state);
  if (!p || p.platform !== platform || p.userId !== userId || Date.now() - p.at > 600000) throw new AppError('The sign-in link expired. Start again.', 400, 'OAUTH_STATE');
  const found = await adapters[platform].exchange({ ...creds(platform), code, redirectUri: p.redirectUri, verifier: p.verifier });
  if (!found.length) throw new AppError('No business account was found for this login.', 404);
  for (const f of found) {
    const old = db.get('SELECT id FROM social_accounts WHERE platform=? AND is_demo=0 AND (external_id=? OR name=?)', [platform, f.external_id, f.name]);
    const row = { platform, name: f.name, external_id: f.external_id, status: 'connected', last_error: null };
    const id = old ? (db.update('social_accounts', old.id, row), old.id) : db.insert('social_accounts', row).id;
    saveToken(id, f);
  }
  return found.length;
}
async function accessToken(acc) {
  const t = parseJson(secrets.get(`social.token.${acc.id}`), null);
  if (!t) throw new AppError('Reconnect this account.', 409, 'SOCIAL_NOT_CONFIGURED');
  const a = adapters[acc.platform];
  if (acc.expires_at && acc.expires_at < isoDateTime(new Date(Date.now() + 120000))) {
    if (!t.refresh || !a.refresh) throw new AppError('Access expired. Reconnect this account.', 409, 'SOCIAL_EXPIRED');
    const n = await a.refresh({ ...creds(acc.platform), refresh: t.refresh });
    saveToken(acc.id, { ...n, refresh: n.refresh || t.refresh });
    return n.token;
  }
  return t.token;
}
const tags = (s) => (String(s || '').match(/#[\p{L}\p{N}_]+/gu) || []).join(' ');

function store(acc, data) {
  db.tx(() => {
    for (const p of data.posts) {
      const row = { ...p, account_id: acc.id, platform: acc.platform, hashtags: tags(p.content), is_demo: 0 };
      const old = db.get('SELECT id FROM social_posts WHERE platform=? AND external_id=? AND is_demo=0', [acc.platform, p.external_id]);
      if (old) db.update('social_posts', old.id, row); else db.insert('social_posts', row);
    }
    for (const { post, ...i } of data.interactions) {
      const ref = post && db.get('SELECT id FROM social_posts WHERE platform=? AND external_id=? AND is_demo=0', [acc.platform, post]);
      db.insert('social_interactions', { ...i, text: i.text || '', account_id: acc.id, platform: acc.platform, post_id: ref?.id ?? null, sentiment: sentiment(i.text), is_demo: 0 }, { ignore: true });
    }
    if (data.followers !== null) db.run('INSERT INTO social_followers(account_id,date,followers) VALUES(?,?,?) ON CONFLICT DO UPDATE SET followers=excluded.followers', [acc.id, isoDate(), data.followers]);
    db.update('social_accounts', acc.id, { followers: data.followers, last_sync: isoDateTime(), last_error: null, status: 'connected' });
  });
}
async function sync(id) {
  const acc = db.byId('social_accounts', Number(id));
  if (!acc) throw new AppError('Account not found', 404);
  if (acc.is_demo || acc.status === 'manual') throw new AppError('This account is not connected to an API.', 409, 'SOCIAL_NOT_CONFIGURED');
  try { const d = await adapters[acc.platform].sync(acc, await accessToken(acc)); store(acc, d); return { posts: d.posts.length, comments: d.interactions.length }; } catch (e) {
    db.update('social_accounts', acc.id, { status: 'error', last_error: e.message });
    throw e;
  }
}
async function syncAll() {
  const out = [];
  for (const a of db.all("SELECT * FROM social_accounts WHERE is_demo=0 AND status IN ('connected','error')")) {
    try { out.push({ name: a.name, ...(await sync(a.id)) }); } catch (e) { out.push({ name: a.name, error: e.message }); }
  }
  return out;
}
const remove = (id) => { secrets.remove(`social.token.${id}`); db.remove('social_accounts', Number(id)); };

/** Posts whose time has come: publish through the API when possible, otherwise ask a person to post them. */
async function publishDue() {
  for (const item of db.all("SELECT * FROM calendar_items WHERE status='scheduled' AND is_demo=0 AND scheduled_at<=?", isoDateTime())) {
    const acc = item.account_id && db.byId('social_accounts', item.account_id);
    const a = acc && adapters[acc.platform];
    if (acc && !acc.is_demo && acc.status === 'connected' && a.publish && !item.asset_id) {
      // Claim first: a crash must not lead to the same post being published twice.
      db.update('calendar_items', item.id, { status: 'publishing' });
      try {
        const ext = await a.publish(acc, await accessToken(acc), { text: item.body || item.title });
        db.update('calendar_items', item.id, { status: 'published', external_id: ext || null, error: null });
        notify({ level: 'success', title: 'Post published', body: item.title, link: '/marketing/calendar' });
      } catch (e) { db.update('calendar_items', item.id, { status: 'failed', error: e.message }); notify({ level: 'error', title: 'Publishing failed', body: `${item.title}: ${e.message}`, link: '/marketing/calendar' }); }
    } else {
      db.update('calendar_items', item.id, { status: 'due', error: null });
      notify({ level: 'warning', title: 'Post is due – publish it manually', body: item.title, link: '/marketing/calendar' });
    }
  }
}

module.exports = { platforms, list, begin, finish, sync, syncAll, remove, publishDue, creds, store, accessToken, tags, appOf };
