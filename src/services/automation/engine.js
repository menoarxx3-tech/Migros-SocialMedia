'use strict';
const cron = require('node-cron');
const db = require('../../models/db');
const { TASKS } = require('./tasks');
const { notify, emit } = require('../notify');
const { translator } = require('../../utils/i18n');
const logger = require('../../utils/logger');
const { AppError, isoDateTime, parseJson } = require('../../utils');

const jobs = new Map(); const running = new Set();
const parse = (w) => ({ ...w, params: parseJson(w.params, {}), label: TASKS[w.task]?.label || w.task });
const list = () => db.all(`SELECT w.*, r.status last_status, r.started_at last_run, r.message last_message FROM workflows w LEFT JOIN workflow_runs r ON r.id=(SELECT MAX(id) FROM workflow_runs x WHERE x.workflow_id=w.id) ORDER BY w.id`).map(parse).map((w) => ({ ...w, next: nextRun(w.id) }));
const nextRun = (id) => { try { const d = jobs.get(id)?.getNextRun?.(); return d ? isoDateTime(d) : null; } catch { return null; } };
const runs = (id) => db.all(`SELECT r.*, w.name FROM workflow_runs r JOIN workflows w ON w.id=r.workflow_id ${id ? 'WHERE r.workflow_id=?' : ''} ORDER BY r.id DESC LIMIT 100`, id ? [Number(id)] : []);

function schedule(w) {
  jobs.get(w.id)?.stop(); jobs.delete(w.id);
  if (w.enabled && TASKS[w.task] && cron.validate(w.cron)) jobs.set(w.id, cron.schedule(w.cron, () => { run(w.id, 'schedule').catch(() => {}); }));
}
function start() {
  // A run that was interrupted by closing the app is marked as failed instead of staying "running".
  db.run("UPDATE workflow_runs SET status='failed', message='Interrupted: the application was closed', finished_at=? WHERE status='running'", isoDateTime());
  db.all('SELECT * FROM workflows').forEach(schedule);
}
const stop = () => { for (const j of jobs.values()) j.stop(); jobs.clear(); };
function check({ task, cron: c }) {
  if (task !== undefined && !TASKS[task]) throw new AppError('Choose a task.', 422, 'VALIDATION', { task: 'Required' });
  if (c !== undefined && (!cron.validate(c) || c.trim().split(/\s+/).length !== 5)) throw new AppError('The schedule is not a valid cron expression.', 422, 'VALIDATION', { cron: 'Use 5 fields, for example 0 8 * * 1' });
}
const create = (w) => { check(w); const { id } = db.insert('workflows', w); schedule(db.byId('workflows', id)); return id; };
const change = (id, w) => { check(w); if (!db.byId('workflows', Number(id))) throw new AppError('Workflow not found', 404); db.update('workflows', Number(id), w); schedule(db.byId('workflows', Number(id))); };
const remove = (id) => { jobs.get(Number(id))?.stop(); jobs.delete(Number(id)); db.remove('workflows', Number(id)); };

async function run(id, trigger = 'manual') {
  const w = db.byId('workflows', Number(id));
  if (!w) throw new AppError('Workflow not found', 404);
  if (running.has(w.id)) throw new AppError('This workflow is already running.', 409);
  running.add(w.id);
  const runId = db.insert('workflow_runs', { workflow_id: w.id, trigger, status: 'running', started_at: isoDateTime() }).id;
  emit('workflow', { id: w.id, status: 'running' });
  let out;
  try {
    const r = await TASKS[w.task].run(parseJson(w.params, {}), translator());
    out = { status: 'success', message: r.message || '', output: r.output || null };
  } catch (e) {
    logger.error(`Workflow "${w.name}" failed`, e);
    out = { status: 'failed', message: e.message };
    notify({ level: 'error', title: 'Automation failed', body: `${w.name}: ${e.message}`, link: '/automation' });
  } finally { running.delete(w.id); }
  db.update('workflow_runs', runId, { ...out, finished_at: isoDateTime() });
  emit('workflow', { id: w.id, status: out.status });
  return db.byId('workflow_runs', runId);
}
function seedDefaults() {
  if (db.get('SELECT 1 x FROM workflows LIMIT 1')) return;
  const t = translator();
  for (const k of ['daily_sales', 'sales_drop', 'low_stock', 'marketing_report', 'social_insights', 'campaign_report', 'backup']) db.insert('workflows', { name: t(TASKS[k].label), task: k, cron: TASKS[k].cron, params: {}, enabled: k === 'backup' ? 1 : 0 });
}
module.exports = { list, runs, start, stop, create, change, remove, run, seedDefaults };
