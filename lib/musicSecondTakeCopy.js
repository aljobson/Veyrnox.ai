// ADR-0387: at most 2 source GETs + 2 PUTs + 6 RPCs per cron pass.
// Each copy is aborted through PUT within 30s, well inside the 20-minute lease.
import { rpc as realRpc } from '../packages/db/supabase-client.js';

const MAX_BYTES = 40 * 1024 * 1024;
// Claiming spends an attempt, so claim one row only with room for the claim,
// reserve and record RPCs (8s each) and at least 1s of copy.
const ATTEMPT_BUDGET_MS = 25_000;
const MAX_ROWS = 2;
const alert = (jobId, code) => console.error(JSON.stringify({ job_id: jobId, code }));

// Removal does not depend on the copy flag. Fixed code only: RPC errors are not
// logged, and a database without the function yet just refuses the call.
export async function cleanupMusicSecondTakes({ cfg, rpc = realRpc }) {
    if (!cfg?.supabaseUrl || !cfg.serviceRoleKey) return;
    try { await rpc('cleanup_music_second_takes', { p_limit: 100 }, cfg); }
    catch { alert(null, 'second_take_cleanup_failed'); }
}

export async function copyMusicSecondTakes({ cfg, r2cfg, rpc, copy, deadline }) {
    try {
        for (let n = 0; n < MAX_ROWS; n++) {
            if (Date.now() + ATTEMPT_BUDGET_MS >= deadline) return;
            const rows = await rpc('list_pending_music_second_takes', { p_limit: 1 }, cfg);
            const row = Array.isArray(rows) ? rows[0] : undefined;
            if (!row) return;
            try {
                if (!/^[A-Za-z0-9._-]{1,128}$/.test(row.provider_job_id || '')) continue;
                const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(row.audio_url));
                const tag = Array.from(new Uint8Array(hash).slice(0, 8), b => b.toString(16).padStart(2, '0')).join('');
                const key = `crun/${row.provider_job_id}/${tag}-take2.audio`;
                const reserved = await rpc('reserve_music_second_take', { p_job_id: row.job_id, p_r2_key: key }, cfg);
                if (reserved?.ok !== true || reserved.stored === true) continue;
                // Keep room for record's bounded RPC after the upload.
                const timeoutMs = Math.min(30_000, deadline - Date.now() - 8000);
                if (timeoutMs < 1000) break;
                const result = await copy(row.audio_url, key, r2cfg, { provider: 'crunAudio', expectAudio: true,
                    maxBytes: MAX_BYTES, timeoutMs, totalDeadline: true });
                if (!result?.ok || result.r2Key !== key || !/^audio\//.test(result.mimeType || '')) {
                    alert(row.job_id, 'second_take_copy_failed'); continue;
                }
                const stored = await rpc('record_music_second_take', { p_job_id: row.job_id, p_r2_key: key,
                    p_mime: result.mimeType, p_size: result.size, p_sha256: result.sha256 }, cfg);
                if (stored?.ok !== true) alert(row.job_id, 'second_take_record_refused');
            } catch { alert(row.job_id, 'second_take_attempt_failed'); }
        }
    } catch { alert(null, 'second_take_claim_failed'); }
}
