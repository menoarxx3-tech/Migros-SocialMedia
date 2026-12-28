'use strict';
const db = require('../../models/db');
const settings = require('../storage/settings');
const { round, pct, mean, sum, isoDate, addDays } = require('../../utils');

const ENG = '(IFNULL(likes,0)+IFNULL(comments,0)+IFNULL(shares,0))';
const cond = (platform) => (platform ? ' AND platform = ?' : '');
const params = (from, to, platform) => [settings.isDemo(), `${from} 00:00:00`, `${to} 23:59:59`, ...(platform ? [platform] : [])];

function totals(from, to, platform) {
  const r = db.get(`SELECT COUNT(*) posts, SUM(reach) reach, SUM(impressions) impressions, SUM(views) views, SUM(${ENG}) engagement, SUM(CASE WHEN reach>0 THEN ${ENG} END) engReach, SUM(clicks) clicks, SUM(comments) comments
    FROM social_posts WHERE is_demo=? AND published_at BETWEEN ? AND ?${cond(platform)}`, params(from, to, platform));
  // Rate = engagement / reach, using only posts whose platform reported reach.
  return { posts: r.posts, reach: r.reach, impressions: r.impressions, views: r.views, engagement: r.engagement, clicks: r.clicks, comments: r.comments, engagementRate: r.reach ? round((r.engReach / r.reach) * 100) : null, followersGained: followersGained(from, to, platform) };
}
function followersGained(from, to, platform) {
  const rows = db.all(`SELECT a.id,
     (SELECT followers FROM social_followers f WHERE f.account_id=a.id AND f.date < ? ORDER BY date DESC LIMIT 1) s0,
     (SELECT followers FROM social_followers f WHERE f.account_id=a.id AND f.date BETWEEN ? AND ? ORDER BY date LIMIT 1) s1,
     (SELECT followers FROM social_followers f WHERE f.account_id=a.id AND f.date <= ? ORDER BY date DESC LIMIT 1) e
     FROM social_accounts a WHERE a.is_demo=?${cond(platform)}`, [from, from, to, to, settings.isDemo(), ...(platform ? [platform] : [])]).filter((r) => r.e !== null && (r.s0 ?? r.s1) !== null);
  return rows.length ? sum(rows.map((r) => r.e - (r.s0 ?? r.s1))) : null;
}
function compare(range, platform) {
  const now = totals(range.from, range.to, platform); const before = totals(range.prevFrom, range.prevTo, platform);
  const g = {};
  for (const k of ['reach', 'impressions', 'views', 'engagement', 'clicks', 'posts']) g[k] = pct(now[k] || 0, before[k]);
  return { now, before, growth: g };
}
const series = (from, to, platform) => db.all(`SELECT substr(published_at,1,10) date, SUM(reach) reach, SUM(${ENG}) engagement, COUNT(*) posts FROM social_posts WHERE is_demo=? AND published_at BETWEEN ? AND ?${cond(platform)} GROUP BY 1 ORDER BY 1`, params(from, to, platform));
const byPlatform = (from, to) => db.all(`SELECT platform, COUNT(*) posts, SUM(reach) reach, SUM(${ENG}) engagement, SUM(clicks) clicks, SUM(CASE WHEN reach>0 THEN ${ENG} END) er FROM social_posts WHERE is_demo=? AND published_at BETWEEN ? AND ? GROUP BY platform ORDER BY reach DESC`, params(from, to))
  .map((r) => ({ ...r, er: undefined, engagementRate: r.reach ? round((r.er / r.reach) * 100) : null }));
const posts = (from, to, platform) => db.all(`SELECT *, ${ENG} engagement FROM social_posts WHERE is_demo=? AND published_at BETWEEN ? AND ?${cond(platform)} ORDER BY published_at DESC`, params(from, to, platform))
  .map((p) => ({ ...p, engagementRate: p.reach ? round((p.engagement / p.reach) * 100) : null }));
const followerSeries = (from, to) => db.all('SELECT a.platform, a.name, f.date, f.followers FROM social_followers f JOIN social_accounts a ON a.id=f.account_id WHERE a.is_demo=? AND f.date BETWEEN ? AND ? ORDER BY f.date', [settings.isDemo(), from, to]);

function group(list, key, minPosts = 3) {
  const m = new Map();
  for (const p of list) if (p.engagementRate !== null) for (const k of [key(p)].flat()) if (k !== null && k !== '') m.set(k, [...(m.get(k) || []), p.engagementRate]);
  return [...m].map(([name, v]) => ({ name, posts: v.length, rate: round(mean(v)) })).filter((x) => x.posts >= minPosts).sort((a, b) => b.rate - a.rate);
}

/** Findings computed only from stored posts. Slots and hashtags need several posts before they are reported. */
function analyse(range, platform) {
  const list = posts(range.from, range.to, platform);
  const rated = list.filter((p) => p.engagementRate !== null).sort((a, b) => b.engagementRate - a.engagementRate);
  // Posting times need more history than the selected range usually has.
  const hist = posts([addDays(isoDate(), -179), range.from].sort()[0], range.to, platform);
  const slot = (p) => { const d = new Date(p.published_at.replace(' ', 'T')); return `${d.getDay()}|${Math.floor(d.getHours() / 3) * 3}`; };
  const times = group(hist, slot, 3).slice(0, 5).map((x) => { const [day, hour] = x.name.split('|').map(Number); return { day, hour, posts: x.posts, rate: x.rate }; });
  const half = Math.floor(rated.length / 2);
  return {
    average: rated.length ? round(mean(rated.map((p) => p.engagementRate))) : null, ratedPosts: rated.length, historyPosts: hist.filter((p) => p.engagementRate !== null).length,
    best: rated.slice(0, Math.min(5, half || 1)), weak: rated.length >= 4 ? rated.slice(-Math.min(5, half)).reverse() : [],
    types: group(list, (p) => p.type || null, 2), hashtags: group(list, (p) => (p.hashtags || '').split(/\s+/).filter(Boolean), 2).slice(0, 12), times,
    negative: db.all(`SELECT * FROM social_interactions WHERE is_demo=? AND sentiment='negative' AND created_at BETWEEN ? AND ?${cond(platform)} ORDER BY created_at DESC LIMIT 20`, params(range.from, range.to, platform)),
  };
}

const NEG = ['keq', 'dobet', 'skadu', 'prish', 'vones', 'shtrenjt', 'zhgenj', 'ankes', 'mungon', 'gabim', 'turp', 'bad', 'worst', 'expired', 'late', 'terribl', 'awful', 'disappoint', 'broken', 'expensive', 'missing', 'refund', 'never again', 'dirty'];
const POS = ['shkelqy', 'mire', 'bukur', 'faleminder', 'perfekt', 'dua', 'preferuar', 'bravo', 'great', 'love', 'excellent', 'thank', 'best', 'delicious', 'amazing', 'perfect'];
/** Keyword sentiment (Albanian + English). Deliberately simple; an AI provider refines wording, not these counts. */
function sentiment(text) {
  const s = String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const n = NEG.filter((w) => s.includes(w)).length; const p = POS.filter((w) => s.includes(w)).length;
  return n && n >= p ? 'negative' : p ? 'positive' : 'neutral';
}

module.exports = { totals, compare, series, byPlatform, posts, followerSeries, analyse, sentiment };
