/**
 * What a job made, as its owner is told: `output_kind` ('image' | 'video' | 'audio') and, for a model that is no longer
 * sold, `model_name`. The stored file's type is the truth. The retired list is the fallback. Neither known: the field is
 * left out, and the client falls back to the live catalog as before. A split of a song into vocals and instrumental also
 * gets `song_title`, the song it was made from. A song saved on the Music page gets `music_title`, its saved title, and
 * `music_model_name`, the name the Music page sells it under (UAT 22 Dec I-2: the Library showed the brief and
 * "ACE-Step 1.5" where Music showed the title and "Veyrnox Music Pro"). Both also get `music_song`: the song's id, and
 * whether it is in the Music area's Trash, so the Library can open the song there and leave a trashed one out.
 */
import { select } from '../packages/db/supabase-client.js';
import { retiredModel } from './retiredModels.js';
import { CRUN_MUSIC_OFFER_NAMES } from './musicCrunContract.js';

// A label on a page that already has its data. It must never hold the page up, so it gives up early.
const READ_TIMEOUT_MS = 1500;

export function kindOfMime(mime) {
    return typeof mime === 'string' ? /^(image|video|audio)\//.exec(mime.toLowerCase())?.[1] ?? null : null;
}

/**
 * The stored type of each job's file. `jobIds` must come from an ownership-checked read (list_user_jobs, get_user_job):
 * this one uses the service role and checks nothing itself. Never throws: a failed read answers "not known".
 * @returns {Promise<Map<string, { kind?: 'image'|'video'|'audio', songTitle?: string, musicTitle?: string, song?: { id: string, trashed: boolean } }>>}
 */
export async function storedOutputKinds(jobIds, cfg) {
    const kinds = new Map();
    const splits = new Set();
    if (jobIds.length === 0) return kinds;
    try {
        const rows = await select('assets', {
            columns: 'job_id,mime_type,output_label',
            filter: `job_id=in.(${jobIds.join(',')})`,
        }, { ...cfg, timeoutMs: READ_TIMEOUT_MS });
        for (const row of Array.isArray(rows) ? rows : []) {
            const kind = kindOfMime(row?.mime_type);
            // A job with several files has one without a label: that is the file the Library opens.
            if (kind && (!kinds.has(row.job_id) || !row.output_label)) kinds.set(row.job_id, { kind });
            // Only a split of a song is stored as a ZIP.
            if (row?.mime_type === 'application/zip') splits.add(row.job_id);
        }
    } catch {
        console.error('[jobs] stored output type unavailable');
    }
    for (const [jobId, { title: songTitle, song }] of await songsOf('music_stem_requests', [...splits], cfg)) kinds.set(jobId, { ...kinds.get(jobId), songTitle, song });
    const audio = [...kinds].filter(([jobId, stored]) => stored.kind === 'audio' && !splits.has(jobId)).map(([jobId]) => jobId);
    for (const [jobId, { title: musicTitle, song }] of await songsOf('music_song_versions', audio, cfg)) kinds.set(jobId, { ...kinds.get(jobId), musicTitle, song });
    return kinds;
}

/**
 * The song each job belongs to: a split (`music_stem_requests`) or a saved version (`music_song_versions`), both keyed
 * by job_id and song_id. Two songs can share one job (a crop keeps its source's file): one that is not in Trash wins, so
 * the file stays in the Library while any song still uses it. Never throws: the Library then shows the model, as before.
 */
async function songsOf(table, jobIds, cfg) {
    if (jobIds.length === 0) return [];
    const options = { ...cfg, timeoutMs: READ_TIMEOUT_MS };
    try {
        const requests = await select(table, { columns: 'job_id,song_id', filter: `job_id=in.(${jobIds.join(',')})` }, options);
        if (!requests?.length) return [];
        const songIds = [...new Set(requests.map((request) => request.song_id))];
        const rows = await select('music_songs', { columns: 'id,title,status', filter: `id=in.(${songIds.join(',')})` }, options);
        const songs = new Map(rows.map((row) => [row.id, row]));
        const found = new Map();
        for (const { job_id, song_id } of requests) {
            const row = songs.get(song_id);
            if (!row || (found.has(job_id) && !found.get(job_id).song.trashed)) continue;
            found.set(job_id, { title: row.title, song: { id: row.id, trashed: row.status === 'trashed' } });
        }
        return [...found];
    } catch {
        console.error(table === 'music_stem_requests' ? '[jobs] song title of a split unavailable' : '[jobs] saved song title unavailable');
        return [];
    }
}

/** The extra fields for one job; `modelId` is the id the client is shown. */
export function outputFields(stored, modelId) {
    const retired = retiredModel(modelId);
    const kind = stored?.kind ?? retired?.kind;
    return {
        ...(kind ? { output_kind: kind } : {}), ...(retired ? { model_name: retired.name } : {}),
        ...(stored?.songTitle ? { song_title: stored.songTitle } : {}),
        ...(stored?.musicTitle ? { music_title: stored.musicTitle } : {}),
        ...(stored?.song ? { music_song: stored.song } : {}),
        ...(stored?.musicTitle && CRUN_MUSIC_OFFER_NAMES[modelId] ? { music_model_name: CRUN_MUSIC_OFFER_NAMES[modelId] } : {}),
    };
}
