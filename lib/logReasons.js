/**
 * Fixed reasons for log lines about a failure.
 *
 * A log line gets only our own words, the names of our own calls, statuses and codes. The message of a caught
 * error, the body of a database error and the reply of a storage or payment service are text we did not write,
 * so they stay out. For log lines only, not for a decision or a customer reply.
 */

const ERROR_NAME = /^[A-Za-z]{1,32}$/;
// The database client starts its messages with our own call. What follows can be text from the network.
const DATABASE_CALL = /^((?:rpc|select|count)\([a-z0-9_]{1,64}\)) (timed out|transport error|failed)(?= |:|$)/;
// Complete messages of our own that carry a status. Nothing may follow it.
const OWN_STATUS = /^(webhook_events (?:insert|read)|jobs read|fal JWKS fetch failed):? ([1-5]\d\d)$/;
const DATABASE_CODE = /^(?:[0-9A-Z]{5}|PGRST[0-9X]{3})$/;
const RAY = /^[0-9a-f]{8,20}(?:-[A-Z]{3})?$/;

const isStatus = (value) => Number.isInteger(value) && value >= 100 && value <= 599;
const matches = (pattern, value) => typeof value === 'string' && pattern.test(value);

/** A caught error as its name, our own call, and status, code and ray when present. Never its message or body. */
export function errorReason(err) {
    const name = matches(ERROR_NAME, err?.name) ? err.name : 'Error';
    const message = typeof err?.message === 'string' ? err.message : '';
    const call = name === 'SupabaseError' ? DATABASE_CALL.exec(message) : null;
    const own = OWN_STATUS.exec(message);
    const status = isStatus(err?.status) ? err.status : own?.[2];
    return [
        name,
        call && `${call[1]} ${call[2]}`,
        own?.[1],
        status && `status=${status}`,
        matches(DATABASE_CODE, err?.body?.code) && `code=${err.body.code}`,
        matches(RAY, err?.ray) && `ray=${err.ray}`,
    ].filter(Boolean).join(' ');
}

// The complete error texts our storage and payment helpers return in their own words.
const OWN_RESULTS = new Set([
    'source url invalid', 'source host not allowed', 'source auth not allowed', 'source too large',
    'source not mp4', 'source not zip', 'source not audio',
    'audio_copy_failed', 'audio_put_failed', 'audio_put_transport_failed', 'R2 not configured',
    'invalid sessionId', 'invalid subscriptionId', 'subscription id mismatch', 'not a session', 'not a payment session',
    'not a subscription', 'mode mismatch', 'no top_up_id', 'top_up binding mismatch',
    'invalid amount', 'invalid currency', 'invalid payment intent',
]);
const RESULT_WITH_VALUE = /^(?:(?:source|stripe) [1-5]\d\d|(?:payment_status|status) [a-z_]{1,32})$/;
// Storage: the verb with a status or "transport". The reply text after it is dropped.
const STORAGE = /^(R2 (?:PUT|GET|DELETE|LIST) (?:[1-5]\d\d|transport))(?=:|$)/;
const PREFIXES = [
    ['fetch source: ', 'source_fetch_failed'],
    ['read source: ', 'source_read_failed'],
    ['transport: ', 'transport_failed'],
];

/** The error text of a storage or payment result, cut down to our own words and a status. */
export function resultReason(error) {
    if (typeof error !== 'string') return 'unspecified';
    if (OWN_RESULTS.has(error) || RESULT_WITH_VALUE.test(error)) return error;
    return STORAGE.exec(error)?.[1]
        ?? PREFIXES.find(([prefix]) => error.startsWith(prefix))?.[1]
        ?? 'unspecified';
}
