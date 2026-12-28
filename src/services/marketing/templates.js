'use strict';
// Fill-in drafts used when no AI provider is connected. The UI labels them "Template", never "AI".
const tag = (s) => `#${String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9]/g, '')}`;
const L = {
  sq: {
    p: '[produkti]', b: '[marka]',
    hooks: ['Momentet e vogla e bëjnë ditën.', 'Zgjedhja e thjeshtë për çdo ditë.', 'Gati për diçka të mirë sot?', 'Shija që e ndan me të tjerët.', 'Lista jote e blerjeve sapo u përmirësua.'],
    lines: ['{p} nga {b} është gati për tryezën tënde.', 'Provo {p} nga {b} dhe na trego si të duket.', 'Me {p} nga {b}, përgatitja bëhet më e lehtë.', '{b} sjell {p} më pranë teje.', 'Sot në raft: {p} nga {b}.'],
    ctas: ['Gjeje në dyqanin më të afërt.', 'Vizito dyqanin tonë sot.', 'Shkruaj në koment si e përdor ti.', 'Etiketo dikë që duhet ta provojë.', 'Ruaje postimin për blerjen e radhës.', 'Pyet stafin tonë për më shumë.', 'Shtoje në listën e blerjeve.', 'Na shkruaj për disponueshmërinë.'],
    tags: ['#blerje', '#familja', '#kuzhina', '#ofertat', '#cdodite', '#shije', '#supermarket', '#shqip'], aud: 'Për', obj: 'Objektivi', scene: 'Skena', screen: 'Teksti në ekran', voice: 'Zëri', subject: 'Tema', preview: 'Parapamja', hello: 'Përshëndetje,', bye: 'Me respekt,', concept: 'Koncepti', msg: 'Mesazhi kryesor', mech: 'Mekanizmi', chan: 'Kanalet', time: 'Afati', fill: '[plotëso]',
    shots: ['Pamje e afërt e produktit', 'Dikush e merr nga rafti', 'Përdorimi në kuzhinë', 'Reagimi i familjes', 'Produkti dhe logoja'], cat: 'Përshkrimi zyrtar: [shto përbërësit, peshën dhe ruajtjen nga etiketa].',
  },
  en: {
    p: '[product]', b: '[brand]',
    hooks: ['Small moments make the day.', 'The simple choice for every day.', 'Ready for something good today?', 'A taste worth sharing.', 'Your shopping list just got better.'],
    lines: ['{p} by {b} is ready for your table.', 'Try {p} by {b} and tell us what you think.', 'With {p} by {b}, preparation gets easier.', '{b} brings {p} closer to you.', 'On the shelf today: {p} by {b}.'],
    ctas: ['Find it in your nearest store.', 'Visit our store today.', 'Tell us in the comments how you use it.', 'Tag someone who should try it.', 'Save this post for your next shop.', 'Ask our team for more.', 'Add it to your shopping list.', 'Message us about availability.'],
    tags: ['#shopping', '#family', '#kitchen', '#offers', '#everyday', '#taste', '#supermarket', '#food'], aud: 'For', obj: 'Objective', scene: 'Scene', screen: 'On-screen text', voice: 'Voice', subject: 'Subject', preview: 'Preview', hello: 'Hello,', bye: 'Kind regards,', concept: 'Concept', msg: 'Key message', mech: 'Mechanics', chan: 'Channels', time: 'Timeline', fill: '[fill in]',
    shots: ['Product close-up', 'Someone takes it from the shelf', 'Used in the kitchen', 'Family reaction', 'Product and logo'], cat: 'Official details: [add ingredients, weight and storage from the label].',
  },
};
const supports = (l) => !!L[l];

function render(i, n = 0) {
  const w = L[i.language] || L.sq;
  const at = (a, k = 0) => a[(n + k) % a.length];
  const v = (s) => s.replace('{p}', i.product || w.p).replace('{b}', i.brand || w.b);
  const tags = [i.brand, i.product].filter(Boolean).map(tag).concat(w.tags.slice(n % 3, (n % 3) + 5)).join(' ');
  const hook = at(w.hooks); const line = v(at(w.lines)); const cta = at(w.ctas);
  const extra = i.instructions ? `\n\n[${i.instructions}]` : '';
  const scenes = (sec) => w.shots.map((s, k) => `${w.scene} ${k + 1} (${k * sec}-${(k + 1) * sec}s): ${s}\n  ${w.screen}: ${[hook, v(at(w.lines, 1)), i.objective || w.fill, v(at(w.lines, 2)), cta][k]}`).join('\n');
  switch (i.kind) {
    case 'headline': return w.hooks.map((h, k) => `${k + 1}. ${(k + n) % 2 ? h : v(w.lines[(k + n) % w.lines.length])}`).join('\n');
    case 'cta': return w.ctas.map((_, k) => `- ${at(w.ctas, k)}`).join('\n');
    case 'hashtags': return [i.brand, i.product, i.campaignType].filter(Boolean).map(tag).concat(w.tags).join(' ');
    case 'product_description': return `${i.product || w.p} – ${i.brand || w.b}\n\n${line} ${hook}\n\n${w.cat}${extra}`;
    case 'email': return `${w.subject}: ${hook}\n${w.preview}: ${line}\n\n${w.hello}\n\n${line} ${v(at(w.lines, 2))}\n\n${cta}\n\n${w.bye}\n${i.brand || w.b}${extra}`;
    case 'promo_campaign': case 'video_plan': return `${w.concept}: ${hook}\n${w.msg}: ${line}\n${w.aud}: ${i.audience || w.fill}\n${w.obj}: ${i.objective || w.fill}\n${w.mech}: ${i.campaignType || w.fill}\n${w.chan}: ${i.platform || 'Facebook, Instagram, TikTok'}\n${w.time}: ${w.fill}\nCTA: ${cta}${extra}`;
    case 'tiktok_script': case 'reels_script': case 'storyboard': return `${scenes(3)}\n\n${w.voice}: ${hook} ${line} ${cta}\n\n${tags}${extra}`;
    case 'reels_concept': case 'tiktok_ideas': return w.shots.map((s, k) => `${k + 1}. ${s} – "${at(w.hooks, k)}"`).join('\n') + extra;
    case 'captions': return [hook, line, v(at(w.lines, 1)), cta].map((s, k) => `00:${String(k * 3).padStart(2, '0')} ${s}`).join('\n');
    case 'voiceover': return `${hook} …\n${line} …\n${cta}${extra}`;
    case 'story': return `1/3 ${hook}\n2/3 ${line}\n3/3 ${cta}${extra}`;
    case 'ad_copy': return `${hook}\n${line}\n→ ${cta}${extra}`;
    default: return `${hook}\n\n${line}${i.audience ? `\n${w.aud} ${i.audience}.` : ''}\n\n${cta}\n\n${tags}${extra}`;
  }
}
function shorten(body) {
  const parts = body.split(/(?<=[.!?…])\s+|\n+/).map((s) => s.trim()).filter(Boolean);
  if (parts.length < 3) return body;
  const keep = Math.ceil(parts.length / 2);
  return [...parts.slice(0, keep - 1), parts[parts.length - 1]].join('\n');
}
module.exports = { render, shorten, supports };
