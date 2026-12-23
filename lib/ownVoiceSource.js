import { rpc } from '../packages/db/supabase-client.js';
import { appRuntimeFlag } from './appRuntime.js';
import { ownVoiceLengthOk } from './ownVoices.js';
import { OWN_VOICE_MODEL } from './privateModelIds.js';
import { inspectStoredSource } from './resolveSource.js';

/** Server side of own-voice cloning (ADR-0404). Off unless APP_RUNTIME_FLAGS has `"ownVoice": true`. */
export const ownVoicesEnabled = (env = process.env) => appRuntimeFlag('ownVoice', env);
export const ownVoiceModelOpen = (modelId, env = process.env) => modelId === OWN_VOICE_MODEL && ownVoicesEnabled(env);

/** One saved voice as a generation source. The lookup is scoped to the caller, so another person's voice reads as missing. */
export async function resolveOwnVoiceSource(authId, voiceId, r2cfg, dbcfg, deps = {}) {
    const read = deps.read || ((a, id) => rpc('own_voice_read', { p_auth_id: a, p_id: id }, dbcfg));
    const inspect = deps.inspect || inspectStoredSource;
    let voice;
    try {
        voice = (await read(authId, voiceId))?.voices?.[0];
    } catch (err) {
        console.error('[own-voices] lookup failed:', err && err.message);
        return { ok: false, error: 'internal' };
    }
    if (!voice || voice.status !== 'ready') return { ok: false, error: 'source_not_found' };
    const source = await inspect(voice.r2_key, { contentType: voice.mime_type, field: 'audio_url' }, r2cfg);
    if (!source.ok) return source;
    return ownVoiceLengthOk(source.seconds) ? source : { ok: false, error: 'source_unreadable' };
}
