import { isUuidLoose } from '../../../../../lib/validate.js';

const TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/;
const MAX_LENGTH = 2000;

const valid = (cursor) => Array.isArray(cursor) && cursor.length >= 2 && cursor.length <= 3
    && TIMESTAMP.test(cursor[0]) && Number.isFinite(Date.parse(cursor[0])) && isUuidLoose(cursor[1])
    && (cursor.length === 2 || (typeof cursor[2] === 'string' && cursor[2].length >= 1 && cursor[2].length <= 256));

/** Where the next page starts: [time, id] for conversations, [time, account id, external id] for contacts. */
export function encodePageCursor(cursor) {
    const bytes = new TextEncoder().encode(JSON.stringify(cursor));
    return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

/** The cursor with `length` parts, or null when the value is not one of ours. */
export function decodePageCursor(value, length) {
    if (value.length > MAX_LENGTH || !/^[A-Za-z0-9_-]+$/.test(value)) return null;
    try {
        const bytes = Uint8Array.from(atob(value.replaceAll('-', '+').replaceAll('_', '/')), (char) => char.charCodeAt(0));
        const cursor = JSON.parse(new TextDecoder().decode(bytes));
        return valid(cursor) && cursor.length === length ? cursor : null;
    } catch { return null; }
}
