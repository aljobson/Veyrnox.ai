/**
 * What a job made, as its owner is told: `output_kind` ('image' | 'video' | 'audio') and, for a model that is no longer
 * sold, `model_name`. The stored file's type is the truth. The retired list is the fallback. Neither known: the field is
 * left out, and the client falls back to the live catalog as before.
 */
import { select } from '../packages/db/supabase-client.js';
import { retiredModel } from './retiredModels.js';

// A label on a page that already has its data. It must never hold the page up, so it gives up early.
const READ_TIMEOUT_MS = 1500;

export function kindOfMime(mime) {
    return typeof mime === 'string' ? /^(image|video|audio)\//.exec(mime.toLowerCase())?.[1] ?? null : null;
}

/**
 * The stored type of each job's file. `jobIds` must come from an ownership-checked read (list_user_jobs, get_user_job):
 * this one uses the service role and checks nothing itself. Never throws: a failed read answers "not known".
 * @returns {Promise<Map<string, 'image'|'video'|'audio'>>}
 */
export async function storedOutputKinds(jobIds, cfg) {
    const kinds = new Map();
    if (jobIds.length === 0) return kinds;
    try {
        const rows = await select('assets', {
            columns: 'job_id,mime_type,output_label',
            filter: `job_id=in.(${jobIds.join(',')})`,
        }, { ...cfg, timeoutMs: READ_TIMEOUT_MS });
        for (const row of Array.isArray(rows) ? rows : []) {
            const kind = kindOfMime(row?.mime_type);
            // A job with several files has one without a label: that is the file the Library opens.
            if (kind && (!kinds.has(row.job_id) || !row.output_label)) kinds.set(row.job_id, kind);
        }
    } catch {
        console.error('[jobs] stored output type unavailable');
    }
    return kinds;
}

/** The two fields for one job; `modelId` is the id the client is shown. */
export function outputFields(storedKind, modelId) {
    const retired = retiredModel(modelId);
    const kind = storedKind ?? retired?.kind;
    return { ...(kind ? { output_kind: kind } : {}), ...(retired ? { model_name: retired.name } : {}) };
}
