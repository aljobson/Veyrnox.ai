import { rpc, envConfig } from '../../../../../../../../packages/db/supabase-client.js';
import { presignGetUrl, isConfigured, envConfig as r2EnvConfig } from '../../../../../../../../packages/adapters/r2.js';
import { musicRuntimeFlag } from '../../../../../../../../lib/musicRuntime.js';
import { musicSchemaEnabled, validMusicAuthId } from '../../../../../../../../lib/musicBackend.js';
import { isUuidLoose } from '../../../../../../../../lib/validate.js';

const reply = (body, status = 200, headers = {}) => Response.json(body, {
    status, headers: { 'Cache-Control': 'no-store', ...headers },
});

export async function GET(request, { params }) {
    const authId = request.headers.get('x-veyrnox-auth-id');
    if (!validMusicAuthId(authId)) return reply({ error: 'not_authenticated' }, 401);
    // Same switches as the song detail that offers the take: Music off means no take either.
    if (!musicSchemaEnabled() || !musicRuntimeFlag('secondTake')) return reply({ error: 'not_found' }, 404);
    const { id } = await params;
    if (!isUuidLoose(id || '')) return reply({ error: 'song_id_invalid' }, 400);
    // Playback only. Metered downloads are a separate, future endpoint.
    if (new URL(request.url).searchParams.has('download')) return reply({ error: 'invalid_download' }, 400);
    const cfg = envConfig(), r2cfg = r2EnvConfig();
    if (!cfg.supabaseUrl || !cfg.serviceRoleKey || !isConfigured(r2cfg)) return reply({ error: 'not_configured' }, 503);
    if (process.env.ASSET_LINK_RATE_LIMIT_ENABLED === 'true') {
        let rate;
        try { rate = await rpc('consume_asset_link_request', { p_auth_id: authId }, cfg); }
        catch { console.error('second_take_rate_limit_failed'); }
        if (rate?.ok === false && rate.code === 'RATE_LIMITED') {
            const retry = Number.isInteger(rate.retry_after_seconds) ? Math.max(1, Math.min(60, rate.retry_after_seconds)) : 60;
            return reply({ error: 'rate_limited', retry_after_seconds: retry }, 429, { 'Retry-After': String(retry) });
        }
        if (rate?.ok === false && rate.code === 'NOT_FOUND') return reply({ error: 'not_found' }, 404);
        if (rate?.ok !== true) return reply({ error: 'rate_limit_unavailable' }, 503, { 'Retry-After': '30' });
    }
    try {
        const take = await rpc('get_music_second_take', { p_auth_id: authId, p_song_id: id }, cfg);
        if (take?.ok !== true) return reply({ error: take?.code === 'HELD' ? 'held' : 'not_found' }, 404);
        const signed = await presignGetUrl(take.r2_key, 900, r2cfg);
        return reply({ url: signed.url, mime_type: take.mime_type, size_bytes: take.size_bytes, expires_in: signed.expires });
    } catch {
        console.error('second_take_read_failed');
        return reply({ error: 'internal' }, 502);
    }
}
