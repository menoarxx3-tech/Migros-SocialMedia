'use strict';
const { AppError } = require('./index');

/**
 * Tiny schema validator. Rule keys: type (string|text|number|int|bool|date|datetime|email|url|array|object),
 * required, max, min, enum, default. Unknown body keys are dropped.
 */
function validate(schema, body = {}, { partial = false } = {}) {
  const out = {};
  const errors = {};
  for (const [key, r] of Object.entries(schema)) {
    let v = body?.[key];
    if (typeof v === 'string') v = v.trim();
    if (v === undefined && partial) continue;
    if (v === undefined || v === null || v === '') {
      if (r.required) errors[key] = 'This field is required';
      else out[key] = r.default ?? (r.type === 'array' ? [] : null);
      continue;
    }
    const fail = (m) => { errors[key] = m; };
    switch (r.type) {
      case 'number': case 'int': {
        const n = Number(v);
        if (!Number.isFinite(n) || (r.type === 'int' && !Number.isInteger(n))) { fail('Must be a number'); break; }
        if (r.min !== undefined && n < r.min) { fail(`Must be at least ${r.min}`); break; }
        if (r.max !== undefined && n > r.max) { fail(`Must be at most ${r.max}`); break; }
        out[key] = n; break;
      }
      case 'bool': out[key] = v === true || v === 1 || ['true', '1', 'on'].includes(String(v)) ? 1 : 0; break;
      case 'date':
        if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(v))) fail('Must be a valid date'); else out[key] = v; break;
      case 'datetime': {
        const s = String(v).replace('T', ' ');
        if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(:\d{2})?$/.test(s) || Number.isNaN(Date.parse(s))) fail('Must be a valid date and time');
        else out[key] = s.length === 16 ? `${s}:00` : s; break;
      }
      case 'url':
        try { const u = new URL(v); if (!/^https?:$/.test(u.protocol)) throw new Error(); out[key] = v; } catch { fail('Must be a valid http(s) address'); } break;
      case 'array': if (!Array.isArray(v)) fail('Must be a list'); else out[key] = v.slice(0, r.max || 100); break;
      case 'object': if (typeof v !== 'object' || Array.isArray(v)) fail('Must be an object'); else out[key] = v; break;
      default: {
        const s = String(v);
        const max = r.max || (r.type === 'text' ? 20000 : 300);
        if (s.length > max) { fail(`Must be at most ${max} characters`); break; }
        if (r.min && s.length < r.min) { fail(`Must be at least ${r.min} characters`); break; }
        out[key] = s;
      }
    }
    if (r.enum && out[key] !== undefined && !r.enum.includes(out[key])) { delete out[key]; fail(`Must be one of: ${r.enum.join(', ')}`); }
  }
  if (Object.keys(errors).length) throw new AppError('Please check the highlighted fields.', 422, 'VALIDATION', errors);
  return out;
}

module.exports = { validate };
