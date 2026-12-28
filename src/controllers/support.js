'use strict';
const fs = require('fs');
const path = require('path');
const db = require('../models/db');
const paths = require('../config/paths');
const support = require('../services/support/support');
const knowledge = require('../services/support/knowledge');
const settings = require('../services/storage/settings');
const secrets = require('../services/storage/secrets');
const gateway = require('../services/ai/gateway');
const { activity } = require('../services/notify');
const { validate } = require('../utils/validate');
const { same } = require('../middleware/security');
const { AppError, token, slug, stamp } = require('../utils');
const crypto = require('crypto');

module.exports = {
  page: (req, res) => res.page('support/index', { active: 'support', title: req.t('Customer Support AI'), scripts: ['support'], connected: gateway.available('support'), categories: support.CATEGORIES }),
  list: (req, res) => res.json({ items: support.list() }),
  detail: (req, res) => res.json(support.detail(req.params.id)),
  async reply(req, res) { const b = validate({ body: { type: 'text', required: true, max: 4000 } }, req.body); await support.reply(req.params.id, b.body, req.user); res.json({ ok: true }); },
  async review(req, res) { await support.review(req.params.id, { approve: !!req.body.approve, body: String(req.body.body || '').trim().slice(0, 4000) }, req.user); res.json({ ok: true }); },
  update(req, res) { const b = validate({ status: { enum: ['open', 'handoff', 'closed'] }, category: { enum: Object.keys(support.CATEGORIES) } }, req.body, { partial: true }); support.detail(req.params.id); db.update('conversations', Number(req.params.id), b); res.json({ ok: true }); },
  async ask(req, res) { const b = validate({ text: { type: 'text', required: true, max: 2000 } }, req.body); res.json({ ...(await support.answer(b.text)), category: support.classifyLocal(b.text) }); },
  knowledge: (req, res) => res.json({ items: knowledge.list() }),
  async uploadDoc(req, res) {
    if (!req.file) throw new AppError('Choose a file.', 422);
    const ext = path.extname(req.file.originalname).toLowerCase();
    if (!['.pdf', '.docx', '.txt', '.csv', '.xlsx'].includes(ext)) { fs.rmSync(req.file.path, { force: true }); throw new AppError('Supported files: PDF, DOCX, TXT, CSV, XLSX.', 415, 'BAD_FILE'); }
    const file = paths.resolve('uploads', 'documents', `${stamp()}-${slug(path.basename(req.file.originalname, ext))}-${token(2)}${ext}`); fs.renameSync(req.file.path, file);
    try { const d = await knowledge.addFile(file, req.file.originalname); activity(req.user, 'Uploaded a knowledge document', d.name); res.status(201).json({ doc: d }); } catch (e) { fs.rmSync(file, { force: true }); throw e instanceof AppError ? e : new AppError('The document could not be read.', 422, 'BAD_FILE'); }
  },
  approveDoc(req, res) { db.update('kb_documents', Number(req.params.id), { approved: req.body.approved ? 1 : 0 }); activity(req.user, req.body.approved ? 'Approved a knowledge document' : 'Withdrew a knowledge document'); res.json({ ok: true }); },
  removeDoc(req, res) { knowledge.remove(req.params.id); res.json({ ok: true }); },
  settings(req, res) { const b = validate({ mode: { enum: ['approve', 'auto'], default: 'approve' }, greeting: { type: 'text', max: 500 }, verifyToken: { max: 200 } }, req.body); settings.save({ support: { mode: b.mode, greeting: b.greeting || '' } }); if (b.verifyToken) secrets.set('meta.verify', b.verifyToken); res.json({ ok: true }); },

  // ----- public website chat -----
  widget: (req, res) => res.page('support/widget', { bare: true, widget: true, title: req.t('Chat'), greeting: settings.load().support.greeting, company: settings.load().company.name }),
  async publicSend(req, res) {
    const b = validate({ session: { max: 64 }, name: { max: 80 }, text: { type: 'text', required: true, max: 2000 } }, req.body);
    const id = /^[a-f0-9]{48}$/.test(b.session || '') ? b.session : token();
    await support.incoming(support.open({ channel: 'website', external_id: id, customer: b.name }), b.text);
    res.status(201).json({ session: id });
  },
  publicMessages(req, res) {
    const c = /^[a-f0-9]{48}$/.test(req.query.session || '') && db.get("SELECT * FROM conversations WHERE channel='website' AND external_id=? ORDER BY id DESC", req.query.session);
    res.json({ status: c ? c.status : null, messages: c ? db.all("SELECT id, role, body, created_at FROM conversation_messages WHERE conversation_id=? AND status='sent' ORDER BY id", c.id) : [] });
  },
  // ----- Meta webhook (Messenger + Instagram) -----
  verifyWebhook(req, res) { const v = secrets.get('meta.verify'); if (v && req.query['hub.mode'] === 'subscribe' && same(req.query['hub.verify_token'], v)) return res.type('text').send(String(req.query['hub.challenge'])); return res.sendStatus(403); },
  webhook(req, res) {
    const secret = secrets.get('social.app.facebook');
    if (!secret || !req.rawBody || !same(req.get('x-hub-signature-256'), `sha256=${crypto.createHmac('sha256', secret).update(req.rawBody).digest('hex')}`)) return res.sendStatus(403);
    res.sendStatus(200);
    const channel = req.body.object === 'instagram' ? 'instagram' : 'facebook';
    for (const e of req.body.entry || []) for (const m of e.messaging || []) if (m.message?.text && !m.message.is_echo) support.incoming(support.open({ channel, external_id: m.sender.id }), m.message.text.slice(0, 2000)).catch(() => {});
    return undefined;
  },
};
