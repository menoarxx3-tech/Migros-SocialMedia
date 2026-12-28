'use strict';
// Internal housekeeping jobs (user-defined workflows live in services/automation).
const cron = require('node-cron');
const accounts = require('../services/social/accounts');
const media = require('../services/marketing/media');
const importer = require('../services/storage/importer');
const logger = require('../utils/logger');
const db = require('../models/db');

const jobs = [];
let busy = false;
const safe = (name, fn) => async () => { try { await fn(); } catch (e) { logger.error(`Job ${name} failed`, e); } };
function start() {
  jobs.push(cron.schedule('* * * * *', safe('minute', async () => { if (busy) return; busy = true; try { await accounts.publishDue(); await media.pollVideos(); } finally { busy = false; } })));
  jobs.push(cron.schedule('20 3 * * *', safe('cleanup', async () => { importer.cleanup(); logger.prune(); db.run('DELETE FROM sessions WHERE expires < ?', Date.now()); db.run("DELETE FROM notifications WHERE created_at < datetime('now','localtime','-90 day')"); })));
}
const stop = () => { jobs.splice(0).forEach((j) => j.stop()); };
module.exports = { start, stop };
