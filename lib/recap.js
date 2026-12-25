import { select } from '../packages/db/supabase-client.js';
import { appRuntimeFlag, appRuntimeText } from './appRuntime.js';

/**
 * The recap (ADR-0407). The `recap` key of APP_RUNTIME_FLAGS: true is everyone, "owner" is administrators only, and
 * anything else, absent included, is off.
 */
export async function recapAllowed(authId, cfg, { env = process.env, read = select } = {}) {
    if (appRuntimeFlag('recap', env)) return true;
    if (appRuntimeText('recap', env) !== 'owner') return false;
    const rows = await read('users', { columns: 'is_admin', filter: `auth_id=eq.${encodeURIComponent(authId)}`, limit: 1 }, cfg);
    return rows?.[0]?.is_admin === true;
}
export const recapSwitchedOff = (env = process.env) => !appRuntimeFlag('recap', env) && appRuntimeText('recap', env) !== 'owner';

/** An IANA zone the runtime knows, or null. */
export function cleanTimeZone(value) {
    if (typeof value !== 'string' || value.length > 64 || !/^[A-Za-z]/.test(value)) return null;
    try { new Intl.DateTimeFormat('en', { timeZone: value }); return value; } catch { return null; }
}

/** The newest finished period where the person is: last year during January, last month otherwise. `end` is not included. */
export function finishedPeriod(now, timeZone) {
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en', { timeZone, year: 'numeric', month: 'numeric' }).formatToParts(now).map(p => [p.type, p.value]));
    const year = Number(parts.year), month = Number(parts.month);
    const first = (y, m) => `${y}-${String(m).padStart(2, '0')}-01`;
    return month === 1 ? { start: first(year - 1, 1), end: first(year, 1) } : { start: first(year, month - 1), end: first(year, month) };
}

const FAVOURITES = ['image', 'video', 'audio', 'tie'];
const TYPES = ['night_owl', 'early_bird', 'weekender', 'regular', 'all_rounder', 'specialist'];
const count = value => (Number.isSafeInteger(value) && value > 0 ? value : null);
/** Only the documented figures leave the server. A part that is not understood is left out, so its card is not shown. */
export function recapProjection(figures) {
    const { favourite, best, type } = figures ?? {}, total = count(figures?.total);
    const bestCount = count(best?.count), favouriteCount = count(favourite?.count);
    return {
        total,
        favourite: !total || !FAVOURITES.includes(favourite?.kind) ? null
            : favourite.kind === 'tie' ? { kind: 'tie' } : favouriteCount ? { kind: favourite.kind, count: favouriteCount } : null,
        best: !bestCount ? null : best.kind === 'run' ? { kind: 'run', count: bestCount }
            : best.kind === 'day' && /^\d{4}-\d{2}-\d{2}$/.test(best.date) ? { kind: 'day', count: bestCount, date: best.date } : null,
        type: TYPES.includes(type) ? type : null,
    };
}
