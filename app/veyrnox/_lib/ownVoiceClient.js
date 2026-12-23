import { OWN_VOICE_CONSENT_VERSION, OWN_VOICE_MAX_BYTES, OWN_VOICE_TYPES } from '../../../lib/ownVoices.js';

/** Browser side of saving a voice: check the file, then reserve, upload and complete. */
export function ownVoiceContentType(file) {
  const type = ['audio/x-wav', 'audio/wave'].includes(file?.type) ? 'audio/wav' : file?.type;
  if (OWN_VOICE_TYPES.includes(type)) return type;
  if (type) return null;
  if (/\.mp3$/i.test(file?.name || '')) return 'audio/mpeg';
  return /\.wav$/i.test(file?.name || '') ? 'audio/wav' : null;
}

export const ownVoiceFileOk = (file) => Boolean(ownVoiceContentType(file)) && file.size > 0 && file.size <= OWN_VOICE_MAX_BYTES;

const uploadFile = (...args) => fetch(...args);

/**
 * An unfinished save holds one of the person's places on the server. `onPending` reports its id, and passing it back
 * as `releaseId` on the next, different save gives the place back first.
 */
export async function saveOwnVoice({ file, name, idempotencyKey, request, releaseId = null, onPending = () => {}, put = uploadFile }) {
  if (releaseId) {
    await request('/own-voices', { method: 'DELETE', body: JSON.stringify({ id: releaseId }) });
    onPending(null);
  }
  const contentType = ownVoiceContentType(file);
  const reserved = await request('/own-voices', {
    method: 'POST',
    body: JSON.stringify({
      action: 'reserve', name, content_type: contentType, size_bytes: file.size,
      own_voice_confirmed: true, consent_version: OWN_VOICE_CONSENT_VERSION, idempotency_key: idempotencyKey,
    }),
  });
  if (reserved.voice) return reserved.voice;
  onPending(reserved.id);
  const sent = await put(reserved.upload_url, {
    method: 'PUT', headers: { ...(reserved.headers || {}), 'Content-Type': reserved.content_type }, body: file,
  });
  // 412 on a replayed reservation means these exact bytes are already stored, so carry on to the check.
  if (!sent.ok && !(reserved.idempotent && sent.status === 412)) throw new Error('upload_failed');
  return (await request('/own-voices', { method: 'POST', body: JSON.stringify({ action: 'complete', id: reserved.id }) })).voice;
}

const ERROR_KEYS = Object.freeze({
  voice_duration_invalid: 'length', source_duration_unavailable: 'length', voice_limit: 'limit',
  voice_type_unsupported: 'file', voice_size_invalid: 'file', upload_type_mismatch: 'file', upload_too_large: 'file',
});
export const ownVoiceErrorKey = (code, fallback) => `app.myVoice.error.${Object.hasOwn(ERROR_KEYS, code || '') ? ERROR_KEYS[code] : fallback}`;
