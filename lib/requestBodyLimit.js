import { readBoundedBody } from './boundedBody.js';

export const JSON_BODY_LIMIT = 64 * 1024;
export const GENERATION_BODY_LIMIT = 512 * 1024;
export const WEBHOOK_BODY_LIMIT = 1024 * 1024;
// Meta inbox batches hold up to 1,000 events; ADR-0400 sizes the worst case at about 13 MB.
export const META_INBOX_BODY_LIMIT = 16 * 1024 * 1024;
const HEADERS = {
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
const refusal = (status, error) => new Response(JSON.stringify({ error }), { status, headers: HEADERS });

/**
 * Bound incoming writes before framework parsing. Preserve webhook bytes exactly.
 * A POST to the Meta inbox without a well-formed signature is refused before its body is read;
 * `refusedSignature` lets the Worker record it for the SEC-001 alert (N1).
 */
export async function limitRequestBody(request, timeoutMs = 10000) {
    const path = new URL(request.url).pathname;
    if (path === META_INBOX_PATH && request.method === 'POST' && !metaSignatureWellFormed(request.headers.get('x-hub-signature-256'))) {
        if (request.body) void request.body.cancel().catch(() => {});
        return { response: refusal(401, 'invalid_signature'), refusedSignature: true };
    }
    if (!request.body) return { request };
    const proxyChunk = request.method === 'PATCH' && /^\/api\/v1\/cinema\/uploads\/[a-f0-9-]{36}\/transfer$/.test(path);
    const generationJson = request.method === 'POST' && ['/api/v1/generations', '/api/v1/mcp', '/api/v1/developer/generations'].includes(path);
    const maxBytes = proxyChunk ? 5 * 1024 * 1024 : path === META_INBOX_PATH && request.method === 'POST' ? META_INBOX_BODY_LIMIT : path.startsWith('/api/webhook/') ? WEBHOOK_BODY_LIMIT : generationJson ? GENERATION_BODY_LIMIT : JSON_BODY_LIMIT;
    if (Number(request.headers.get('content-length')) > maxBytes) {
        void request.body.cancel().catch(() => {});
        return { response: refusal(413, 'body_too_large') };
    }
    // N1: the Meta inbox route reads and bounds its own body (readMetaInboxBody below). The Worker passes a
    // POST stream through unread so 16 MiB is held once per delivery. Other methods get the 1 MiB read (N1-e1).
    if (path === META_INBOX_PATH && request.method === 'POST') return { request };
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
/** Per-isolate ceiling on Meta body bytes being read or processed at once (N1-M). One isolate serves every route. */
export const META_INBOX_BUDGET_BYTES = 40 * 1024 * 1024;

/** A per-isolate byte budget. reserve() returns a release function, or null when the budget is full. */
export function createByteBudget(limit) {
    let inFlight = 0;
    return {
        reserve(bytes) {
            if (inFlight + bytes > limit) return null;
            inFlight += bytes;
            let held = true;
            return () => { if (held) { held = false; inFlight -= bytes; } };
        },
        inFlight: () => inFlight,
        limit,
    };
}
export const metaInboxBudget = createByteBudget(META_INBOX_BUDGET_BYTES);

/** Fill one buffer of `size` bytes; more than `size` is 413. Returns the filled part. */
async function readInto(body, size, signal) {
    const reader = body.getReader();
    let abort;
    const aborted = new Promise((_, reject) => {
        abort = () => reject(signal.reason || new DOMException('Aborted', 'AbortError'));
        if (signal.aborted) abort(); else signal.addEventListener('abort', abort, { once: true });
    });
    const bytes = new Uint8Array(size);
    let offset = 0;
    try {
        while (true) {
            const { done, value } = await Promise.race([reader.read(), aborted]);
            if (done) break;
            if (offset + value.byteLength > size) throw Object.assign(new Error('body_too_large'), { status: 413 });
            bytes.set(value, offset); offset += value.byteLength;
        }
        return offset === size ? bytes : bytes.subarray(0, offset);
    } catch (err) {
        void reader.cancel(err).catch(() => {});
        throw err;
    } finally {
        signal.removeEventListener('abort', abort);
        reader.releaseLock();
    }
}

/**
 * The Meta inbox route's only body read (N1-d, N1-M). Reserves min(Content-Length, cap), or the full cap when
 * the length is missing, before reading; answers 503 inbox_busy unread when the isolate budget is full.
 * A declared length is also the read limit, so a small declaration cannot carry a large body.
 * Returns { response } or { bytes, release }. The caller calls release() when it no longer holds the bytes;
 * every refusal here has already released.
 */
export async function readMetaInboxBody(request, { timeoutMs = 10000, budget = metaInboxBudget, maxBytes = META_INBOX_BODY_LIMIT } = {}) {
    const noop = () => {};
    if (!request.body) return { bytes: new Uint8Array(), release: noop };
    const header = request.headers.get('content-length');
    const declared = header !== null && /^[0-9]{1,10}$/.test(header) ? Number(header) : null;
    if (declared !== null && declared > maxBytes) {
        void request.body.cancel().catch(() => {});
        return { response: refusal(413, 'body_too_large') };
    }
    const size = declared ?? maxBytes;
    let release = noop;
    if (size > META_INBOX_SMALL_BODY) {
        const held = budget.reserve(size);
        if (!held) {
            void request.body.cancel().catch(() => {});
            return { response: refusal(503, 'inbox_busy') };
        }
        release = held;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new DOMException('Timed out', 'AbortError')), timeoutMs);
    try {
        const bytes = await readInto(request.body, size, controller.signal);
        return { bytes, release };
    } catch (err) {
        release();
        if (err?.status === 413) return { response: refusal(413, 'body_too_large') };
        if (err?.name === 'AbortError') return { response: refusal(408, 'body_timeout') };
        return { response: refusal(400, 'invalid_body') };
    } finally { clearTimeout(timer); }
}
