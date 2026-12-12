/**
 * Worker-edge refusals of Meta inbox posts with a missing or malformed signature (ADR-0400, N1-e).
 * worker.js calls noteMetaEdgeRefusal after limitRequestBody returns refusedSignature, then answers the 401.
 *
 * - Every refusal writes one log line, `meta_inbox.refused`, with a fixed code and nothing from the request
 *   (no header value, address, path variant or body). Alert A7 counts these lines.
 * - At most one delivery row per isolate per ROW_EVERY_MS, so SEC-001 (5 in 15 min) still sees a slow
 *   trickle while a flood does not become a flood of database writes. The row is handed to ctx.waitUntil and
 *   never awaited; a database failure is swallowed and cannot change the 401.
 */
import { recordDelivery } from '../webhookDelivery.js';

export const ROW_EVERY_MS = 10_000;

export function createEdgeRefusalNote({ now = Date.now, record = recordDelivery, log = (...a) => console.error(...a) } = {}) {
    let lastRow = -Infinity;
    return function noteMetaEdgeRefusal({ ctx, env }) {
        log(JSON.stringify({ event: 'meta_inbox.refused', code: 'signature_format' }));
        if (env?.WEBHOOK_DELIVERY_LOG_ENABLED !== 'true' || typeof ctx?.waitUntil !== 'function') return;
        const at = now();
        if (at - lastRow < ROW_EVERY_MS) return;
        lastRow = at;
        try {
            const cfg = { supabaseUrl: env.SUPABASE_URL, serviceRoleKey: env.SUPABASE_SERVICE_ROLE_KEY };
            ctx.waitUntil(Promise.resolve()
                .then(() => record({ source: 'meta-inbox', outcome: 'rejected_signature', status: 401, error: 'invalid_signature' }, cfg))
                .catch(() => {}));
        } catch { /* a failing waitUntil must not change the answer */ }
    };
}

/** One per isolate. */
export const noteMetaEdgeRefusal = createEdgeRefusalNote();
