// One rule for a tag, whether it is saved or used as a filter, in the inbox and in contacts. Migration 0757 holds the
// same rule for contacts.
export const MAX_TAGS = 10;
const TAG = /^[^\p{Cc},<>]{1,32}$/u;

/** The tag as it is stored, or null when it cannot be one. */
export function cleanTag(value) {
    const tag = typeof value === 'string' ? value.normalize('NFC').trim().toLowerCase() : '';
    return TAG.test(tag) ? tag : null;
}

/** Up to ten different tags, or null when one of them cannot be saved. */
export function cleanTags(values) {
    if (!Array.isArray(values)) return null;
    const tags = [...new Set(values.map(cleanTag))];
    return tags.length > MAX_TAGS || tags.includes(null) ? null : tags;
}

/** What a person typed, separated by commas. */
export const typedTags = (text) => cleanTags(text.split(',').filter((part) => part.trim()));
