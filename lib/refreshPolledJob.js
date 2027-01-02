/**
 * Check-on-read for providers that send no signed callback (GrsAI, BytePlus, Crun, Higgsfield).
 * Their jobs are otherwise found by the per-minute sweep, up to 60 s after the provider finished.
 * When the owner reads a job that is still SUBMITTED, settle that one job now with the same sweep code
 * (same completeJob, same idempotent RPCs, same timeout rule), limited to one id.
 *
 * Best effort: never throws, never changes the answer's shape. Limits are below; the minute sweep stays the backstop.
 */
import { sweepGrsai } from './grsaiSweep.js';
import { sweepByteplus } from './byteplusSweep.js';
import { sweepCrun } from './crunSweep.js';
import { sweepCrunSunoMusic } from './crunSunoSweep.js';
import { sweepHiggsfield } from './higgsfieldSweep.js';
import { envConfig as r2EnvConfig } from '../packages/adapters/r2.js';
import { errorReason } from './logReasons.js';

// Sized for ~10,000 jobs in flight: each check costs a jobs query and a provider read, so a job is checked at most
// once per THROTTLE_MS (+ random jitter so checks do not line up), never in its first MIN_AGE_MS (a video is
// never done that fast), and one isolate runs at most MAX_CONCURRENT checks at once.
//
// The once-per-THROTTLE_MS rule is shared by every isolate in a data centre through the Workers Cache API
// (`cacheThrottle`). A per-isolate map alone does not hold: a client polling every 2 s lands on a different isolate
// each time, so with 100 isolates the same job was checked about 3.6 times more often than intended (measured by
// scripts/simulate-poll-load.mjs). The per-isolate map stays as the cheap first filter and as the fallback where
// the Cache API does not exist.
export const THROTTLE_MS = 12_000;
export const JITTER_MS = 3_000;
// Crun's TaskInfo page recommends 15 to 30 s between reads of one task (and caps the account at 15 a second).
// We hold the bottom of that range: clients read a job every 2 to 20 s, so a wider window only delays the result
// of a finished job (ADR-0382).
export const CRUN_THROTTLE_MS = 15_000;
export const CRUN_JITTER_MS = 2_000;
export const MIN_AGE_MS = 30_000;
export const MAX_CONCURRENT = 5;
export const MAX_TRACKED = 2000;
// A supplier's callback may be repeated or replayed: one check per job in this window, in a data centre (ADR-0382).
export const TOLD_THROTTLE_SECONDS = 5;
// A check cut off with its request never reaches `finally`; after this long its place is free again.
export const IN_FLIGHT_MAX_MS = 120_000;
const nextAllowed = new Map();
const inFlight = new Map(); // job id -> when its check began

/** Two checks of one finished job would copy its file twice at once, and one isolate has 128 MB. */
function isBusy(jobId, now) {
    for (const [id, since] of inFlight) if (now - since > IN_FLIGHT_MAX_MS) inFlight.delete(id);
    return inFlight.has(jobId) || inFlight.size >= MAX_CONCURRENT;
}

const cacheKey = (jobId) => `https://veyrnox.ai/__internal/polled-job-check/v1/${jobId}`;

/** Shared across isolates in one data centre. Best effort: a failure or a missing Cache API allows the check. */
export const cacheThrottle = {
    /** @returns {Promise<boolean>} true when this caller may check the job now (and claims the next `seconds`) */
    async claim(jobId, seconds) {
        if (typeof caches === 'undefined' || !caches.default) return true;
        try {
            const key = cacheKey(jobId);
            if (await caches.default.match(key)) return false;
            await caches.default.put(key, new Response('1', { headers: { 'Cache-Control': `max-age=${seconds}` } }));
            return true;
        } catch { return true; }
    },
};

/** Drop the oldest tenth when full; the earlier `clear()` forgot every job at once, which re-opened them all. */
function trim(map) {
    if (map.size < MAX_TRACKED) return;
    const keep = Math.floor(MAX_TRACKED * 0.9);
    for (const k of map.keys()) { if (map.size <= keep) break; map.delete(k); }
}

/** Provider name -> [sweep, env key, optional on-switch]. */
async function sweepCrunOnRead(args) {
    const [media, music] = await Promise.all([sweepCrun(args), sweepCrunSunoMusic(args)]);
    if (media?.skipped && music?.skipped) return music;
    return {
        checked: (media?.checked || 0) + (music?.checked || 0),
        applied: (media?.applied || 0) + (music?.applied || 0),
        pending: (media?.pending || 0) + (music?.pending || 0),
        errors: (media?.errors || 0) + (music?.errors || 0),
    };
}

const SWEEPS = Object.freeze({
    grsai: [sweepGrsai, 'GRSAI_API_KEY', null],
    byteplus: [sweepByteplus, 'BYTEPLUS_API_KEY', null],
    crun: [sweepCrunOnRead, 'CRUN_API_KEY', 'CRUN_ENABLED'],
    higgsfield: [sweepHiggsfield, 'HIGGSFIELD_API_KEY', 'HIGGSFIELD_ENABLED'],
});

/**
 * @param {object} options
 * @param {{id: string, provider?: string, state?: string}} options.job the row as get_user_job returns it, plus its id
 * @param {boolean} [options.told] the supplier's callback says the job ended: skip the waits that space out our polling
 * @returns {Promise<boolean>} true when a provider read ran and applied a result
 */
export async function refreshPolledJob({ job, cfg, told = false, env = process.env, now = Date.now(), r2cfg = r2EnvConfig(), sweeps = SWEEPS, random = Math.random, shared = cacheThrottle }) {
    let counted = false;
    try {
        const entry = sweeps[job?.provider];
        if (!entry || job.state !== 'SUBMITTED' || typeof job.id !== 'string') return false;
        const [sweep, keyName, switchName] = entry;
        if (switchName && env[switchName] !== 'true') return false;
        const apiKey = env[keyName];
        if (!apiKey) return false;
        const created = Date.parse(job.created_at);
        if (!told && Number.isFinite(created) && now - created < MIN_AGE_MS) return false;
        const allowedAt = nextAllowed.get(job.id);
        if (!told && allowedAt !== undefined && now < allowedAt) return false;
        if (isBusy(job.id, now)) return false;
        // Take the slot before any await, so a burst of reads cannot all pass the cap while one is still waiting.
        inFlight.set(job.id, now); counted = true;
        const [floor, jitter] = job.provider === 'crun' ? [CRUN_THROTTLE_MS, CRUN_JITTER_MS] : [THROTTLE_MS, JITTER_MS];
        const wait = floor + Math.floor(random() * jitter);
        if (told && !(await shared.claim(`told:${job.id}`, TOLD_THROTTLE_SECONDS))) return false;
        if (!(await shared.claim(job.id, Math.ceil(wait / 1000))) && !told) return false;
        trim(nextAllowed);
        nextAllowed.set(job.id, now + wait);
        const out = await sweep({ cfg, r2cfg, apiKey, onlyJobId: job.id });
        return Boolean(out && out.applied > 0);
    } catch (err) {
        // Job id, provider and a fixed reason; never the error's message, the key or the provider payload.
        console.error('[refresh-polled-job] check failed', job?.id, job?.provider, errorReason(err));
        return false;
    } finally {
        if (counted && inFlight.get(job.id) === now) inFlight.delete(job.id);
    }
}

export function resetRefreshThrottle() { nextAllowed.clear(); inFlight.clear(); }
