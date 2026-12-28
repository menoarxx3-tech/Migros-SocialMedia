'use strict';
const call = require('./http');
const { time } = require('./facebook');

const API = 'https://api.linkedin.com/v2';
const hdr = (token) => ({ Authorization: `Bearer ${token}`, 'X-Restli-Protocol-Version': '2.0.0' });
const get = (path, token) => call('LinkedIn', { url: `${API}/${path}`, headers: hdr(token) });
const authUrl = ({ clientId, redirectUri, state }) => `https://www.linkedin.com/oauth/v2/authorization?${new URLSearchParams({ response_type: 'code', client_id: clientId, redirect_uri: redirectUri, state, scope: 'r_organization_social w_organization_social rw_organization_admin' })}`;
async function exchange({ clientId, clientSecret, code, redirectUri }) {
  const tk = await call('LinkedIn', { method: 'post', url: 'https://www.linkedin.com/oauth/v2/accessToken', data: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: redirectUri, client_id: clientId, client_secret: clientSecret }) });
  const acl = await get('organizationAcls?q=roleAssignee&role=ADMINISTRATOR&state=APPROVED&projection=(elements*(organization~(localizedName,id)))', tk.access_token);
  return (acl.elements || []).map((e) => ({ external_id: String(e['organization~'].id), name: e['organization~'].localizedName, token: tk.access_token, expiresIn: tk.expires_in }));
}
async function sync(account, token) {
  const org = encodeURIComponent(`urn:li:organization:${account.external_id}`);
  const size = await get(`networkSizes/${org}?edgeType=CompanyFollowedByMember`, token).catch(() => null);
  const shares = await get(`shares?q=owners&owners=List(${org})&count=30`, token);
  const posts = [];
  for (const s of shares.elements || []) {
    const st = await get(`organizationalEntityShareStatistics?q=organizationalEntity&organizationalEntity=${org}&shares=List(${encodeURIComponent(`urn:li:share:${s.id}`)})`, token).catch(() => null);
    const x = st?.elements?.[0]?.totalShareStatistics || {};
    posts.push({ external_id: String(s.id), published_at: time(s.created.time), type: 'Post', content: s.text?.text || '', url: `https://www.linkedin.com/feed/update/urn:li:share:${s.id}`, reach: x.uniqueImpressionsCount ?? null, impressions: x.impressionCount ?? null, likes: x.likeCount ?? null, comments: x.commentCount ?? null, shares: x.shareCount ?? null, clicks: x.clickCount ?? null, views: null });
  }
  return { followers: size?.firstDegreeSize ?? null, posts, interactions: [] };
}
async function publish(account, token, { text }) {
  const r = await call('LinkedIn', { method: 'post', url: `${API}/ugcPosts`, headers: hdr(token), data: { author: `urn:li:organization:${account.external_id}`, lifecycleState: 'PUBLISHED', specificContent: { 'com.linkedin.ugc.ShareContent': { shareCommentary: { text }, shareMediaCategory: 'NONE' } }, visibility: { 'com.linkedin.ugc.MemberNetworkVisibility': 'PUBLIC' } } });
  return r.id;
}
module.exports = { label: 'LinkedIn', docs: 'https://www.linkedin.com/developers/apps', authUrl, exchange, sync, publish };
