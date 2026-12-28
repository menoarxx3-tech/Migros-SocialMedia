// Public website chat. No login or cookies; a random session id lives in this browser only.
import { $, html, paintIcons, store, t } from '../core/core.js';

paintIcons(); const log = $('#log'); const hello = log.innerHTML; const ta = $('#f textarea'); let session = store.get('chat', ''); let last = '';
async function poll() {
  if (!session) return; try {
    const r = await fetch(`/api/public/chat?session=${session}`); if (!r.ok) return; const d = await r.json(); const key = `${d.status}|${d.messages.at(-1)?.id}`; if (key === last) return; last = key;
    log.innerHTML = hello; log.insertAdjacentHTML('beforeend', d.messages.map((m) => html`<div class="msg pre ${m.role === 'customer' ? 'user' : 'assistant'}">${m.body}</div>`).join('')); if (d.messages.at(-1)?.role === 'customer') log.insertAdjacentHTML('beforeend', html`<div class="muted small text-center">${t('Received. We will answer here.')}</div>`); log.scrollTop = log.scrollHeight;
  } catch { /* offline: try again on the next tick */ }
}
$('#f').addEventListener('submit', async (e) => { e.preventDefault(); const text = ta.value.trim(); if (!text) return; const b = $('#f button'); b.disabled = true; try { const r = await fetch('/api/public/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text, session }) }); const d = await r.json(); if (!r.ok) throw new Error(d.error?.message); ta.value = ''; session = d.session; store.set('chat', session); await poll(); } catch (x) { log.insertAdjacentHTML('beforeend', html`<div class="note bad">${x.message || t('Something went wrong.')}</div>`); } finally { b.disabled = false; ta.focus(); } });
ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('#f').requestSubmit(); } }); poll(); setInterval(poll, 4000);
