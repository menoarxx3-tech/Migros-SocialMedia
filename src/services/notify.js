'use strict';
const db = require('../models/db');

let io = null;
const setIo = (x) => { io = x; };
const emit = (event, payload) => { if (io) io.emit(event, payload); };

function notify({ level = 'info', title, body = '', link = null }) {
  // The same unread alert is not repeated within a day.
  const dup = db.get("SELECT id FROM notifications WHERE title=? AND IFNULL(body,'')=? AND is_read=0 AND created_at > datetime('now','localtime','-1 day')", [title, body || '']);
  if (dup) return dup.id;
  const { id } = db.insert('notifications', { level, title, body, link });
  emit('notification', db.byId('notifications', id));
  return id;
}
const activity = (user, action, detail = '') => { db.insert('activity', { user_id: user?.id ?? null, user_name: user?.name ?? 'System', action, detail: String(detail ?? '').slice(0, 300) }); };

module.exports = { setIo, emit, notify, activity };
