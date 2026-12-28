// Application shell: theme, language, search, notifications, live events.
import { $, $$, api, fmt, html, dateText, icon, paintIcons, put, t } from './core/core.js';
import { busy, empty, formModal, toast } from './core/ui.js';

paintIcons();
const clock = () => { $('#clock').textContent = dateText(new Date(), { weekday: 'short', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }); };
clock(); setInterval(clock, 20000);
$('#menuBtn').onclick = () => document.body.classList.toggle('nav-open'); $('#backdrop').onclick = () => document.body.classList.remove('nav-open');
$('.nav-item.active')?.scrollIntoView({ block: 'nearest' });

$('#themeBtn').onclick = () => { const h = document.documentElement; const n = h.dataset.bsTheme === 'dark' ? 'light' : 'dark'; h.dataset.bsTheme = n; put('#themeBtn', icon(n === 'dark' ? 'sun' : 'moon')); document.dispatchEvent(new Event('themechange')); api.patch('/api/me', { theme: n }).catch(() => {}); };
$$('[data-lang]').forEach((b) => { b.onclick = () => busy(b, async () => { await api.patch('/api/me', { lang: b.dataset.lang }); window.location.reload(); }); });
$('#profileBtn').onclick = () => formModal({ title: t('My profile'), list: [{ name: 'name', label: t('Your name'), required: true, wide: true, value: $('.dropdown-menu b')?.textContent }], values: { name: $('#profileBtn').closest('.dropdown-menu').querySelector('b').textContent }, onSubmit: async (v) => { await api.patch('/api/me', v); window.location.reload(); } });
$('#passwordBtn').onclick = () => formModal({ title: t('Change password'), list: [{ name: 'current', label: t('Current password'), type: 'password', required: true, wide: true }, { name: 'password', label: t('New password'), type: 'password', required: true, wide: true, help: t('At least 10 characters.') }], onSubmit: async (v) => { await api.post('/api/me/password', v); toast(t('Password changed')); } });

// Global search
const modal = new bootstrap.Modal('#searchModal'); const input = $('#searchInput'); const out = $('#searchResults'); let timer; let seq = 0;
const openSearch = () => { modal.show(); }; $('#searchBtn').onclick = openSearch;
$('#searchModal').addEventListener('shown.bs.modal', () => { input.focus(); input.select(); });
document.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openSearch(); } });
input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(async () => {
  const q = input.value.trim(); if (q.length < 2) { put(out, ''); return; } const n = (seq += 1);
  try { const { results } = await api.get(`/api/search?q=${encodeURIComponent(q)}`); if (n !== seq) return; put(out, results.length ? results.map((r, i) => html`<a href="${r.href}" class="${i === 0 && 'sel'}">${icon(r.icon)}<span>${r.title}</span><small>${r.type}</small></a>`) : empty('search-x', t('No results'), t('Try another word.'))); } catch (e) { put(out, empty('circle-alert', e.message, '')); }
}, 180); });
input.addEventListener('keydown', (e) => { const l = $$('a', out); if (!l.length) return; let i = l.findIndex((a) => a.classList.contains('sel')); if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); l[i]?.classList.remove('sel'); i = (i + (e.key === 'ArrowDown' ? 1 : -1) + l.length) % l.length; l[i].classList.add('sel'); l[i].scrollIntoView({ block: 'nearest' }); } else if (e.key === 'Enter') { e.preventDefault(); l[Math.max(i, 0)].click(); } });

// Notifications
const LV = { info: 'info', success: 'success', warning: 'warning', error: 'error' };
async function loadNotifications() {
  const { unread, items } = await api.get('/api/notifications').catch(() => ({ unread: 0, items: [] }));
  const c = $('#notiCount'); c.hidden = !unread; c.textContent = unread > 99 ? '99+' : unread;
  put('#notiList', items.length ? items.map((n) => html`<a class="noti-item ${!n.is_read && 'unread'}" href="${n.link || '#'}" data-n="${n.id}"><span class="dot ${LV[n.level]}"></span><div><b>${t(n.title)}</b><div class="muted">${n.body}</div><small class="muted">${fmt.time(n.created_at)}</small></div></a>`) : empty('bell-off', t('No notifications'), t('Alerts and automation results appear here.')));
}
loadNotifications();
$('#notiList').addEventListener('click', (e) => { const a = e.target.closest('[data-n]'); if (a) fetch('/api/notifications/read', { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': $('meta[name="csrf"]').content }, body: JSON.stringify({ id: a.dataset.n }) }); });
$('#notiRead').onclick = (e) => busy(e.currentTarget, async () => { await api.post('/api/notifications/read'); await loadNotifications(); });

const socket = window.io({ transports: ['websocket', 'polling'] });
socket.on('notification', (n) => { toast(html`<b>${t(n.title)}</b><br>${n.body}`, n.level in LV ? n.level : 'info'); loadNotifications(); });
for (const ev of ['support', 'workflow']) socket.on(ev, (d) => document.dispatchEvent(new CustomEvent(`live:${ev}`, { detail: d })));
