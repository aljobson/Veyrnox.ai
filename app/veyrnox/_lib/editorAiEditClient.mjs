// Browser side of the paid AI edit (ADR-0330). The server route has been live since the phone app; this is the web caller.
// Everything takes the fetcher (gatewayFetch) so it can be tested without a browser. The server debits first and refunds a
// failed run, so a run is sent at most once per key: an unclear failure is read back by key, never sent again.
export const AI_EDIT_PATH = '/editor/ai-edit';
export const MAX_BODY_BYTES = 190 * 1024; // the route reads at most 200 KiB
const KEY_PREFIX = 'app.editor.agent.ai.';
const DEFINITE_5XX = ['editor_ai_edit_unavailable', 'rate_check_unavailable', 'read_unavailable', 'debit_rejected', 'request_unavailable'];
const MESSAGES = {
    plan_unusable: 'unusable', invalid_timeline: 'unusable', timeline_too_large: 'tooLarge', invalid_instruction: 'instructionRequired',
    editor_ai_edit_unavailable: 'unavailable', price_changed: 'priceChanged', outcome_pending: 'pending', refund_pending: 'pending',
    request_failed_refunded: 'failed', provider_unavailable: 'failed', timeout: 'failed', result_expired: 'expired',
    idempotency_conflict: 'conflict', insufficient_balance: 'balance', subscription_required: 'subscription', rate_limited: 'rateLimited',
    account_frozen: 'unavailable', account_on_hold: 'unavailable', ai_disabled: 'unavailable',
};

export const aiEditErrorKey = error => `${KEY_PREFIX}${MESSAGES[error?.code] || 'failed'}`;
export const timelineTooLarge = timeline => new TextEncoder().encode(JSON.stringify(timeline)).byteLength > MAX_BODY_BYTES;

const sorted = value => value && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]])) : value;
const normal = text => String(text).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();

const pendingRecords = value => value?.version === 2 && Array.isArray(value.records)
    ? value.records : value?.owner && value?.key ? [value] : [];

/** Keep unresolved paid requests per account so a second account cannot overwrite the first account's recovery key. */
export const pendingAiEditFor = (value, owner) => pendingRecords(value).find(record => record?.owner === owner) || null;
export function updatePendingAiEdits(value, owner, next) {
    const records = pendingRecords(value).filter(record => record?.owner && record.owner !== owner);
    if (next) records.push({ ...next, owner });
    return records.length ? { version: 2, records } : null;
}

/** Same instruction on the same timeline keeps the same key; anything else is a new request. */
export function aiEditKeyFor(previous, instruction, timeline, make) {
    const signature = JSON.stringify({ instruction: normal(instruction), timeline }, (_key, value) => sorted(value));
    return previous?.signature === signature ? previous : { key: make(), signature };
}

/** A short fingerprint of what was asked, so a result read back after a reload is only applied to the same timeline. */
export async function aiEditDigest(timeline) {
    const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(timeline, (_key, value) => sorted(value))));
    return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('');
}

export async function fetchAiEditQuote(fetcher) {
    try {
        const quote = await fetcher(`${AI_EDIT_PATH}/quote`);
        return Number.isSafeInteger(quote?.credits) && quote.credits >= 1 ? quote : null;
    } catch { return null; } // off (501), signed out or a failed read: the section stays hidden
}

export const recoverAiEdit = (fetcher, key) => fetcher(`${AI_EDIT_PATH}/by-key/${encodeURIComponent(key)}`);

export const ambiguousAiEditError = error => !Number.isInteger(error?.status) || error.status === 0 || error.code === 'bad_response'
    || (error.status >= 500 && !DEFINITE_5XX.includes(error.code));

export async function runAiEdit(fetcher, { instruction, timeline, key, expectedCredits }) {
    try {
        const result = await fetcher(AI_EDIT_PATH, { method: 'POST', // gatewayFetch adds the JSON content type; a second spelling would merge into an invalid value (415)
            body: JSON.stringify({ instruction, timeline, idempotencyKey: key, expectedCredits }) });
        if (!['pending', 'completed', 'failed'].includes(result?.status)) throw Object.assign(new Error('bad_response'), { status: 200, code: 'bad_response' });
        return result;
    } catch (error) {
        if (error?.body?.refunded === true || !ambiguousAiEditError(error)) throw error;
        try { return await recoverAiEdit(fetcher, key); }
        catch { throw Object.assign(new Error('outcome_pending'), { status: 503, code: 'outcome_pending' }); }
    }
}
