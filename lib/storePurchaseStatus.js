/**
 * Helpers for GET /api/v1/store-purchases/status (ADR-0108, migration 0344).
 *
 * A store transaction is credited under store_order_id(channel, transaction) = 'st_' + the first 48 hex
 * of sha256('<channel>:<transaction>'). The status route does not know the channel, so it checks both.
 */
import { createHash } from 'node:crypto';

const STORE_CHANNELS = ['ios', 'android'];
// Apple transaction ids are digits; Google's are GPA.nnnn-nnnn-nnnn-nnnnn (optionally ..n). Nothing else.
const TRANSACTION_ID_RE = /^[A-Za-z0-9._-]{1,200}$/;

/** The order id each store channel would have credited this transaction under. */
export function storeOrderIds(transactionId) {
    const ids = {};
    for (const channel of STORE_CHANNELS) {
        ids[channel] = 'st_' + createHash('sha256').update(`${channel}:${transactionId}`, 'utf8').digest('hex').slice(0, 48);
    }
    return ids;
}

/** Exactly one well-formed transactionId query value, or null. */
export function parseTransactionId(searchParams) {
    const values = searchParams.getAll('transactionId');
    if (values.length !== 1) return null;
    return TRANSACTION_ID_RE.test(values[0]) ? values[0] : null;
}

/** credited when a row is credited; pending when a row exists but is not; unknown when there is none. */
export function purchaseStatus(rows) {
    if (!Array.isArray(rows) || rows.length === 0) return 'unknown';
    return rows.some((row) => row && row.status === 'credited') ? 'credited' : 'pending';
}
