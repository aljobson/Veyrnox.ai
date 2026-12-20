import { envConfig as databaseConfig, rpc, select } from '../../packages/db/supabase-client.js';
import { envConfig as storageConfig, isConfigured, presignGetUrl } from '../../packages/adapters/r2.js';
import { fetchWithTimeout } from '../fetchWithTimeout.js';
import { musicPromptPolicy, readMusicJson, validMusicAuthId } from '../musicBackend.js';
import { soundcloudConfig, soundcloudPublishEnabled } from './soundcloudConfig.js';
import { MAX_AUDIO_BYTES } from './soundcloudPublish.js';

// What the four SoundCloud addresses share: who is asking, whether the feature is on, and how a refusal is worded.
export const reply = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } });

const REFUSALS = {
  MUSIC_SOUNDCLOUD_UNAVAILABLE: [404, 'music_soundcloud_unavailable'], ACCOUNT_UNAVAILABLE: [403, 'account_unavailable'], PAID_PLAN_REQUIRED: [403, 'paid_plan_required'],
  SOUNDCLOUD_SUBSCRIPTION_REQUIRED: [403, 'soundcloud_subscription_required'], SOUNDCLOUD_QUOTA_EXHAUSTED: [409, 'soundcloud_quota_exhausted'],
  SOUNDCLOUD_VERIFICATION_UNAVAILABLE: [503, 'soundcloud_verification_unavailable'], REFRESH_IN_FLIGHT: [503, 'soundcloud_verification_unavailable'], SUBJECT_REVOCATION_PENDING: [503, 'soundcloud_verification_unavailable'],
  SOUNDCLOUD_RECONNECT_REQUIRED: [409, 'soundcloud_reconnect_required'], RECONNECT_REQUIRED_EXPIRED_REFRESH: [409, 'soundcloud_reconnect_required'], CONNECTION_CHANGED: [409, 'soundcloud_reconnect_required'],
  NOT_CONNECTED: [409, 'soundcloud_not_connected'], SOUNDCLOUD_NOT_CONNECTED: [409, 'soundcloud_not_connected'], REPLACEMENT_CONFIRMATION_REQUIRED: [409, 'replacement_confirmation_required'],
  SOUNDCLOUD_PUBLISH_UNRESOLVED_IN_FLIGHT: [409, 'soundcloud_publish_in_progress'], SOUNDCLOUD_PUBLISH_CONFLICT: [409, 'soundcloud_publish_in_progress'], PUBLISH_ALREADY_CLAIMED: [409, 'soundcloud_publish_in_progress'],
  IDEMPOTENCY_PAYLOAD_MISMATCH: [409, 'idempotency_conflict'], RIGHTS_OR_MODERATION_HOLD: [403, 'song_on_hold'], ASSET_HELD_OR_MISSING: [403, 'song_on_hold'], ASSET_HELD_OR_CHANGED: [409, 'song_changed'], MEDIA_CHANGED: [409, 'song_changed'],
  SOUNDCLOUD_FILE_TOO_LARGE: [413, 'soundcloud_file_too_large'], SOUNDCLOUD_FILE_UNSUPPORTED: [409, 'soundcloud_file_unsupported'], PUBLICATION_NOT_ALLOWED: [400, 'publication_not_allowed'],
  WORKSPACE_NOT_FOUND: [404, 'not_found'], WORKSPACE_UNAVAILABLE: [404, 'not_found'], SONG_NOT_FOUND: [404, 'not_found'], SONG_UNAVAILABLE: [404, 'not_found'], SONG_VERSION_UNAVAILABLE: [404, 'not_found'], PUBLISH_NOT_FOUND: [404, 'not_found'],
  INVALID_ARGUMENT: [400, 'invalid_body'],
};
/** Sign-in refusals all read the same, so nobody can learn which check stopped them. */
export function refusal(code) {
  const [status, error] = REFUSALS[code] || (/^(OAUTH_|ATTEMPT_|GENERATION_)|^SOUNDCLOUD_CONNECT_FAILED$/.test(code || '') ? [409, 'soundcloud_sign_in_expired'] : [502, 'temporarily_unavailable']);
  return reply({ error }, status);
}

/**
 * Finds the person behind the request. `needs` is 'everything' for new work: the switch must be on and every setting present.
 * Seeing and ending a connection use 'account' and keep working when the feature is off or half configured.
 */
export async function soundcloudContext(request, needs) {
  const authId = request.headers.get('x-veyrnox-auth-id');
  if (!validMusicAuthId(authId)) return { response: reply({ error: 'not_authenticated' }, 401) };
  if (needs === 'everything' && !soundcloudPublishEnabled()) return { response: reply({ error: 'music_soundcloud_unavailable' }, 404) };
  const cfg = databaseConfig();
  if (!cfg.supabaseUrl || !cfg.serviceRoleKey) return { response: reply({ error: 'gateway_not_configured' }, 503) };
  const config = soundcloudConfig();
  if (needs === 'everything' && !config) return { response: reply({ error: 'soundcloud_not_configured' }, 503) };
  const session = request.headers.get('x-veyrnox-auth-session-id');
  if (needs === 'everything' && !session) return { response: reply({ error: 'not_authenticated' }, 401) };
  const users = await select('users', { columns: 'id', filter: `auth_id=eq.${encodeURIComponent(authId)}`, limit: 1 }, cfg);
  if (!users?.[0]?.id) return { response: reply({ error: 'not_authenticated' }, 401) };
  return { userId: users[0].id, session, cfg, deps: { config, call: (name, args) => rpc(name, args, cfg) } };
}

/** Runs a handler and turns anything unexpected into one safe answer; the log keeps the name of the problem only. */
export const guarded = (label, handler) => async (request, context) => {
  try { return await handler(request, context); } catch (error) {
    console.error(`[music/soundcloud] ${label}:`, error?.code || error?.name);
    return reply({ error: 'temporarily_unavailable' }, 502);
  }
};

export async function jsonBody(request) {
  const decoded = await readMusicJson(request, 24_576);
  if (!decoded.ok) return { response: reply({ error: decoded.error }, decoded.error === 'body_too_large' ? 413 : 400) };
  return decoded.value && typeof decoded.value === 'object' ? { value: decoded.value } : { response: reply({ error: 'invalid_body' }, 400) };
}

/** The workspace of the person's own song, or null. */
export async function songWorkspace({ userId, songId, cfg }) {
  const [song] = await select('music_songs', { columns: 'workspace_id', filter: `id=eq.${songId}&user_id=eq.${userId}&status=eq.active`, limit: 1 }, cfg) || [];
  return song?.workspace_id || null;
}

/** The song file for an upload, always looked up from the person's own song, never taken from the request. */
export const publishDeps = ({ cfg, deps }) => ({
  ...deps,
  checkText: parts => musicPromptPolicy(parts).ok,
  findAudio: async ({ userId, songId, versionId }) => {
    const [version] = await select('music_song_versions', { columns: 'audio_asset_id', filter: `id=eq.${versionId}&song_id=eq.${songId}&user_id=eq.${userId}`, limit: 1 }, cfg) || [];
    if (!version?.audio_asset_id) return null;
    const [asset] = await select('assets', { columns: 'sha256,mime_type,size_bytes,duration_ms', filter: `id=eq.${version.audio_asset_id}`, limit: 1 }, cfg) || [];
    return asset ? { sha256: asset.sha256, mimeType: String(asset.mime_type).split(';')[0].trim().toLowerCase(), bytes: Number(asset.size_bytes), seconds: asset.duration_ms ? asset.duration_ms / 1000 : null } : null;
  },
  loadAudio: async key => {
    const storage = storageConfig();
    if (!isConfigured(storage)) throw new Error('storage_not_configured');
    const response = await fetchWithTimeout((await presignGetUrl(key, 300, storage)).url, {}, 60_000, MAX_AUDIO_BYTES);
    if (!response.ok) throw new Error('storage_read_failed');
    return new Uint8Array(await response.arrayBuffer());
  },
});
