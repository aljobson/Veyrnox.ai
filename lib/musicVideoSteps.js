import { select as realSelect } from '../packages/db/supabase-client.js';
import { runMusicVideoJoins } from './musicVideoJoin.js';
import { runMusicVideoLipSync } from './musicVideoLipSync.js';
import { runMusicVideoDispatch } from './musicVideoDispatch.js';

/**
 * Starts each step of a Music Video (send the shots, join them, finish the video) within seconds of the step before it.
 *
 * The three steps used to run once a minute, beside the sweep that stores finished shots, so each step waited for the next
 * minute. The minute tick now keeps looking while a video is open. Shots and the finish are claimed in the database, so a
 * pass may overlap the next tick. A join is fenced only once its render starts: two overlapping ones would both download
 * the shots (up to 50 MB each), so none begins near the end of a tick.
 */
export const CHECK_MS = 5_000;
export const JOIN_NEEDS_MS = 20_000;

const STEPS = [
    ['join', runMusicVideoJoins, JOIN_NEEDS_MS],
    ['finish', runMusicVideoLipSync],
    ['dispatch', runMusicVideoDispatch],
];
/** Turned away, failed or switched off: anything but a clean run waits for the next minute, as it always did. */
const isQuiet = (result) => result?.held === true || result?.failed > 0 || typeof result?.skipped === 'string';
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function videoIsOpen(env, select) {
    const rows = await select('music_video_requests', { columns: 'id', filter: 'status=in.(debited,joining)', limit: 1 },
        { supabaseUrl: env.SUPABASE_URL, serviceRoleKey: env.SUPABASE_SERVICE_ROLE_KEY });
    return Array.isArray(rows) && rows.length > 0;
}

/**
 * @param {object} env the Worker's bindings
 * @param {{until?: number, select?: Function, steps?: Array<[string, Function, number?]>, now?: () => number, wait?: Function}} [options]
 *        `until` is when this tick stops looking (ms since epoch); without it there is one pass, as before. A step's
 *        third value is how much of the tick must be left for it to run again.
 * @returns {Promise<{passes: number}>}
 */
export async function runMusicVideoSteps(env, { until = 0, select = realSelect, steps = STEPS, now = Date.now, wait = delay } = {}) {
    let active = steps;
    const pass = async (due) => {
        const results = await Promise.all(due.map(([name, run]) => run(env).catch(() => {
            console.error(`[music-video-${name}] failed`);
            return { held: true };
        })));
        // A shot is refunded after five refusals and a broken supplier refunds one order per try, so a retry every few
        // seconds would end orders that a slow minute should not.
        const quiet = due.filter((_, index) => isQuiet(results[index]));
        active = active.filter((step) => !quiet.includes(step));
    };
    await pass(active);
    let passes = 1;
    while (active.length && now() + CHECK_MS < until) {
        await wait(CHECK_MS);
        try {
            if (!await videoIsOpen(env, select)) continue;
        } catch {
            console.error('[music-video-steps] open video check failed');
            break;
        }
        await pass(active.filter(([, , needs = 0]) => now() + needs < until));
        passes += 1;
    }
    return { passes };
}
