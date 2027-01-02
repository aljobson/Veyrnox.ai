import { rpc as realRpc } from '../packages/db/supabase-client.js';
import { headObject } from '../packages/adapters/r2.js';
import { editorFeatureEnabled } from './editorRuntimeFlags.mjs';
import { editorServerRenderDeps } from './editorServerRenderRuntime.js';
import { readFilmMasterBytes } from './filmMasterBytes.js';
import { mp4Info } from './mediaLength.js';
import { validProjectDocument } from './projectDocument.js';
import { translateEditorRender } from './editorServerRenderTranslate.js';
import { buildMusicVideoTimeline } from './musicVideoTimeline.js';

const MAX_SHOT_BYTES = 52428800;
const missing = error => ['PGRST202', '42883'].includes(error?.body?.code || error?.code);

const readStatus = error => Number(error?.status || error?.response?.status || /^R2 GET (\d{3})$/.exec(error?.error)?.[1]);
class VerifiedSourceMismatch extends Error {}
const permanentReadFailure = error => {
    if (readStatus(error) === 404) return 'music_video_source_missing';
    if (error instanceof VerifiedSourceMismatch) return `music_video_source_${error.message}`;
    return null; // Credentials, configuration and unknown failures must remain retryable.
};

/** Real video coverage, not an audio track or container's longer duration. */
export async function measureMusicVideoShot(bytes) {
    const info = await mp4Info(async (start, end) => bytes.subarray(start, end + 1), bytes.byteLength);
    return info?.videoSeconds ?? null;
}

/** Settlement is independent of flags; a locked SQL transition wins the right to launch. */
export async function runMusicVideoJoins(env, deps = {}) {
    const cfg = { supabaseUrl: env.SUPABASE_URL, serviceRoleKey: env.SUPABASE_SERVICE_ROLE_KEY };
    if (!cfg.supabaseUrl || !cfg.serviceRoleKey) return { skipped: 'not_configured' };
    const rpc = (name, args) => deps.rpc ? deps.rpc(name, args) : realRpc(name, args, cfg);
    try {
        const settled = await rpc('music_video_settle_joins', { p_limit: 25 });
        if (missing(settled)) return { skipped: 'migration_missing' };
        if (!editorFeatureEnabled('EDITOR_SERVER_RENDER_ENABLED', env)
            || !editorFeatureEnabled('EDITOR_SERVER_RENDER_RECOVERY_ENABLED', env)
            || !env.EDITOR_RENDER_RUNNER_BASE || !env.EDITOR_RENDER_SIGNING_SECRET || !env.PUBLIC_HOST) return { settled, started: 0 };
        const join = await rpc('music_video_next_join', {});
        if (missing(join)) return { skipped: 'migration_missing' };
        if (!join) return { settled, started: 0 };
        const defer = async reason => {
            const result = await rpc('music_video_defer_join', { p_join_job_id: join.join_job_id, p_retry_seconds: 120 });
            if (missing(result)) return { skipped: 'migration_missing' };
            if (result?.code === 'JOIN_EXPIRED') await rpc('music_video_settle_joins', { p_limit: 25 });
            return { settled, started: 0, skipped: reason };
        };
        const failWaiting = async code => {
            const result = await rpc('music_video_fail_waiting_join', { p_join_job_id: join.join_job_id, p_error_code: code });
            if (missing(result)) return { skipped: 'migration_missing' };
            if (!result?.ok) return await defer('waiting_failure_refused');
            return { settled, started: 0, failed: 1 };
        };
        const r2cfg = { accountId: env.R2_ACCOUNT_ID, accessKeyId: env.R2_ACCESS_KEY_ID,
            secretAccessKey: env.R2_SECRET_ACCESS_KEY, bucket: env.R2_BUCKET, jurisdiction: env.R2_JURISDICTION || undefined };
        const runtime = { ...editorServerRenderDeps({ env, cfg, r2cfg }), head: key => headObject(key, r2cfg), ...deps, rpc };
        const lengths = [];
        // Release each byte buffer before reading the next object; at most one 50 MiB shot is live.
        const measure = async shot => {
            if (!Number.isSafeInteger(shot.size_bytes) || shot.size_bytes < 1 || shot.size_bytes > MAX_SHOT_BYTES) throw new VerifiedSourceMismatch('invalid_size');
            const object = await runtime.get(shot.r2_key);
            if (!object?.ok) throw object;
            let bytes;
            try { bytes = await readFilmMasterBytes(object.response.body, shot.size_bytes, AbortSignal.timeout(30000), MAX_SHOT_BYTES); }
            catch (error) {
                if (error?.message === 'size_mismatch') {
                    // A short GET may be a truncated transfer: confirm the stored size once.
                    let head;
                    try { head = await runtime.head(shot.r2_key); } catch { throw error; }
                    const length = head?.ok ? head.response?.headers?.get('content-length') : null;
                    const size = length === null || length === undefined || length.trim() === '' ? NaN : Number(length);
                    if (Number.isSafeInteger(size) && size >= 0 && size !== shot.size_bytes) {
                        throw new VerifiedSourceMismatch('size_mismatch');
                    }
                }
                throw error;
            }
            try { return await (deps.measure || measureMusicVideoShot)(bytes); }
            catch { return null; } // Fully read bytes that cannot be parsed are unmeasurable.
        };
        try {
            for (const shot of join.shots) lengths.push(await measure(shot));
            // The quote already measured the retained song. Verify its object without buffering it again.
            if (!Number.isSafeInteger(join.song.size_bytes) || join.song.size_bytes < 1) throw new VerifiedSourceMismatch('invalid_size');
            const song = await runtime.head(join.song.r2_key);
            if (!song?.ok) throw song;
            const size = Number(song.response.headers.get('content-length'));
            if (!Number.isSafeInteger(size) || size < 1) throw new VerifiedSourceMismatch('invalid_size');
            if (size !== join.song.size_bytes) throw new VerifiedSourceMismatch('size_mismatch');
        } catch (error) {
            const permanent = permanentReadFailure(error);
            return permanent ? await failWaiting(permanent) : await defer('source_read_unavailable');
        }
        // Jobs admitted before output quality existed have no resolution. Keep those prepaid
        // jobs renderable at the original 720p tier; explicit unknown values still fail closed.
        const resolution = join.resolution === null || join.resolution === undefined
            ? '720p' : (['720p', '1080p'].includes(join.resolution) ? join.resolution : null);
        const built = buildMusicVideoTimeline(join, lengths);
        const translated = resolution && built.document && translateEditorRender(built.document.timeline, { resolution, frameRate: 30 });
        if (built.error || !resolution || !validProjectDocument(built.document, join.request_id) || translated?.error) {
            return await failWaiting(built.error || 'music_video_document_invalid');
        }
        const sources = [];
        try {
            for (const row of [...join.shots, join.song]) {
                const id = `j-${row.job_id}`;
                if (built.document.timeline.media[id]) sources.push({ id, url: (await runtime.signGet(row.r2_key)).url, size_bytes: row.size_bytes });
            }
        } catch { return await defer('source_signing_unavailable'); }
        let started;
        try { started = await rpc('music_video_start_join', { p_join_job_id: join.join_job_id, p_document: built.document, p_seconds: built.seconds }); }
        catch (error) {
            if (missing(error)) throw error;
            return await defer('start_unavailable'); // A committed start is fenced against deferral by SQL.
        }
        if (missing(started)) return { skipped: 'migration_missing' };
        if (!started?.ok) {
            if (started?.code !== 'JOIN_EXPIRED') return await defer(started?.code || 'start_refused');
            await rpc('music_video_settle_joins', { p_limit: 25 });
            return { settled, started: 0 };
        }
        let answer;
        // Concat's export of the muted shots came out silent (live join 2026-12-04, -91 dB), so the runner puts the
        // exact song segment on the finished file itself (ADR-0381 amendment).
        const song = built.document.timeline.audio[0];
        const audio_mux = { source_id: song.mediaId, in_seconds: song.in / 30, len_seconds: song.len / 30 };
        try { answer = await runtime.runner.run({ job_id: join.join_job_id, calls: translated.calls, sources, audio_mux }); }
        catch { answer = { ok: false }; }
        if (answer?.error === 'render_busy') {
            await rpc('music_video_release_join', { p_join_job_id: join.join_job_id, p_retry_seconds: 120 });
            return { settled, started: 1, held: true };
        }
        if (!answer?.ok) {
            await rpc('fail_server_render', { p_job_id: join.join_job_id, p_error: 'runner_submit_failed' });
            await runtime.runner.cancel(join.join_job_id).catch(() => {});
            await rpc('cleanup_server_render', { p_job_id: join.join_job_id });
            return { settled, started: 1, failed: 1 };
        }
        return { settled, started: 1 };
    } catch (error) {
        if (missing(error)) return { skipped: 'migration_missing' };
        throw error;
    }
}
