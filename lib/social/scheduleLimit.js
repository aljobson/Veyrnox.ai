import { instant } from './calendar.js';

export const MAX_SCHEDULE_AHEAD_MS = 366 * 24 * 60 * 60 * 1000;

/** A real calendar date and time, no more than a year ahead. */
export function schedulableInstant(value, now = Date.now()) {
    return instant(value) && Date.parse(value) - now <= MAX_SCHEDULE_AHEAD_MS;
}
