/**
 * The resolution tier a failed job asked for, so its Library card can say when "Try again" will not use it
 * (UAT 22 Dec I-11: a failed 4K job re-ran at 720p after 4K was withdrawn, with no word about it).
 */
import { select } from '../packages/db/supabase-client.js';
import { isTierId } from './resolutionTiers.js';

// A note on a page that already has its data. It must never hold the page up, so it gives up early.
const READ_TIMEOUT_MS = 1500;

/**
 * `jobIds` must come from an ownership-checked read (list_user_jobs): this one uses the service role and checks
 * nothing itself. Only known tier ids come back. Never throws: a failed read answers "not known".
 * @returns {Promise<Map<string, string>>}
 */
export async function failedJobResolutions(jobIds, cfg) {
    const tiers = new Map();
    if (jobIds.length === 0) return tiers;
    try {
        const rows = await select('jobs', {
            columns: 'id,resolution:inputs->>resolution',
            filter: `id=in.(${jobIds.join(',')})`,
        }, { ...cfg, timeoutMs: READ_TIMEOUT_MS });
        for (const row of Array.isArray(rows) ? rows : []) if (isTierId(row?.resolution)) tiers.set(row.id, row.resolution);
    } catch {
        console.error('[jobs] failed job tier unavailable');
    }
    return tiers;
}
