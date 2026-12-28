'use strict';
const axios = require('axios');
const { AppError } = require('../../../utils');
const { redact } = require('../../../utils/logger');

/** POST/GET JSON with provider errors turned into short, key-free messages. */
async function request(opts) {
  try {
    const res = await axios({ timeout: 120000, maxContentLength: 60 * 1024 * 1024, maxBodyLength: 60 * 1024 * 1024, ...opts });
    return res;
  } catch (e) {
    const s = e.response?.status;
    let data = e.response?.data;
    if (Buffer.isBuffer(data)) { try { data = JSON.parse(data.toString('utf8')); } catch { data = null; } }
    const detail = data?.error?.message || (typeof data?.error === 'string' ? data.error : null) || data?.message || e.code || e.message;
    const prefix = s === 401 || s === 403 ? 'The provider rejected the API key' : s === 404 ? 'Model or endpoint not found' : s === 429 ? 'Rate limit or quota reached' : e.code === 'ECONNREFUSED' ? 'No service is answering at this address' : e.code === 'ECONNABORTED' ? 'The provider did not answer in time' : 'The provider returned an error';
    const err = new AppError(redact(`${prefix}${s ? ` (HTTP ${s})` : ''}: ${String(detail).slice(0, 300)}`), 502, 'AI_PROVIDER');
    err.upstream = s;
    err.detail = String(detail);
    throw err;
  }
}
module.exports = { request };
