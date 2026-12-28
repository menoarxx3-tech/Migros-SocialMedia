'use strict';
const crypto = require('crypto');
const call = require('./http');
const { time } = require('./facebook');
const { AppError } = require('../../../utils');

const API = 'https://open.tiktokapis.com/v2';
const challenge = (v) => crypto.createHash('sha256').update(v).digest('hex'); // TikTok desktop PKCE uses hex, not base64url
const authUrl = ({ clientId, redirectUri, state, verifier }) => `https://www.tiktok.com/v2/auth/authorize/?${new URLSearchParams({ client_key: clientId, redirect_uri: redirectUri, state, response_type: 'code', scope: 'user.info.basic,user.info.stats,video.list', code_challenge: challenge(verifier), code_challenge_method: 'S256' })}`;
async function tokenCall(data) {
  const r = await call('TikTok', { method: 'post', url: `${API}/oauth/token/`, data: new URLSearchParams(data) });
  if (!r.access_token) throw new AppError(`TikTok: ${r.error_description || r.error || 'no token returned'}`, 502, 'SOCIAL_API');
  return r;
}
const user = (token) => call('TikTok', { url: `${API}/user/info/`, params: { fields: 'open_id,display_name,follower_count' }, headers: { Authorization: `Bearer ${token}` } });
async function exchange({ clientId, clientSecret, code, redirectUri, verifier }) {
  const tk = await tokenCall({ client_key: clientId, client_secret: clientSecret, code, grant_type: 'authorization_code', redirect_uri: redirectUri, code_verifier: verifier });
  const u = (await user(tk.access_token)).data.user;
  return [{ external_id: u.open_id, name: u.display_name, token: tk.access_token, refresh: tk.refresh_token, expiresIn: tk.expires_in }];
}
const refresh = async ({ clientId, clientSecret, refresh: r }) => { const tk = await tokenCall({ client_key: clientId, client_secret: clientSecret, grant_type: 'refresh_token', refresh_token: r }); return { token: tk.access_token, refresh: tk.refresh_token, expiresIn: tk.expires_in }; };
async function sync(account, token) {
  const u = (await user(token)).data.user;
  const r = await call('TikTok', { method: 'post', url: `${API}/video/list/`, params: { fields: 'id,title,video_description,create_time,share_url,view_count,like_count,comment_count,share_count' }, data: { max_count: 20 }, headers: { Authorization: `Bearer ${token}` } });
  const posts = (r.data?.videos || []).map((v) => ({ external_id: v.id, published_at: time(v.create_time * 1000), type: 'Video', content: v.title || v.video_description || '', url: v.share_url, views: v.view_count ?? null, likes: v.like_count ?? null, comments: v.comment_count ?? null, shares: v.share_count ?? null, reach: null, impressions: null, clicks: null }));
  return { followers: u.follower_count ?? null, posts, interactions: [] };
}
module.exports = { label: 'TikTok', docs: 'https://developers.tiktok.com/apps', authUrl, exchange, refresh, sync };
