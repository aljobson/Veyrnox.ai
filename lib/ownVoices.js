import { isUuid } from './validate.js';

/** Saved own-voice recordings (ADR-0404). Pure rules, safe in the browser; the switch and lookups are in ownVoiceSource.js. */
const IDEMPOTENCY_RE = /^[A-Za-z0-9._-]{8,120}$/;
const CONTROL_RE = /[\u0000-\u001f\u007f-\u009f]/;

export const OWN_VOICE_CONSENT_VERSION = 'own-voice-2026-12-23';
export const OWN_VOICE_MAX_BYTES = 15 * 1024 * 1024;
export const OWN_VOICE_MIN_SECONDS = 3;
export const OWN_VOICE_MAX_SECONDS = 60;
export const OWN_VOICE_NAME_MAX = 60;
export const OWN_VOICE_LIMIT = 3;
export const OWN_VOICE_TYPES = Object.freeze(['audio/mpeg', 'audio/wav']);

const bad = error => ({ ok: false, error });
function exactKeys(value, keys) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
    const actual = Object.keys(value).sort();
    return actual.length === keys.length && actual.every((key, index) => key === keys[index]);
}

export function parseOwnVoiceMutation(value) {
    if (value?.action === 'complete') {
        if (!exactKeys(value, ['action', 'id'])) return bad('invalid_request');
        if (typeof value.id !== 'string' || !isUuid(value.id)) return bad('voice_id_invalid');
        return { ok: true, action: 'complete', id: value.id.toLowerCase() };
    }
    if (value?.action !== 'reserve'
        || !exactKeys(value, ['action', 'consent_version', 'content_type', 'idempotency_key', 'name', 'own_voice_confirmed', 'size_bytes'])) {
        return bad('invalid_request');
    }
    const name = typeof value.name === 'string' ? value.name.trim() : '';
    if (!name || [...name].length > OWN_VOICE_NAME_MAX || CONTROL_RE.test(name)) return bad('voice_name_invalid');
    if (!OWN_VOICE_TYPES.includes(value.content_type)) return bad('voice_type_unsupported');
    if (!Number.isSafeInteger(value.size_bytes) || value.size_bytes < 1 || value.size_bytes > OWN_VOICE_MAX_BYTES) return bad('voice_size_invalid');
    if (value.own_voice_confirmed !== true || value.consent_version !== OWN_VOICE_CONSENT_VERSION) return bad('own_voice_confirmation_required');
    if (typeof value.idempotency_key !== 'string' || !IDEMPOTENCY_RE.test(value.idempotency_key)) return bad('idempotency_key_invalid');
    return {
        ok: true, action: 'reserve', name, contentType: value.content_type, sizeBytes: value.size_bytes,
        consentVersion: value.consent_version, idempotencyKey: value.idempotency_key,
    };
}

export function parseOwnVoiceDelete(value) {
    if (!exactKeys(value, ['id']) || typeof value.id !== 'string' || !isUuid(value.id)) return bad('voice_id_invalid');
    return { ok: true, id: value.id.toLowerCase() };
}

export const ownVoiceLengthOk = seconds => Number.isFinite(seconds) && seconds >= OWN_VOICE_MIN_SECONDS && seconds <= OWN_VOICE_MAX_SECONDS;

const STATUS = Object.freeze({
    VOICE_NOT_FOUND: 404, USER_NOT_FOUND: 401, ACCOUNT_FROZEN: 403, VOICE_LIMIT: 409,
    IDEMPOTENCY_CONFLICT: 409, VOICE_UPLOAD_EXPIRED: 409, VOICE_DURATION_INVALID: 400, INVALID_INPUTS: 400,
});
export function ownVoiceFailure(result) {
    const known = typeof result?.code === 'string' && Object.hasOwn(STATUS, result.code);
    return { error: known ? result.code.toLowerCase() : 'voices_unavailable', status: known ? STATUS[result.code] : 502 };
}
