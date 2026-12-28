'use strict';
const axios = require('axios');
const { AppError } = require('../../../utils');
const { redact } = require('../../../utils/logger');

module.exports = async function call(label, opts) {
  try { return (await axios({ timeout: 45000, ...opts })).data; } catch (e) {
    const d = e.response?.data;
    const m = d?.error?.message || d?.error_description || d?.message || (typeof d?.error === 'string' && d.error) || e.message;
    throw new AppError(redact(`${label}: ${String(m).slice(0, 300)}`), 502, 'SOCIAL_API');
  }
};
