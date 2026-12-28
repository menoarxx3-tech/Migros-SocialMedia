'use strict';
const call = require('./http');
const { time } = require('./facebook');

const API = 'https://www.googleapis.com/youtube/v3';
const get = (path, token, params) => call('YouTube', { url: `${API}/${path}`, params, headers: { Authorization: `Bearer ${token}` } });
const authUrl = ({ clientId, redirectUri, state }) => `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({ client_id: clientId, redirect_uri: redirectUri, state, response_type: 'code', access_type: 'offline', prompt: 'consent', scope: 'https://www.googleapis.com/auth/youtube.readonly' })}`;
const tokenCall = (data) => call('YouTube', { method: 'post', url: 'https://oauth2.googleapis.com/token', data: new URLSearchParams(data) });
async function exchange({ clientId, clientSecret, code, redirectUri }) {
  const tk = await tokenCall({ client_id: clientId, client_secret: clientSecret, code, redirect_uri: redirectUri, grant_type: 'authorization_code' });
  const ch = await get('channels', tk.access_token, { part: 'snippet', mine: true });
  return (ch.items || []).map((c) => ({ external_id: c.id, name: c.snippet.title, token: tk.access_token, refresh: tk.refresh_token, expiresIn: tk.expires_in }));
}
const refresh = async ({ clientId, clientSecret, refresh: r }) => { const tk = await tokenCall({ client_id: clientId, client_secret: clientSecret, refresh_token: r, grant_type: 'refresh_token' }); return { token: tk.access_token, expiresIn: tk.expires_in }; };
const num = (v) => (v === undefined ? null : Number(v));
async function sync(account, token) {
  const ch = (await get('channels', token, { part: 'statistics,contentDetails', id: account.external_id })).items?.[0];
  const pl = await get('playlistItems', token, { part: 'contentDetails', maxResults: 50, playlistId: ch.contentDetails.relatedPlaylists.uploads });
  const ids = (pl.items || []).map((i) => i.contentDetails.videoId);
  const vids = ids.length ? await get('videos', token, { part: 'snippet,statistics', id: ids.join(',') }) : { items: [] };
  const posts = vids.items.map((v) => ({ external_id: v.id, published_at: time(v.snippet.publishedAt), type: 'Video', content: v.snippet.title, url: `https://www.youtube.com/watch?v=${v.id}`, views: num(v.statistics.viewCount), likes: num(v.statistics.likeCount), comments: num(v.statistics.commentCount), shares: null, reach: null, impressions: null, clicks: null }));
  const th = await get('commentThreads', token, { part: 'snippet', allThreadsRelatedToChannelId: account.external_id, maxResults: 50 }).catch(() => ({ items: [] }));
  const interactions = (th.items || []).map((c) => { const s = c.snippet.topLevelComment.snippet; return { external_id: c.id, post: c.snippet.videoId, kind: 'comment', author: s.authorDisplayName, text: s.textOriginal || s.textDisplay, created_at: time(s.publishedAt) }; });
  return { followers: num(ch.statistics.subscriberCount), posts, interactions };
}
module.exports = { label: 'YouTube', docs: 'https://console.cloud.google.com/apis/credentials', authUrl, exchange, refresh, sync };
