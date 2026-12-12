import { normalizedPath } from './adminEdgeRateLimit.js';
import { readBoundedBody } from './boundedBody.js';

export const JSON_BODY_LIMIT = 64 * 1024;
export const GENERATION_BODY_LIMIT = 512 * 1024;
export const WEBHOOK_BODY_LIMIT = 1024 * 1024;
// Meta inbox batches hold up to 1,000 events. ADR-0400 records what can pass 8 MiB (413, alert A4).
export const META_INBOX_BODY_LIMIT = 8 * 1024 * 1024;
export const HEADERS = {
    'Cache-Control': 'no-store',
    'Content-Type': 'application/json',
    'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
    'Strict-Transport-Security': 'max-age=63072000; includeSubDomains; preload',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
};
export const META_INBOX_PATH = '/api/webhook/social/meta';
const META_SIGNATURE = /^sha256=[0-9a-f]{64}$/;
/** Meta signs with lower-case hex SHA-256. Anything else cannot verify, so it is refused unread (N1). */
export const metaSignatureWellFormed = (value) => typeof value === 'string' && META_SIGNATURE.test(value);
/** Trailing slash, case, encoding, double slashes and dot segments of the Meta path. */
const isMetaInboxVariant = (url) => normalizedPath(url)?.toLowerCase().replace(/\/+$/, '') === META_INBOX_PATH;
const refusal = (status, error) => new Response(JSON.stringify({ error }), { status, headers: HEADERS });

/**
 * Bound incoming writes before framework parsing. Preserve webhook bytes exactly.
 * A POST to the Meta inbox without a well-formed signature is refused before its body is read;
 * `refusedSignature` lets the Worker record it for the SEC-001 alert (N1).
 * A well-formed one is returned unread as `metaInbox`: the Worker gives it to the route before OpenNext, so the
 * route's own read is the only one. Another spelling of that path is refused, so no POST reaches the route by OpenNext.
 */
export async function limitRequestBody(request, timeoutMs = 10000) {
    const path = new URL(request.url).pathname;
    if (path === META_INBOX_PATH && request.method === 'POST' && !metaSignatureWellFormed(request.headers.get('x-hub-signature-256'))) {
        if (request.body) void request.body.cancel().catch(() => {});
        return { response: refusal(401, 'invalid_signature'), refusedSignature: true };
    }
    if (path === META_INBOX_PATH && request.method === 'POST') return { request, metaInbox: true };
    if (request.method === 'POST' && isMetaInboxVariant(request.url)) {
        if (request.body) void request.body.cancel().catch(() => {});
        return { response: refusal(404, 'not_found') };
    }
    if (!request.body) return { request };
    const proxyChunk = request.method === 'PATCH' && /^\/api\/v1\/cinema\/uploads\/[a-f0-9-]{36}\/transfer$/.test(path);
    const generationJson = request.method === 'POST' && ['/api/v1/generations', '/api/v1/mcp', '/api/v1/developer/generations'].includes(path);
    const maxBytes = proxyChunk ? 5 * 1024 * 1024 : path.startsWith('/api/webhook/') ? WEBHOOK_BODY_LIMIT : generationJson ? GENERATION_BODY_LIMIT : JSON_BODY_LIMIT;
    if (Number(request.headers.get('content-length')) > maxBytes) {
        void request.body.cancel().catch(() => {});
        return { response: refusal(413, 'body_too_large') };
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new DOMException('Timed out', 'AbortError')), timeoutMs);
    try {
        const bytes = await readBoundedBody(request.body, maxBytes, controller.signal);
        // Workers can expose an empty stream for GET/HEAD with Content-Length: 0.
        // The standard Request constructor rejects even an empty body on these methods.
        const body = (request.method === 'GET' || request.method === 'HEAD') && bytes.byteLength === 0
            ? undefined : bytes;
        // OpenNext route requests may come from a different Request implementation
        // than the Workers global. Copy fields rather than relying on its brand.
        return { request: new Request(request.url, {
            method: request.method,
            headers: request.headers,
            body,
            redirect: request.redirect,
            signal: request.signal,
            ...(request.cf ? { cf: request.cf } : {}),
        }) };
    } catch (err) {
        if (err?.status === 413) return { response: refusal(413, 'body_too_large') };
        if (err?.name === 'AbortError') return { response: refusal(408, 'body_timeout') };
        return { response: refusal(400, 'invalid_body') };
    } finally { clearTimeout(timer); }
}

/** Bodies at or under this size skip the in-flight budget, so normal deliveries never wait (N1-M). */
export const META_INBOX_SMALL_BODY = 1024 * 1024;
/** Per-isolate ceiling on large Meta bodies being read or processed at once. One isolate serves every route. */
export const META_INBOX_BUDGET_BYTES = 16 * 1024 * 1024;
/** A reservation ends by itself after this time. A disconnect can end an invocation without running its
 * `finally`; without this, two lost reservations would answer 503 until the isolate is replaced. */
export const META_INBOX_LEASE_MS = 10_000;

/** A per-isolate byte budget. reserve() returns a release function, or null when the budget is full. */
export function createByteBudget(limit, { leaseMs = META_INBOX_LEASE_MS, now = Date.now } = {}) {
    const held = new Set();
    const inFlight = () => {
        let sum = 0;
        for (const lease of held) { if (lease.until <= now()) held.delete(lease); else sum += lease.bytes; }
        return sum;
    };
    return {
        reserve(bytes) {
            if (inFlight() + bytes > limit) return null;
            const lease = { bytes, until: now() + leaseMs };
            held.add(lease);
            return () => { held.delete(lease); };
        },
        inFlight,
        limit,
    };
}
export const metaInboxBudget = createByteBudget(META_INBOX_BUDGET_BYTES);

/**
 * The only read of a Meta inbox POST (ADR-0400). `until` is the time (ms) by which the body must be complete.
 * - Declared over 1 MiB: the declared size is reserved before a byte is read and is also the read limit.
 * - No Content-Length: past 1 MiB the full cap is reserved and the rest goes into one cap-size buffer, so the
 *   body is never held twice.
 * Returns { response } or { bytes, release }. The caller calls release() when it no longer holds the bytes;
 * every refusal here has already released.
 */
export async function readMetaInboxBody(request, { until = Date.now() + 2000, budget = metaInboxBudget, maxBytes = META_INBOX_BODY_LIMIT } = {}) {
    let release = () => {};
    if (!request.body) return { bytes: new Uint8Array(), release };
    const unread = (status, error) => { void request.body.cancel().catch(() => {}); return { response: refusal(status, error) }; };
    const header = request.headers.get('content-length');
    const declared = header !== null && /^[0-9]{1,10}$/.test(header) ? Number(header) : null;
    if (declared !== null && declared > maxBytes) {
        console.error(JSON.stringify({ event: 'meta_inbox.too_large', declared }));
        return unread(413, 'body_too_large');
    }
    const reserve = (size) => { const r = budget.reserve(size); if (r) release = r; return Boolean(r); };
    let buffer = null;
    if (declared !== null && declared > META_INBOX_SMALL_BODY) {
        if (!reserve(declared)) {
            console.error(JSON.stringify({ event: 'meta_inbox.busy' }));
            return unread(503, 'inbox_busy');
        }
        buffer = new Uint8Array(declared);
    }
    const limit = declared ?? maxBytes;
    const reader = request.body.getReader();
    const refuse = (status, error) => { void reader.cancel().catch(() => {}); release(); return { response: refusal(status, error) }; };
    let timer;
    const timeout = new Promise((resolve) => { timer = setTimeout(() => resolve(null), Math.max(0, until - Date.now())); });
    let chunks = [];
    // While the body is read, a client that leaves ends the read: drop the bytes first, then the reservation.
    // After the read the bytes are in use, so only the caller's release or the lease ends the reservation.
    let gone = false;
    let onGone;
    const left = new Promise((resolve) => {
        onGone = () => { gone = true; buffer = null; chunks = []; release(); resolve(null); };
    });
    if (request.signal?.aborted) onGone();
    else request.signal?.addEventListener('abort', onGone, { once: true });
    let size = 0;
    try {
        for (;;) {
            const step = await Promise.race([reader.read(), timeout, left]);
            if (gone) return refuse(400, 'invalid_body');
            if (!step) return refuse(408, 'body_timeout');
            if (step.done) break;
            const end = size + step.value.byteLength;
            if (end > limit) {
                console.error(JSON.stringify({ event: 'meta_inbox.too_large', declared }));
                return refuse(413, 'body_too_large');
            }
            if (!buffer && end > META_INBOX_SMALL_BODY) {
                if (!reserve(maxBytes)) {
                    console.error(JSON.stringify({ event: 'meta_inbox.busy' }));
                    return refuse(503, 'inbox_busy');
                }
                buffer = new Uint8Array(maxBytes);
                let at = 0;
                for (const c of chunks) { buffer.set(c, at); at += c.byteLength; }
                chunks = [];
            }
            if (buffer) buffer.set(step.value, size); else chunks.push(step.value);
            size = end;
        }
    } catch { return refuse(400, 'invalid_body'); } finally { clearTimeout(timer); request.signal?.removeEventListener('abort', onGone); }
    if (!buffer) {
        buffer = new Uint8Array(size);
        let at = 0;
        for (const c of chunks) { buffer.set(c, at); at += c.byteLength; }
    }
    return { bytes: buffer.subarray(0, size), release };
}
