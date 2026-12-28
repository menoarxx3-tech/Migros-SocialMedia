'use strict';
// Instagram professional accounts through the linked Facebook Page (official Graph API).
const fb = require('./facebook');

const exchange = async (o) => (await fb.pages(o, 'id,name,access_token,instagram_business_account{id,username}')).filter((p) => p.instagram_business_account)
  .map((p) => ({ external_id: p.instagram_business_account.id, name: p.instagram_business_account.username, token: p.access_token }));
async function sync(account, token) {
  const me = await fb.get(account.external_id, token, { fields: 'followers_count' });
  const media = await fb.get(`${account.external_id}/media`, token, { limit: 50, fields: 'id,caption,media_type,media_product_type,timestamp,permalink,like_count,comments_count,comments.limit(25){id,text,username,timestamp}' });
  const posts = []; const interactions = [];
  for (const m of media.data || []) {
    posts.push({
      external_id: m.id, published_at: fb.time(m.timestamp), type: m.media_product_type === 'REELS' ? 'Reel' : { VIDEO: 'Video', CAROUSEL_ALBUM: 'Carousel' }[m.media_type] || 'Photo', content: m.caption || '', url: m.permalink, likes: m.like_count ?? null, comments: m.comments_count ?? null,
      reach: await fb.insight(m.id, token, ['reach']), views: await fb.insight(m.id, token, ['views']), shares: await fb.insight(m.id, token, ['shares']), impressions: null, clicks: null,
    });
    for (const c of m.comments?.data || []) interactions.push({ external_id: c.id, post: m.id, kind: 'comment', author: c.username, text: c.text, created_at: fb.time(c.timestamp) });
  }
  return { followers: me.followers_count ?? null, posts, interactions };
}
// Publishing needs a public image URL that Instagram can download, which a local-only app does not have.
module.exports = { label: 'Instagram', docs: 'https://developers.facebook.com/apps', app: 'facebook', authUrl: fb.authUrl, exchange, sync };
