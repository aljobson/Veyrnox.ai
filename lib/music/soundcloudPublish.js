import * as soundcloud from '../../packages/adapters/music/soundcloud.js';
import { accessFor, verifyAccount } from './soundcloudConnection.js';
import { bytea } from './soundcloudTokenCrypto.js';
import { isUuid } from '../validate.js';

// One song version to the person's own SoundCloud account. The upload is sent once. If SoundCloud's answer is unclear the track
// may exist, so the result is recorded as unknown and nothing here, or anywhere else, sends it again.
export const DISCLOSURE_VERSION = 'soundcloud-access-1';
// The whole file is held in memory to check it before sending, and a Worker has 128 MB in total.
export const MAX_AUDIO_BYTES = 40 * 1024 * 1024;
const SEND_LEASE_SECONDS = 600;
const AUDIO = { 'audio/mpeg': 'mp3', 'audio/mp3': 'mp3', 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/flac': 'flac', 'audio/ogg': 'ogg', 'audio/mp4': 'm4a', 'audio/aac': 'aac' };
const refuse = code => ({ ok: false, code });

const text = (value, max) => (value === undefined || value === null ? '' : typeof value === 'string' && value.trim().length <= max ? value.trim() : null);

/** Reads the request. Sharing is private unless the person picked public, and the rights statement must be given each time. */
export function parsePublish(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { ok: false, error: 'invalid_body' };
  const title = text(body.title, 255);
  const description = text(body.description, 4000);
  const tags = Array.isArray(body.tags) ? body.tags : body.tags === undefined ? [] : null;
  if (!isUuid(body.version_id || '')) return { ok: false, error: 'version_id_invalid' };
  if (!title) return { ok: false, error: 'title_invalid' };
  if (description === null) return { ok: false, error: 'description_invalid' };
  if (!tags || tags.length > 10 || tags.some(tag => typeof tag !== 'string' || !tag.trim() || tag.length > 40 || /["\p{Cc}]/u.test(tag))) return { ok: false, error: 'tags_invalid' };
  const sharing = body.sharing ?? 'private';
  if (sharing !== 'private' && sharing !== 'public') return { ok: false, error: 'sharing_invalid' };
  if (body.rights_confirmed !== true) return { ok: false, error: 'rights_confirmation_required' };
  if (typeof body.idempotency_key !== 'string' || !/^[A-Za-z0-9._-]{8,128}$/.test(body.idempotency_key)) return { ok: false, error: 'idempotency_key_invalid' };
  return { ok: true, versionId: body.version_id, title, description: description || null, tagList: tags.map(tag => (/\s/.test(tag.trim()) ? `"${tag.trim()}"` : tag.trim())).join(' ') || null, sharing, idempotencyKey: body.idempotency_key };
}

/** The same request gives the same digest; a changed one under the same key is refused by the database. */
async function requestDigest(fields) {
  const canonical = JSON.stringify(Object.keys(fields).sort().map(key => [key, fields[key]]));
  return bytea(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonical))));
}

/** A refusal means no track was made. Everything else that is not a clear success may have made one. */
const REFUSED = new Set(['400', '401', '403', '413', '422', '429']);
function outcomeOf(error) {
  return REFUSED.has(String(error?.status)) ? { outcome: 'failed', code: `soundcloud_${error.status}` } : { outcome: 'unknown_outcome', code: 'soundcloud_answer_unclear' };
}

/**
 * `deps.findAudio({userId, songId, versionId})` gives {assetId, sha256, mimeType, bytes, seconds} or null.
 * `deps.loadAudio(r2Key)` gives the file's bytes. `deps.checkText([..])` is the publishing word policy.
 */
export async function publishSong({ userId, workspaceId, songId, input }, deps) {
  const { call, sc = soundcloud } = deps;
  const audio = await deps.findAudio({ userId, songId, versionId: input.versionId });
  if (!audio) return refuse('SONG_VERSION_UNAVAILABLE');
  if (!/^[0-9a-f]{64}$/.test(audio.sha256 || '') || !AUDIO[audio.mimeType]) return refuse('SOUNDCLOUD_FILE_UNSUPPORTED');
  if (audio.bytes > MAX_AUDIO_BYTES) return refuse('SOUNDCLOUD_FILE_TOO_LARGE');
  if (!deps.checkText([input.title, input.description, input.tagList].filter(Boolean))) return refuse('PUBLICATION_NOT_ALLOWED');

  const account = await verifyAccount({ userId }, deps);
  if (!account.ok) return account;
  const left = account.me.uploadSecondsLeft;
  if (left !== null && (left <= 0 || (Number.isFinite(audio.seconds) && audio.seconds > left))) return refuse('SOUNDCLOUD_QUOTA_EXHAUSTED');

  const subject = account.handoff.soundcloud_subject;
  const accepted = await call('accept_soundcloud_publish', {
    p_user_id: userId, p_workspace_id: workspaceId, p_song_id: songId, p_version_id: input.versionId, p_audio_sha256: audio.sha256,
    p_artwork_asset_id: null, p_artwork_version_id: null, p_artwork_sha256: null, p_raw_destination_subject: subject,
    p_idempotency_key: input.idempotencyKey,
    p_request_digest: await requestDigest({ workspaceId, songId, versionId: input.versionId, sha256: audio.sha256, subject, generation: account.handoff.connection_generation, title: input.title, description: input.description, tags: input.tagList, sharing: input.sharing, disclosure: DISCLOSURE_VERSION }),
    p_sharing: input.sharing, p_title: input.title, p_description: input.description, p_tag_list: input.tagList,
    p_rights_attested_at: new Date().toISOString(), p_disclosure_version: DISCLOSURE_VERSION,
  });
  if (!accepted?.ok) return refuse(accepted?.code);
  // A repeat of a request that already started only reports where it is.
  if (accepted.state !== 'queued') return { ok: true, publishId: accepted.publish_id, state: accepted.state };

  const begun = await call('begin_soundcloud_publish_submission', { p_user_id: userId, p_publish_id: accepted.publish_id, p_expected_artwork_asset_id: null, p_expected_artwork_version_id: null, p_expected_artwork_sha256: null, p_lease_seconds: SEND_LEASE_SECONDS });
  if (!begun?.ok) return refuse(begun?.code);
  const finish = (outcome, { trackId = null, permalinkUrl = null, code = null } = {}) => call('finish_soundcloud_publish_submission', {
    p_publish_id: accepted.publish_id, p_submission_attempt_id: begun.submission_attempt_id, p_outcome: outcome,
    p_soundcloud_track_id: trackId, p_soundcloud_permalink_url: permalinkUrl, p_error_code: code,
  });

  // Until the upload is called nothing has left Veyrnox, so a problem here is a plain failure.
  let bytes;
  let access;
  try {
    bytes = await deps.loadAudio(begun.audio_r2_key);
    const actual = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), byte => byte.toString(16).padStart(2, '0')).join('');
    if (actual !== begun.audio_sha256) throw new Error('audio_changed');
    access = await accessFor({ userId, purpose: 'publish_upload', publishId: accepted.publish_id, attemptId: begun.submission_attempt_id }, deps);
    if (!access.ok) throw new Error(access.code || 'access_refused');
  } catch (error) {
    console.error('[soundcloud] upload not started:', error?.message);
    await finish('failed', { code: 'not_sent' });
    return { ok: true, publishId: accepted.publish_id, state: 'failed' };
  }

  let result;
  try {
    const track = await sc.uploadTrack({ accessToken: access.accessToken, audio: bytes, mimeType: audio.mimeType, fileName: `track.${AUDIO[audio.mimeType]}`, title: input.title, description: input.description, tags: input.tagList, sharing: input.sharing });
    result = { outcome: 'published', trackId: track.trackId, permalinkUrl: track.permalinkUrl };
  } catch (error) {
    console.error('[soundcloud] upload answer:', error?.code || error?.name, error?.status || 0);
    result = outcomeOf(error);
    if (error?.status === 401) await call('mark_soundcloud_reconnect_required_on_401', { p_user_id: userId, p_raw_soundcloud_subject: subject, p_connection_generation: access.handoff.connection_generation, p_token_revision: access.handoff.token_revision });
  }
  const saved = await finish(result.outcome, result);
  // The track went out but the record was refused (for example the lease ended): the stored row decides, and it is never resent.
  return { ok: true, publishId: accepted.publish_id, state: saved?.ok ? result.outcome : 'unknown_outcome', permalinkUrl: saved?.ok ? result.permalinkUrl ?? null : null };
}

/** What the person may see. Internal counters and account numbers stay on the server. */
export const publicPublish = row => ({ id: row.publish_id, version_id: row.version_id, sharing: row.sharing, state: row.state, url: soundcloud.soundcloudLink(row.soundcloud_permalink_url), created_at: row.created_at, updated_at: row.updated_at });
