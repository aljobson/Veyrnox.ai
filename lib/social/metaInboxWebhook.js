// Meta inbox webhook parsing (ADR-0400). Never throws: a malformed entry is
// counted and skipped, the rest of the delivery is still parsed.
const EARLIEST_MS = Date.UTC(2004, 0, 1);
const LATE_MS = 10 * 60 * 1000;

/** Seconds or milliseconds, or a date string. Bounded both ways; never throws. */
export function metaTimestamp(value, fallback) {
    const ms = typeof value === 'number' ? (Math.abs(value) < 1e11 ? value * 1000 : value)
        : typeof value === 'string' && value ? Date.parse(value) : NaN;
    const now = Date.now();
    if (Number.isFinite(ms) && ms >= EARLIEST_MS && ms <= now + LATE_MS) return new Date(Math.min(ms, now)).toISOString();
    return fallback === undefined ? new Date(now).toISOString() : metaTimestamp(fallback);
}

const storable = (value) => value.replaceAll('\u0000', '').toWellFormed();
/** Free text: cleaned, then cut to the column limit, then made well formed again. */
const text = (value, limit) => (typeof value === 'string' && storable(storable(value).slice(0, limit))) || null;

class TooLong extends Error {}
/** Identifiers are never cut: an over-long one rejects the event. */
const id = (value, limit) => {
    const raw = typeof value === 'number' && Number.isSafeInteger(value) ? String(value) : value;
    if (typeof raw !== 'string') return null;
    const cleaned = storable(raw);
    if (!cleaned) return null;
    if (cleaned.length > limit) throw new TooLong();
    return cleaned;
};

/** JSON copy with NUL removed from keys and values, bounded depth. */
const clean = (value, depth = 0) => {
    if (typeof value === 'string') return storable(value);
    if (typeof value === 'number') return Number.isFinite(value) ? value : null;
    if (typeof value === 'boolean' || value === null) return value;
    if (depth > 8) return null;
    if (Array.isArray(value)) return value.map((item) => clean(item, depth + 1));
    if (typeof value === 'object') {
        return Object.fromEntries(Object.entries(value).map(([key, item]) => [storable(key), clean(item, depth + 1)]));
    }
    return null;
};

/**
 * A comment the connected account wrote itself: Meta sends the account's own id as `from.id`. It is stored as the
 * reply in the conversation it answers (`parent_id`), so it names no participant.
 */
const ownComment = (value, commentId) => ({ ownComment: true, direction: 'outbound', providerThreadId: id(value.parent_id, 256) || commentId,
    participantExternalId: null, participantName: null, subject: null, providerUrl: null });

/**
 * Normalize only documented inbox event shapes. Unknown changes are ignored,
 * so adding a Meta subscription cannot accidentally create misleading rows.
 * `stats` (optional) receives counts: rejected (identifier too long), malformed (entry failed to parse).
 */
export function parseMetaInboxEvents(payload, stats = {}) {
    stats.rejected = 0; stats.malformed = 0;
    if (!payload || !['instagram', 'page'].includes(payload.object) || !Array.isArray(payload.entry)) return [];
    const network = payload.object === 'instagram' ? 'instagram' : 'facebook';
    const events = [];
    const add = (build) => {
        try { const event = build(); if (event) events.push(event); }
        catch (err) { if (err instanceof TooLong) stats.rejected += 1; else stats.malformed += 1; }
    };
    for (const entry of payload.entry) {
        let externalAccountId;
        try { externalAccountId = id(entry?.id, 128); } catch { stats.rejected += 1; continue; }
        if (!externalAccountId) continue;
        const entryTime = entry.time;
        for (const change of Array.isArray(entry.changes) ? entry.changes : []) add(() => {
            const value = change?.value;
            if (!value || typeof value !== 'object') return null;
            if (network === 'instagram' && change.field === 'comments') {
                const commentId = id(value.id, 256);
                if (!commentId) return null;
                return { network, externalAccountId, providerThreadId: commentId,
                    kind: 'comment', providerMessageId: commentId, direction: 'inbound', body: text(value.text, 8000), media: [],
                    participantExternalId: id(value.from?.id, 256), participantName: text(value.from?.username, 200), participantAvatarUrl: null,
                    subject: 'Instagram comment', providerUrl: null, canReply: true, sentAt: metaTimestamp(entryTime),
                    ...(id(value.from?.id, 256) === externalAccountId ? ownComment(value, commentId) : {}) };
            }
            if (network === 'facebook' && change.field === 'feed' && value.item === 'comment') {
                const commentId = id(value.comment_id, 256);
                if (!commentId) return null;
                const from = id(value.from?.id, 256);
                return { network, externalAccountId, providerThreadId: commentId,
                    kind: 'comment', providerMessageId: commentId, direction: 'inbound',
                    body: text(value.message, 8000), media: [], participantExternalId: from,
                    participantName: text(value.from?.name, 200), participantAvatarUrl: null, subject: 'Facebook comment',
                    providerUrl: text(value.permalink_url, 2048), canReply: true, sentAt: metaTimestamp(value.created_time, entryTime),
                    ...(from === externalAccountId ? ownComment(value, commentId) : {}) };
            }
            if (network === 'facebook' && change.field === 'ratings' && text(value.review_text, 8000)) {
                // Stable across resends: the review id (as stored before ADR-0400), else Meta's story id, else reviewer
                // and review time. Never the delivery time.
                const reviewer = id(value.reviewer_id, 256);
                const created = Number.isSafeInteger(value.created_time) || typeof value.created_time === 'string' ? String(value.created_time) : null;
                const reviewId = id(value.review_id, 256) || id(value.open_graph_story_id, 256)
                    || (reviewer && created ? id(`${reviewer}:${created}`, 256) : null);
                if (!reviewId) return null;
                return { network, externalAccountId, providerThreadId: reviewId, kind: 'review', providerMessageId: reviewId,
                    direction: 'inbound', body: text(value.review_text, 8000), media: [], participantExternalId: reviewer,
                    participantName: text(value.reviewer_name, 200), participantAvatarUrl: null,
                    subject: Number.isInteger(value.rating) ? `${value.rating}-star review` : 'Facebook review',
                    providerUrl: null, canReply: false, sentAt: metaTimestamp(value.created_time, entryTime) };
            }
            return null;
        });
        for (const messageEvent of Array.isArray(entry.messaging) ? entry.messaging : []) add(() => {
            const message = messageEvent?.message;
            const messageId = id(message?.mid, 256);
            const senderId = id(messageEvent?.sender?.id, 256);
            const recipientId = id(messageEvent?.recipient?.id, 256);
            if (!messageId || !senderId || !recipientId) return null;
            const outbound = message?.is_echo === true || senderId === externalAccountId;
            const participant = outbound ? recipientId : senderId;
            return { network, externalAccountId, providerThreadId: participant, kind: 'message', providerMessageId: messageId,
                direction: outbound ? 'outbound' : 'inbound', body: text(message.text, 8000),
                media: Array.isArray(message.attachments) ? clean(message.attachments.slice(0, 10)) : [],
                participantExternalId: participant, participantName: null, participantAvatarUrl: null, subject: 'Direct message',
                providerUrl: null, canReply: false, sentAt: metaTimestamp(messageEvent.timestamp, entryTime) };
        });
    }
    return events;
}

export async function verifyMetaWebhookSignature(raw, signature, secret) {
    if (!(raw instanceof Uint8Array) || !/^sha256=[a-f0-9]{64}$/.test(signature || '') || typeof secret !== 'string' || secret.length < 8) return false;
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
    const expected = Uint8Array.from(signature.slice(7).match(/../g), (pair) => parseInt(pair, 16));
    return crypto.subtle.verify('HMAC', key, expected, raw);
}
