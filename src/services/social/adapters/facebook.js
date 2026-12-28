'use strict';
const call = require('./http');
const { metaGraphVersion } = require('../../../config');

const G = `https://graph.facebook.com/${metaGraphVersion}`;
const get = (path, token, params = {}) => call('Facebook', { url: `${G}/${path}`, params, headers: { Authorization: `Bearer ${token}` } });
const time = (s) => { const d = new Date(s); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 19).replace('T', ' '); };
const SCOPES = 'pages_show_list,pages_read_engagement,pages_read_user_content,pages_manage_posts,pages_messaging,read_insights,instagram_basic,instagram_manage_insights,instagram_manage_comments,instagram_content_publish,business_management';

const authUrl = ({ clientId, redirectUri, state }) => `https://www.facebook.com/${metaGraphVersion}/dialog/oauth?${new URLSearchParams({ client_id: clientId, redirect_uri: redirectUri, state, scope: SCOPES, response_type: 'code' })}`;
async function pages({ clientId, clientSecret, code, redirectUri }, fields) {
  const short = await call('Facebook', { url: `${G}/oauth/access_token`, params: { client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri, code } });
  const long = await call('Facebook', { url: `${G}/oauth/access_token`, params: { grant_type: 'fb_exchange_token', client_id: clientId, client_secret: clientSecret, fb_exchange_token: short.access_token } });
  return (await get('me/accounts', long.access_token, { fields, limit: 100 })).data || [];
}
const exchange = async (o) => (await pages(o, 'id,name,access_token')).map((p) => ({ external_id: p.id, name: p.name, token: p.access_token }));

/** Metric names change between Graph versions; an unavailable metric is stored as unknown. */
async function insight(id, token, names) {
  for (const n of names) { try { const r = await get(`${id}/insights`, token, { metric: n }); const v = r.data?.[0]?.values?.[0]?.value ?? r.data?.[0]?.total_value?.value; if (typeof v === 'number') return v; } catch { /* try next name */ } }
  return null;
}
async function sync(account, token) {
  const page = await get(account.external_id, token, { fields: 'followers_count' });
  const feed = await get(`${account.external_id}/posts`, token, { limit: 50, fields: 'id,message,created_time,permalink_url,status_type,shares,reactions.summary(true).limit(0),comments.summary(true).limit(25){id,message,from,created_time}' });
  const posts = []; const interactions = [];
  for (const p of feed.data || []) {
    posts.push({
      external_id: p.id, published_at: time(p.created_time), type: { added_video: 'Video', added_photos: 'Photo', shared_story: 'Link' }[p.status_type] || 'Post', content: p.message || '', url: p.permalink_url,
      likes: p.reactions?.summary?.total_count ?? null, comments: p.comments?.summary?.total_count ?? null, shares: p.shares?.count ?? 0,
      reach: await insight(p.id, token, ['post_total_media_view_unique', 'post_impressions_unique']), impressions: await insight(p.id, token, ['post_media_view', 'post_impressions']), clicks: await insight(p.id, token, ['post_clicks']), views: null,
    });
    for (const c of p.comments?.data || []) interactions.push({ external_id: c.id, post: p.id, kind: 'comment', author: c.from?.name || null, text: c.message, created_at: time(c.created_time) });
  }
  return { followers: page.followers_count ?? null, posts, interactions };
}
async function publish(account, token, { text }) {
  const r = await call('Facebook', { method: 'post', url: `${G}/${account.external_id}/feed`, data: { message: text }, headers: { Authorization: `Bearer ${token}` } });
  return r.id;
}
const sendMessage = (accountId, token, recipient, text) => call('Messenger', { method: 'post', url: `${G}/${accountId}/messages`, headers: { Authorization: `Bearer ${token}` }, data: { recipient: { id: recipient }, messaging_type: 'RESPONSE', message: { text } } });

module.exports = { label: 'Facebook', docs: 'https://developers.facebook.com/apps', authUrl, exchange, sync, publish, sendMessage, pages, insight, get, time, G };
