import { $, api, html, icon, md, on, put, t } from '../core/core.js';
import { ask, composer, copy, empty, engineTag, tabs, typing, chip } from '../core/ui.js';

const log = $('#chat [data-log]'); let current = null;
const ASK = ['Which products are declining?', 'Which products are growing?', 'Which campaigns have the best ROI?', 'Which branches are performing best?', 'Where are marketing costs increasing?', 'What should we promote next month?', 'What business risks should we investigate?'];
const TOOLS = { sales_summary: 'Sales summary', sales_breakdown: 'Sales breakdown', sales_anomalies: 'Sales anomalies', campaign_performance: 'Campaign performance', marketing_spend: 'Marketing cost', stock_status: 'Stock', demand_forecast: 'Demand forecast', social_performance: 'Social media', computed_facts: 'Computed facts' };
const bubble = (m) => (m.role === 'user' ? html`<div class="msg user pre">${m.body}</div>` : html`<div class="msg assistant">${md(m.body)}<div class="meta">${engineTag(m.engine === 'local' ? 'local' : 'ai', m.engine)}${[...new Set((m.tools || []).map((x) => x.name))].map((x) => chip(html`${icon('database')} ${t(TOOLS[x] || x)}`))}<button class="icon-btn sm" data-copy aria-label="${t('Copy')}" title="${t('Copy')}">${icon('copy')}</button></div></div>`);
const bottom = () => { log.scrollTop = log.scrollHeight; };
const start = () => put(log, html`<div class="m-auto text-center">${empty('bot', t('What would you like to know?'), t('Answers show the period and the calculation behind each figure.'))}<div class="suggest">${ASK.map((q) => html`<button type="button" data-ask>${t(q)}</button>`)}</div></div>`);

async function threads() { const { threads: l } = await api.get('/api/assistant/threads'); put('#threads', l.map((x) => html`<div class="thread ${x.id === current && 'active'}"><button type="button" data-open="${x.id}" title="${x.title}">${x.title}</button><button type="button" class="icon-btn sm" data-del="${x.id}" aria-label="${t('Delete')}">${icon('trash-2')}</button></div>`)); }
async function open(id) { current = id; const { messages } = await api.get(`/api/assistant/threads/${id}`); put(log, messages.map(bubble)); bottom(); threads(); }
async function send(text) {
  if (!current) put(log, ''); log.insertAdjacentHTML('beforeend', bubble({ role: 'user', body: text })); log.insertAdjacentHTML('beforeend', html`<div class="msg assistant" id="wait">${typing()}</div>`); bottom();
  try { const r = await api.post('/api/assistant/send', { text, threadId: current, mode: $('#mode').value }); current = r.thread.id; $('#wait').outerHTML = bubble(r.message); threads(); } catch (e) { $('#wait').remove(); log.lastElementChild?.remove(); if (!current) start(); throw e; } finally { bottom(); }
}
if (log) {
  start(); threads(); composer($('#chat [data-form]'), send);
  on(log, 'click', '[data-ask]', (b) => { $('#chat textarea').value = b.textContent; $('#chat [data-form]').requestSubmit(); }); on(log, 'click', '[data-copy]', (b) => copy([...b.closest('.msg').children].filter((c) => !c.classList.contains('meta')).map((c) => c.innerText).join('\n')));
  $('#newChat').onclick = () => { current = null; start(); threads(); $('#chat textarea').focus(); };
  on('#threads', 'click', '[data-open]', (b) => open(Number(b.dataset.open)));
  on('#threads', 'click', '[data-del]', async (b) => { if (!(await ask(t('Delete conversation'), t('This conversation will be deleted permanently.'), { ok: t('Delete'), danger: true }))) return; await api.del(`/api/assistant/threads/${b.dataset.del}`); if (current === Number(b.dataset.del)) { current = null; start(); } threads(); });
}
const openBtn = html`<a class="btn btn-primary" href="https://chatgpt.com/" target="_blank" rel="noopener noreferrer">${icon('external-link')} ${t('Open ChatGPT')}</a>`;
tabs(async (name, first) => {
  if (name !== 'chatgpt' || !first) return;
  put('#gpt', html`<div class="empty">${typing()}<p>${t('Checking whether chatgpt.com allows embedding…')}</p></div>`);
  const r = await api.get('/api/assistant/embed-check').catch(() => ({ allowed: false, reason: 'unreachable' }));
  put('#gpt', r.allowed ? html`<div class="panel-head pb-2"><h2>ChatGPT</h2><div class="end">${openBtn}</div></div><iframe class="chatgpt-frame" src="https://chatgpt.com/" title="ChatGPT"></iframe>` : empty('app-window', r.reason === 'blocked' ? t('ChatGPT cannot be shown inside this page') : t('chatgpt.com could not be reached'), r.reason === 'blocked' ? t('chatgpt.com blocks embedding in other applications. It opens in its own tab, with your own ChatGPT account.') : t('Check the internet connection, or open ChatGPT in a separate tab.'), openBtn));
});
