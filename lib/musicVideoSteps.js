import { select as realSelect } from '../packages/db/supabase-client.js';
import { runMusicVideoJoins } from './musicVideoJoin.js';
import { runMusicVideoLipSync } from './musicVideoLipSync.js';
import { runMusicVideoDispatch } from './musicVideoDispatch.js';

/**
 * Starts each step of a Music Video (send the shots, join them, finish the video) within seconds of the step before it.
 *
 * The three steps used to run once a minute, beside the sweep that stores finished shots, so each step waited for the next
 * minute. The minute tick now keeps looking while a video is open. Every step claims its work under a database lock, so a
 * pass may overlap another pass or the next tick.
 */
export const CHECK_MS = 5_000;

const STEPS = [
    ['join', runMusicVideoJoins],
    ['finish', runMusicVideoLipSync],
    ['dispatch', runMusicVideoDispatch],
];
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function videoIsOpen(env, select) {
    const rows = await select('music_video_requests', { columns: 'id', filter: 'status=in.(debited,joining)', limit: 1 },
        { supabaseUrl: env.SUPABASE_URL, serviceRoleKey: env.SUPABASE_SERVICE_ROLE_KEY });
    return Array.isArray(rows) && rows.length > 0;
}

/**
 * @param {object} env the Worker's bindings
 * @param {{until?: number, select?: Function, steps?: Array<[string, Function]>, now?: () => number, wait?: Function}} [options]
 *        `until` is when this tick stops looking (ms since epoch); without it there is one pass, as before.
 * @returns {Promise<{passes: number}>}
 */
export async function runMusicVideoSteps(env, { until = 0, select = realSelect, steps = STEPS, now = Date.now, wait = delay } = {}) {
    let active = steps;
    const pass = async () => {
        const results = await Promise.all(active.map(([name, run]) => run(env).catch(() => {
            console.error(`[music-video-${name}] failed`);
            return { held: true };
        })));
        // A step the supplier turned away waits for the next minute: a shot is refunded after five refusals, so a retry
        // every few seconds would end an order that a busy minute should not.
        active = active.filter((_, index) => results[index]?.held !== true);
    };
    await pass();
    let passes = 1;
    while (active.length && now() + CHECK_MS < until) {
        await wait(CHECK_MS);
        try {
            if (!await videoIsOpen(env, select)) continue;
        } catch {
            console.error('[music-video-steps] open video check failed');
            break;
        }
        await pass();
        passes += 1;
    }
    return { passes };
}
