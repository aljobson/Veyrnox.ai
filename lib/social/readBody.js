/** Postgres refuses a NUL and half of a surrogate pair, so such text can never be saved or matched. */
export const storableText = (value) => value.isWellFormed() && !value.includes('\u0000');

function storable(value) {
    if (typeof value === 'string') return storableText(value);
    if (Array.isArray(value)) return value.every(storable);
    if (value && typeof value === 'object') return Object.entries(value).every(([key, item]) => storableText(key) && storable(item));
    return true;
}

/** The request's JSON. Throws on malformed JSON and on text the database cannot hold: both are the caller's 400. */
export async function readBody(request) {
    const body = await request.json();
    if (!storable(body)) throw new TypeError('unstorable_text');
    return body;
}
