'use strict';
const http = require('http');
const { spawn } = require('child_process');
const [maj, min] = process.versions.node.split('.').map(Number);
if (maj < 22 || (maj === 22 && min < 13)) { console.error(`Node.js 22.13 or newer is required (found ${process.versions.node}). Download it from https://nodejs.org`); process.exit(1); }

const config = require('./src/config');
const paths = require('./src/config/paths');
const logger = require('./src/utils/logger');
const db = require('./src/models/db');
const settings = require('./src/services/storage/settings');
const workbooks = require('./src/services/storage/workbooks');
const engine = require('./src/services/automation/engine');
const jobs = require('./src/jobs');
const { create, sessions } = require('./src/app');
const notify = require('./src/services/notify');

/** Used by start.bat. The address contains only the validated port, so nothing from outside reaches the command. */
function openBrowser(url) {
  const [cmd, args] = process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]] : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
  spawn(cmd, args, { stdio: 'ignore', detached: true }).on('error', () => logger.info(`Open ${url} in your browser.`)).unref();
}

async function start() {
  paths.ensure();
  db.open();
  settings.init();
  if (settings.isDemo()) require('./src/models/seed').refreshIfStale();
  await workbooks.ensure();
  engine.seedDefaults();

  const server = http.createServer(create());
  const { Server } = require('socket.io');
  const io = new Server(server, { serveClient: true });
  io.engine.use(sessions);
  io.use((socket, next) => next(socket.request.session?.userId ? undefined : new Error('unauthorized')));
  notify.setIo(io);

  server.on('error', (e) => {
    logger.error(e.code === 'EADDRINUSE' ? `Port ${config.port} is already in use. Close the other program or change PORT in .env.` : 'Server error', e.code === 'EADDRINUSE' ? undefined : e);
    process.exit(1);
  });
  server.listen(config.port, config.host, () => {
    logger.info(`MIGROS AI HUB is running at http://localhost:${config.port}`);
    logger.info(`Storage folder: ${paths.root}`);
    engine.start();
    jobs.start();
    if (process.argv.includes('--open')) openBrowser(`http://localhost:${config.port}`);
  });

  const stop = () => { engine.stop(); jobs.stop(); io.close(); server.close(() => { db.close(); process.exit(0); }); setTimeout(() => process.exit(0), 3000).unref(); };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}
process.on('unhandledRejection', (e) => logger.error('Unhandled rejection', e));
start().catch((e) => { logger.error('The application could not start', e); process.exit(1); });
