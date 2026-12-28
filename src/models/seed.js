'use strict';
// Generates clearly fictional sample data (is_demo = 1). Brands, branches and competitors do not exist.
const db = require('./db');
const { isoDate, addDays, eachDay, hash, parseDay } = require('../utils');

function rng(seed) { let a = seed; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const BRANDS = [['Alba Lakt', 'Bulmet i freskët për familjen', 'I ngrohtë dhe familjar', '#2f6fed'], ['Kafe Korabi', 'Kafe e pjekur vendore', 'Energjik dhe miqësor', '#7c4dde'], ['Vjosa Drinks', 'Ujë dhe pije freskuese', 'I freskët dhe rinor', '#00b894'], ['Dardania Snack', 'Ushqime të lehta', 'Argëtues', '#f2a600'], ['Pastër+', 'Produkte pastrimi', 'Praktik dhe i qartë', '#e24d8b']];
// sku, name, brand, category, price, cost, base units/day/branch, story
const PRODUCTS = [
  ['D-1001', 'Qumësht i freskët 1L', 0, 'Bulmet', 1.35, 0.98, 26], ['D-1002', 'Kos natyral 500g', 0, 'Bulmet', 1.1, 0.74, 18], ['D-1003', 'Kos frutash 150g', 0, 'Bulmet', 0.65, 0.41, 20, 'stockout'], ['D-1004', 'Djathë i bardhë 400g', 0, 'Bulmet', 3.9, 2.85, 11],
  ['D-1005', 'Gjalpë 250g', 0, 'Bulmet', 2.8, 2.05, 7], ['D-2001', 'Kafe espresso 250g', 1, 'Kafe & Çaj', 4.2, 2.9, 12, 'price'], ['D-2002', 'Kafe turke 200g', 1, 'Kafe & Çaj', 2.6, 1.75, 14], ['D-2003', 'Kapsula kafeje 10 copë', 1, 'Kafe & Çaj', 3.5, 2.2, 6, 'grow'],
  ['D-2004', 'Çaj mali 20 filtra', 1, 'Kafe & Çaj', 1.4, 0.8, 5, 'winter'], ['D-3001', 'Ujë mineral 1.5L', 2, 'Pije', 0.5, 0.27, 40, 'summer'], ['D-3002', 'Lëng portokalli 1L', 2, 'Pije', 1.7, 1.12, 13, 'campaign'], ['D-3003', 'Çaj i ftohtë pjeshkë 1.5L', 2, 'Pije', 1.25, 0.78, 12, 'summer'],
  ['D-3004', 'Pije energjike 250ml', 2, 'Pije', 1.1, 0.66, 10], ['D-4001', 'Patatina me kripë 150g', 3, 'Snack', 1.5, 0.92, 16], ['D-4002', 'Biskota kakao 200g', 3, 'Snack', 1.3, 0.8, 15], ['D-4003', 'Çokollatë qumështi 100g', 3, 'Snack', 1.2, 0.76, 17, 'branch'],
  ['D-4004', 'Kikirikë të pjekur 200g', 3, 'Snack', 1.6, 1.02, 8], ['D-5001', 'Detergjent enësh 750ml', 4, 'Pastrim', 1.8, 1.08, 9], ['D-5002', 'Detergjent rrobash 3kg', 4, 'Pastrim', 8.9, 6.3, 5], ['D-5003', 'Letër kuzhine 4 rula', 4, 'Pastrim', 2.4, 1.6, 10],
];
const HOURS = 'E hënë–E shtunë 07:30–22:00, E diel 08:00–20:00';
const BRANCHES = [['Dega Demo Qendër', 'Tiranë', 1.35], ['Dega Demo Liqeni', 'Tiranë', 1.05], ['Dega Demo Durrës', 'Durrës', 0.95], ['Dega Demo Prishtinë', 'Prishtinë', 1.15], ['Dega Demo Vlorë', 'Vlorë', 0.75]];
const DEMO_TABLES = ['conversation_messages', 'conversations', 'calendar_items', 'social_interactions', 'social_posts', 'social_followers', 'social_accounts', 'competitor_activity', 'competitor_prices', 'competitors', 'campaign_results', 'marketing_spend', 'campaigns', 'inventory', 'sales', 'products', 'branches', 'brands', 'kb_documents'];

function clear() {
  db.tx(() => {
    for (const t of DEMO_TABLES) {
      if (t === 'conversation_messages') db.run('DELETE FROM conversation_messages WHERE conversation_id IN (SELECT id FROM conversations WHERE is_demo=1)');
      else if (t === 'social_followers') db.run('DELETE FROM social_followers WHERE account_id IN (SELECT id FROM social_accounts WHERE is_demo=1)');
      else db.run(`DELETE FROM ${t} WHERE is_demo=1`);
    }
  });
}

function seed(days = 400) {
  clear();
  const r = rng(20240607); const near = (x, s = 0.2) => x * (1 + (r() + r() - 1) * s); const today = isoDate(); const D = 1;
  db.tx(() => {
    BRANDS.forEach(([name, description, tone, color]) => db.insert('brands', { name, description, tone, color, is_demo: D }));
    const branches = BRANCHES.map(([name, city, w], i) => ({ w, name, id: db.insert('branches', { name, city, address: `Rruga Demo ${i + 1}, ${city}`, phone: `+000 00 000 00${i + 1}`, hours: HOURS, is_demo: D }).id }));
    const products = PRODUCTS.map(([sku, name, b, category, price, cost, base, story]) => ({ sku, name, brand: BRANDS[b][0], price, cost, base, story, category, id: db.insert('products', { sku, name, brand: BRANDS[b][0], category, price, cost, is_demo: D }).id }));
    const start = addDays(today, -(days - 1)); const all = eachDay(start, today);
    all.forEach((date, i) => {
      const d = parseDay(date); const left = all.length - 1 - i; const wk = [0.8, 0.9, 0.92, 0.95, 1, 1.22, 1.35][(d.getDay() + 6) % 7]; const heat = Math.cos(((d.getMonth() - 6.5) / 12) * 2 * Math.PI);
      const trend = 0.92 + 0.16 * (i / all.length); const festive = d.getMonth() === 11 && d.getDate() > 14 ? 1.18 : 1; const part = date === today ? 0.45 : 1;
      for (const p of products) for (const [k, b] of branches.entries()) {
        let f = 1; let price = p.price;
        if (p.story === 'stockout') f = left < 16 ? Math.max(0.05, left / 26) : 1;
        if (p.story === 'price') { if (left < 26) { f = 0.62; } else price = p.price * 0.88; }
        if (p.story === 'grow') f = left < 100 ? 1 + (100 - left) / 90 : 1;
        if (p.story === 'campaign') f = left < 24 ? 1.55 : 1;
        if (p.story === 'branch') f = k === 3 && left < 28 ? 0.12 : 1;
        if (p.story === 'summer') f = 1 + 0.45 * heat;
        if (p.story === 'winter') f = 1 - 0.5 * heat;
        if (k === 4 && left < 30) f *= 0.86;
        const q = Math.round(near(p.base * b.w * wk * trend * festive * f * part, 0.45));
        if (q > 0) db.insert('sales', { date, product_id: p.id, branch_id: b.id, quantity: q, revenue: Math.round(q * price * 100) / 100, row_hash: hash(`demo|${date}|${p.id}|${b.id}`), is_demo: D });
      }
    });
    products.forEach((p, i) => branches.forEach((b, k) => {
      const v = p.base * b.w; const min = Math.round(v * 6); let q = Math.round(v * (8 + r() * 14));
      if (p.story === 'stockout') q = k === 0 ? 9 : 0; if (['D-2003', 'D-3002'].includes(p.sku)) q = Math.round(v * 2.5); if (['D-5002', 'D-4004'].includes(p.sku)) q = Math.round(v * 150);
      const perish = p.category === 'Bulmet';
      db.insert('inventory', { product_id: p.id, branch_id: b.id, quantity: q, min_stock: min, lead_time_days: [3, 5, 7, 10][i % 4], expiry_date: perish ? addDays(today, 6 + Math.floor(r() * 30)) : addDays(today, 60 + Math.floor(r() * 300)), updated_at: `${today} 06:00:00`, is_demo: D });
    }));

    const C = [
      ['Mëngjesi me Alba Lakt', 0, 'Qumësht i freskët 1L', 'Rritje e shitjeve', 'Familje me fëmijë', -58, -28, 1800, ['Facebook', 'Instagram'], 'completed', 'Mëngjes i plotë për të gjithë.', 2.1],
      ['Lëng portokalli – Dimër me vitamina', 2, 'Lëng portokalli 1L', 'Rritje e shitjeve', 'Të rritur 25–45', -23, 12, 2400, ['Facebook', 'Instagram', 'TikTok'], 'active', 'Bli 2 lëngje portokalli dhe merr një ujë mineral dhuratë.', 2.9],
      ['Pushimi i kafesë', 1, 'Kapsula kafeje 10 copë', 'Njohje e markës', 'Profesionistë urbanë', -40, 5, 1500, ['Instagram', 'LinkedIn'], 'active', 'Kafja jote e preferuar tani në kapsula.', 1.6],
      ['Snack Time TikTok', 3, 'Patatina me kripë 150g', 'Angazhim', 'Të rinj 16–24', -30, -3, 1100, ['TikTok'], 'completed', 'Krisi, shija, momenti.', 0.55],
      ['Shtëpi e pastër', 4, 'Detergjent rrobash 3kg', 'Rritje e shitjeve', 'Familje', 10, 40, 2000, ['Facebook'], 'planned', '', 0],
    ].map(([name, b, product, objective, audience, s, e, budget, platforms, status, message, roas]) => ({ s, e, budget, platforms, roas, status, id: db.insert('campaigns', { name, brand: BRANDS[b][0], product, objective, audience, start_date: addDays(today, s), end_date: addDays(today, e), budget, platforms, message, status, expected_kpis: { ctr: 1.8, conversions: Math.round(budget / 4), roi: 60 }, creatives: ['A', 'B', 'C'].map((v) => ({ variant: v, title: `Kreativi ${v}` })), is_demo: D }).id }));
    for (const c of C) {
      if (!c.roas) continue; const len = c.e - c.s + 1;
      for (let d = c.s; d <= Math.min(c.e, -1); d += 1) ['A', 'B', 'C'].forEach((variant, vi) => {
        const cost = near(c.budget / len / 3, 0.3); const impressions = Math.round(near(cost * 210, 0.25)); const clicks = Math.round(impressions * near([0.016, 0.021, 0.0145][vi], 0.3)); const conversions = Math.round(clicks * near([0.075, 0.092, 0.07][vi], 0.5));
        db.insert('campaign_results', { campaign_id: c.id, date: addDays(today, d), variant, channel: c.platforms[(d + vi + 600) % c.platforms.length], impressions, clicks, engagements: Math.round(impressions * near(0.045, 0.4)), conversions, cost: Math.round(cost * 100) / 100, revenue: Math.round(cost * near(c.roas * [0.9, 1.25, 0.8][vi], 0.4) * 100) / 100, row_hash: hash(`demo|c${c.id}|${d}|${variant}`), is_demo: D });
      });
    }
    for (let d = 180; d >= 1; d -= 1) { const date = addDays(today, -d); const g = parseDay(date).getDate();
      if (g === 1) [['Fletëpalosje', 420], ['Radio', 350]].forEach(([channel, a]) => db.insert('marketing_spend', { date, channel, description: 'Kosto mujore (demo)', amount: Math.round(near(a * (d < 45 && channel === 'Radio' ? 1.5 : 1), 0.1)), row_hash: hash(`demo|m|${date}|${channel}`), is_demo: D }));
      if (d % 7 === 0) db.insert('marketing_spend', { date, channel: 'Promovim në dyqan', description: 'Degustim (demo)', amount: Math.round(near(95, 0.3)), row_hash: hash(`demo|p|${date}`), is_demo: D }); }

    const S = [['facebook', 'Demo Page', 18400, 9], ['instagram', 'demo.market', 12650, 22], ['tiktok', '@demo.market', 6900, 31], ['youtube', 'Demo Channel', 1350, 2], ['linkedin', 'Demo Company', 2100, 3]].map(([platform, name, followers, g]) => {
      const id = db.insert('social_accounts', { platform, name, status: 'demo', followers, is_demo: D }).id;
      for (let d = 180; d >= 0; d -= 1) db.insert('social_followers', { account_id: id, date: addDays(today, -d), followers: Math.round(followers - d * g * (0.9 + 0.1 * Math.sin(d / 9))) });
      return { id, platform, followers };
    });
    const T = { facebook: ['Photo', 'Video', 'Link'], instagram: ['Reel', 'Carousel', 'Photo'], tiktok: ['Video'], youtube: ['Video'], linkedin: ['Post', 'Link'] }; const K = { Reel: 1.75, Video: 1.35, Carousel: 1.1, Photo: 0.85, Post: 0.8, Link: 0.5 };
    const TX = ['{p} – gati për mëngjesin tuaj. #mengjes #familja', 'Recetë e shpejtë me {p}. #receta #kuzhina', 'Çfarë zgjidhni sot? {p} ju pret në raft. #cdodite', 'Prapa skenave: si zgjedhim {p}. #cilesi', 'Fundjavë me {p} dhe miq. #fundjave #miqte', 'Një ide e thjeshtë me {p}. #ide #kuzhina'];
    const posts = [];
    for (let d = 180; d >= 0; d -= 1) S.forEach((s, si) => {
      if (r() > [0.55, 0.6, 0.42, 0.08, 0.14][si]) return;
      const type = T[s.platform][Math.floor(r() * T[s.platform].length)]; const hour = [9, 12, 15, 18, 20][Math.floor(r() * 5)]; const day = parseDay(addDays(today, -d)).getDay();
      const boost = K[type] * (hour >= 18 ? 1.3 : hour === 12 ? 1.05 : 0.85) * ([4, 5].includes(day) ? 1.15 : 1); const reach = Math.round(near(s.followers * 0.23 * (0.7 + 0.3 * boost), 0.6)); const eng = reach * near(0.034 * boost, 0.7);
      const text = TX[Math.floor(r() * TX.length)]; const content = text.replace('{p}', products[Math.floor(r() * products.length)].name); if (d === 0 && hour > new Date().getHours()) return;
      const id = db.insert('social_posts', { account_id: s.id, platform: s.platform, external_id: `demo-${d}-${si}`, published_at: `${addDays(today, -d)} ${String(hour).padStart(2, '0')}:${String(Math.floor(r() * 4) * 15).padStart(2, '0')}:00`, type, content, hashtags: (content.match(/#\S+/g) || []).join(' '), reach, impressions: Math.round(reach * near(1.4, 0.2)), views: ['Reel', 'Video'].includes(type) ? Math.round(reach * near(1.2, 0.3)) : null, likes: Math.round(eng * 0.8), comments: Math.round(eng * 0.09), shares: Math.round(eng * 0.11), clicks: Math.round(reach * near(0.012, 0.8)), is_demo: D }).id;
      posts.push({ id, d, s });
    });
    const IX = [['positive', 'Shumë i mirë, e blejmë çdo javë!'], ['neutral', 'A gjendet edhe në degën e Vlorës?'], ['negative', 'Kosi ishte i skaduar, jam i zhgënjyer.'], ['neutral', 'Sa kushton paketimi i madh?'], ['positive', 'Shije perfekte, bravo!'], ['negative', 'Porosia erdhi me vonesë dhe mungonte një produkt.'], ['positive', 'Faleminderit për recetën!'], ['neutral', 'Kur fillon oferta?'], ['negative', 'Kafja u shtrenjtua shumë këtë muaj.']];
    posts.filter((p) => p.d < 30).forEach((p, i) => { const [sentiment, text] = IX[i % IX.length]; db.insert('social_interactions', { account_id: p.s.id, platform: p.s.platform, post_id: p.id, external_id: `demo-i-${i}`, kind: i % 5 === 4 ? 'message' : 'comment', author: `Përdorues Demo ${i + 1}`, text, sentiment, created_at: `${addDays(today, -p.d)} ${String(8 + (i % 12)).padStart(2, '0')}:2${i % 10}:00`, is_demo: D }); });

    [['Recetë: smoothie me kos', 'instagram', 'Recetë', 'published', -4, '18:00'], ['Oferta e lëngut të portokallit', 'facebook', 'Promovim', 'published', -1, '12:00'], ['Reel: pushimi i kafesë', 'instagram', 'Produkt', 'scheduled', 1, '18:30'], ['TikTok: sfida e patatinave', 'tiktok', 'Argëtim', 'scheduled', 3, '20:00'], ['Këshilla pastrimi', 'facebook', 'Këshilla', 'draft', 5, '10:00'], ['Ekipi ynë', 'linkedin', 'Kompania', 'draft', 7, '09:00'], ['Fundjava familjare', 'facebook', 'Komunitet', 'scheduled', 9, '18:00']]
      .forEach(([title, platform, category, status, d, h], i) => db.insert('calendar_items', { title, body: `${title} (demo)`, platform, category, status, scheduled_at: `${addDays(today, d)} ${h}:00`, campaign_id: i === 1 ? C[1].id : i === 2 ? C[2].id : null, is_demo: D }));

    const K1 = [['Konkurrenti A', 'Supermarket', 'Rrjet i madh', 'Shërbim i ngadaltë'], ['Konkurrenti B', 'Diskont', 'Çmime të ulëta', 'Asortiment i kufizuar']].map(([name, segment, strengths, weaknesses]) => db.insert('competitors', { name, segment, strengths, weaknesses, notes: 'Konkurrent fiktiv për demonstrim', is_demo: D }).id);
    products.slice(0, 14).forEach((p, i) => K1.forEach((c, k) => [40, 6].forEach((ago) => { const f = p.story === 'price' ? 0.86 : k ? 0.95 : 1.03; const price = Math.round(near(p.price * f, 0.05) * 100) / 100; db.insert('competitor_prices', { competitor_id: c, product_id: p.id, product_name: p.name, price, promo: (i + k) % 6 === 0 && ago === 6 ? 1 : 0, date: addDays(today, -ago), source: 'demo', row_hash: hash(`demo|cp|${c}|${p.id}|${ago}`), is_demo: D }); })));
    [[K1[1], 'promotion', 'Javë zbritjesh për kafenë', 'Zbritje në raft dhe fletëpalosje', -8], [K1[0], 'social', 'Seri recetash në TikTok', 'Postime ditore me krijues vendorë', -12], [K1[0], 'opening', 'Hapje e një dege të re', 'Zona qendrore', -25]].forEach(([competitor_id, kind, title, detail, d]) => db.insert('competitor_activity', { competitor_id, kind, title, detail, date: addDays(today, d), is_demo: D }));

    const kb = db.insert('kb_documents', { name: 'Pyetje të shpeshta (demo).txt', type: 'txt', approved: 1, chunks: 4, is_demo: D }).id;
    ['Kthimi i produkteve: Produktet e papërdorura kthehen brenda 7 ditëve me faturë. Produktet ushqimore të freskëta kthehen vetëm nëse kanë defekt.\nReturns: Unused products can be returned within 7 days with the receipt. Fresh food can be returned only if faulty.',
      'Dërgesa në shtëpi: Dërgesa kryhet çdo ditë nga ora 10:00 deri në 19:00 në Tiranë dhe Prishtinë.\nHome delivery: Deliveries run every day from 10:00 to 19:00 in Tirana and Prishtina.',
      'Mënyrat e pagesës: Pranohen para në dorë dhe karta bankare.\nPayment methods: We accept cash and bank cards.',
      'Produkt i skaduar ose i dëmtuar: Mos e përdorni. Sillni produktin dhe faturën në degë ose na shkruani; një koleg do ta trajtojë ankesën brenda ditës.\nExpired or damaged product: Do not use it. Bring the product and receipt to the store or write to us; a colleague will handle the complaint the same day.']
      .forEach((text, idx) => db.insert('kb_chunks', { document_id: kb, idx, text }));
    [['Klient Demo 1', 'general', 'open', [['customer', 'A jeni hapur të dielën?', 'sent'], ['assistant', `Dega Demo Qendër (Tiranë) – Orari: ${HOURS}`, 'suggested']]], ['Klient Demo 2', 'complaint', 'handoff', [['customer', 'Bleva një kos të skaduar dje, dua ta kthej.', 'sent']]], ['Demo Customer 3', 'promotion', 'closed', [['customer', 'Do you have any offer on orange juice?', 'sent'], ['agent', 'Yes, buy 2 orange juices and get a mineral water free.', 'sent']]]]
      .forEach(([customer, category, status, ms], i) => { const id = db.insert('conversations', { channel: i === 2 ? 'facebook' : 'website', customer, category, status, is_demo: D, created_at: `${addDays(today, -i)} 0${8 - i}:15:00`, updated_at: `${addDays(today, -i)} 0${8 - i}:20:00` }).id; ms.forEach(([role, body, st]) => db.insert('conversation_messages', { conversation_id: id, role, body, status: st, engine: role === 'assistant' ? 'local' : null, sources: [], created_at: `${addDays(today, -i)} 0${8 - i}:15:00` })); });
  });
}
/** Sample data ends "today"; when the app is opened days later it is generated again so ranges stay filled. */
function refreshIfStale() { const last = db.get('SELECT MAX(date) d FROM sales WHERE is_demo=1').d; if (last !== isoDate()) seed(); }
module.exports = { seed, clear, refreshIfStale };
