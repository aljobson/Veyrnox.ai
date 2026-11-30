import { isUuid } from './validate.js';

/** The music video press a job belongs to (ADR-0381), as a field of a GET /jobs row; nothing for any other job. */
export function publicMusicVideoGroup(value) {
    if (!value || !isUuid(value.id || '')) return {};
    if (value.part === 'join') return { music_video: { id: value.id, part: 'join', ordinal: null } };
    return value.part === 'shot' && Number.isInteger(value.ordinal)
        ? { music_video: { id: value.id, part: 'shot', ordinal: value.ordinal } } : {};
}
