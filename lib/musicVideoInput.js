import { CAPTION_STYLES, validCaptions, validCuts } from '../app/veyrnox/_lib/music/video/cutsCaptions.mjs';
import { MUSIC_VIDEO_MODEL, MUSIC_VIDEO_MODELS, musicVideoModel, promptOver } from '../app/veyrnox/_lib/music/video/model.mjs';
import { MAX_SECONDS, shotCount } from '../app/veyrnox/_lib/music/video/storyboard.mjs';
import { internalModelId } from './publicModelIds.js';
import { IDEMPOTENCY_RE, isUuid } from './validate.js';

// Bounds equal to private.music_video_make_quote (0643).
export const MUSIC_VIDEO_JSON_MAX_BYTES = 49152;
const LOOK_MAX = 200, SHOT_MAX = 800, LIST_MAX = 20, LIST_DEFAULT = 10;
// The most shots one video can have: the longest part with the shortest shots offered (six of 5 seconds).
export const MAX_SHOTS = Math.max(...MUSIC_VIDEO_MODELS.map((model) => shotCount(MAX_SECONDS, model.shotSeconds)));
const BAD_TEXT = /[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u2028\u2029]|\p{Surrogate}/u;
const INVALID = Object.freeze({ ok: false, error: 'invalid_request' });

const text = (value, max) => typeof value === 'string' && value.trim() !== '' && [...value].length <= max && !BAD_TEXT.test(value);
const plain = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const keys = (value, required, optional = []) => plain(value) && required.every((key) => Object.hasOwn(value, key))
    && Object.keys(value).every((key) => required.includes(key) || optional.includes(key));
// Exactly one names the audio: a song version made on Veyrnox, or the person's own upload (musicVideoOwnAudio).
const AUDIO_KEYS = ['version_id', 'source_id'];
const audioOf = (value) => {
    const named = AUDIO_KEYS.filter((key) => Object.hasOwn(value, key));
    if (named.length !== 1 || !uuid(value[named[0]])) return null;
    return named[0] === 'source_id' ? { versionId: value.source_id, ownAudio: true } : { versionId: value.version_id };
};
const uuid = (value) => typeof value === 'string' && isUuid(value);

export function parseMusicVideoQuote(value) {
    // The model comes first: its shot length decides how many shots and which cuts are right, and it may not make every shape.
    const model = plain(value) && Object.hasOwn(value, 'model') ? musicVideoModel(internalModelId(value.model)) : MUSIC_VIDEO_MODEL;
    const audio = plain(value) ? audioOf(value) : null;
    if (!model || !audio || !keys(value, ['start_ms', 'length_seconds', 'aspect', 'look', 'shots'], [...AUDIO_KEYS, 'resolution', 'cuts_ms', 'captions', 'caption_style', 'model'])
        || !Number.isSafeInteger(value.start_ms) || value.start_ms < 0
        || !Number.isInteger(value.length_seconds) || value.length_seconds < 5 || value.length_seconds > 30
        || !model.aspects.includes(value.aspect)
        || (Object.hasOwn(value, 'resolution') && !['720p', '1080p'].includes(value.resolution))
        || !text(value.look, LOOK_MAX) || !Array.isArray(value.shots)
        || value.shots.length !== shotCount(value.length_seconds, model.shotSeconds)
        || !value.shots.every((shot) => text(shot, SHOT_MAX) && promptOver(model, value.look, shot) === 0)
        || (Object.hasOwn(value, 'cuts_ms') && !validCuts(value.cuts_ms, value.length_seconds, model.shotSeconds))
        // A style belongs to captions and captions to a style: one without the other is refused.
        || Object.hasOwn(value, 'captions') !== Object.hasOwn(value, 'caption_style')
        || (Object.hasOwn(value, 'captions') && (!validCaptions(value.captions, value.length_seconds) || !CAPTION_STYLES.includes(value.caption_style)))) {
        return INVALID;
    }
    return {
        ok: true, ...audio, startMs: value.start_ms, lengthSeconds: value.length_seconds,
        aspect: value.aspect, resolution: value.resolution ?? '720p', look: value.look, shots: [...value.shots],
        cutsMs: Object.hasOwn(value, 'cuts_ms') ? [...value.cuts_ms] : null,
        captions: Object.hasOwn(value, 'captions') ? value.captions.map(({ text: line, start_ms, end_ms }) => ({ text: line, start_ms, end_ms })) : null,
        captionStyle: Object.hasOwn(value, 'captions') ? value.caption_style : null,
        // Only a model that is not the default is named, so the default keeps today's quote call.
        ...(model === MUSIC_VIDEO_MODEL ? {} : { modelId: model.id }),
    };
}

/** `prompts` names selected ordinals only, so it can never carry `look`: that is its own field. */
export function parseMusicVideoRedo(value) {
    if (!keys(value, ['request_id', 'ordinals', 'prompts'], ['look']) || !uuid(value.request_id)
        || !Array.isArray(value.ordinals) || value.ordinals.length > MAX_SHOTS
        || !value.ordinals.every((n) => Number.isInteger(n) && n >= 1 && n <= MAX_SHOTS)
        || new Set(value.ordinals).size !== value.ordinals.length
        || !keys(value.prompts, [], value.ordinals.map(String))
        || !Object.values(value.prompts).every((prompt) => text(prompt, SHOT_MAX))
        || (Object.hasOwn(value, 'look') && !text(value.look, LOOK_MAX))) return INVALID;
    return {
        ok: true, requestId: value.request_id, ordinals: [...value.ordinals].sort((a, b) => a - b), prompts: { ...value.prompts },
        ...(Object.hasOwn(value, 'look') ? { look: value.look } : {}),
    };
}

export function parseMusicVideoSubmit(value) {
    if (!keys(value, ['quote_id', 'idempotency_key']) || !uuid(value.quote_id)) return INVALID;
    if (typeof value.idempotency_key !== 'string' || !IDEMPOTENCY_RE.test(value.idempotency_key)) {
        return { ok: false, error: 'idempotency_key_invalid' };
    }
    return { ok: true, quoteId: value.quote_id, idempotencyKey: value.idempotency_key };
}

const query = (url, allowed) => {
    const entries = [...new URL(url).searchParams];
    return new Set(entries.map(([key]) => key)).size === entries.length && entries.every(([key]) => allowed.includes(key))
        ? Object.fromEntries(entries) : null;
};

export function parseMusicVideoSongQuery(url) {
    const value = query(url, AUDIO_KEYS);
    const audio = value && audioOf(value);
    return audio ? { ok: true, ...audio } : INVALID;
}

export function parseMusicVideoListQuery(url) {
    const value = query(url, ['limit', 'before']);
    if (!value || (value.before !== undefined && !uuid(value.before))
        || (value.limit !== undefined && !/^[1-9]\d?$/.test(value.limit))) return INVALID;
    const limit = value.limit === undefined ? LIST_DEFAULT : Number(value.limit);
    return limit > LIST_MAX ? INVALID : { ok: true, limit, before: value.before ?? null };
}
