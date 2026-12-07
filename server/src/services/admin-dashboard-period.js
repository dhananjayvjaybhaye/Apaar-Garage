import { z } from 'zod';
import { dashboardDays, indiaOffsetMinutes } from '../config/admin-panel.js';
import { millisecondsPerDay as day } from '../config/business.js';
import { HttpError, validate } from '../utils/http-error.js';

const offset = indiaOffsetMinutes * 60_000;
const queryInput = z.strictObject({
  range: z.enum(['today', '7', '30', '90', 'custom']).optional(),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
});
const indiaDate = (ms) => new Date(ms + offset).toISOString().slice(0, 10);
const startOf = (date) => Date.parse(date + 'T00:00:00.000Z') - offset;

export function dashboardPeriod(query, now = new Date()) {
  const { range = String(dashboardDays), from, to } = validate(queryInput, query);
  const today = indiaDate(+now);
  const count = range === 'today' ? 1 : Number(range);
  if (range === 'custom' ? !from || !to : from || to)
    throw new HttpError(400, 'Choose both dates for a custom range.');
  const start = range === 'custom' ? startOf(from) : startOf(today) - (count - 1) * day;
  const end = startOf(to ?? today) + day;
  const days = (end - start) / day;
  if (days < 1 || days > 366 || end > startOf(today) + day)
    throw new HttpError(400, 'Choose an ordered date range of up to 366 days ending today or earlier.');
  const observedEnd = Math.min(end, +now + 1);
  return {
    range,
    dates: Array.from({ length: days }, (_, index) => indiaDate(start + index * day)),
    period: { start: new Date(start), end: new Date(observedEnd) },
    previous: { start: new Date(start - days * day), end: new Date(observedEnd - days * day) },
    labels: {
      from: indiaDate(start), to: indiaDate(end - 1),
      previousFrom: indiaDate(start - days * day), previousTo: indiaDate(start - 1),
    },
  };
}
