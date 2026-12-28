'use strict';
const { isoDate, addDays, dayDiff, AppError } = require('../../utils');

const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** Turns ?range=today|7|30|90|custom&from&to into dates plus the preceding period of equal length. */
function resolveRange(q = {}, fallback = '30') {
  const today = isoDate();
  let { from, to } = q;
  const preset = q.range || (from && to ? 'custom' : fallback);
  if (preset === 'custom') {
    if (!DAY.test(from || '') || !DAY.test(to || '') || from > to) throw new AppError('Choose a valid start and end date.', 422, 'VALIDATION');
    if (dayDiff(from, to) > 3660) throw new AppError('The date range is too long.', 422, 'VALIDATION');
  } else {
    const n = preset === 'today' ? 1 : [7, 30, 90, 180, 365].includes(Number(preset)) ? Number(preset) : 30;
    to = today;
    from = addDays(today, -(n - 1));
  }
  const days = dayDiff(from, to) + 1;
  return { preset, from, to, days, prevFrom: addDays(from, -days), prevTo: addDays(from, -1) };
}
module.exports = { resolveRange };
