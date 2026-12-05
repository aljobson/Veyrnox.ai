import { normaliseScribeResult, parseSmartCutAnalysis } from '../app/veyrnox/_lib/smartCutAnalysis.js';
import { verifySpeechCorrelation } from './speechCutCorrelation.js';
// speech_analysis_complete (0451/0455) rejects any top-level key outside this list, and timingQuality (added in #2454) is
// not on it, so every completed analysis settled as analysis_invalid. It is derived from the provider whenever an
// analysis is read back through parseSmartCutAnalysis, so it is not stored.
const STORED_ANALYSIS_KEYS = ['version', 'assetId', 'duration', 'provider', 'transcript', 'language', 'chunks'];
const storedAnalysis = (analysis) => Object.fromEntries(STORED_ANALYSIS_KEYS.map((key) => [key, analysis[key]]));
/** Signature is already verified by the parent fal handler. Never persist the event body. */
export async function speechAnalysisWebhook({ req, known, event, requestId, byteSize, cfg, rpcCall, fetchCall, secret }) {
    const query = new URL(req.url).searchParams;
    const hasToken = query.has('speech_token');
    if (!hasToken && known?.inputs?.kind !== 'speech_analysis') return null;
    const json = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
    const jobId = hasToken ? query.get('job_id') : known.id;
    if (hasToken && (!await verifySpeechCorrelation(jobId, query.get('speech_token'), secret) || (known && known.id !== jobId))) return json({ error: 'invalid_correlation' }, 401);
    if (!/^[A-Za-z0-9._-]{1,128}$/.test(requestId || '')) return json({ error: 'invalid_request_id' }, 400);
    const headers = { apikey: cfg.serviceRoleKey, Authorization: `Bearer ${cfg.serviceRoleKey}`, 'Content-Type': 'application/json' };
    const call = (name, args) => rpcCall(name, args, cfg);
    const unavailable = code => {
        console.error('[speech-webhook]', code, jobId);
        return json({ error: code }, 503);
    };
    try {
        const context = await call('speech_analysis_callback', { p_job_id: jobId, p_provider_request_id: requestId });
        if (!context?.ok) return unavailable('callback_unavailable');
        const status = ['OK', 'SUCCESS', 'completed'].includes(event.status) && !event.error ? 'completed'
            : ['ERROR', 'failed'].includes(event.status) || event.error ? 'failed' : 'pending';
        if (status === 'pending') return json({ ok: true });
        // The stored event keeps only status and size, so a provider refusal left no reason anywhere. Log which field fell
        // over and fal's error type (e.g. audio_url:file_download_error): short slugs only, never fal's message text,
        // which could echo a signed address or speech. See the "no provider payload in logs" test.
        if (status === 'failed') {
            const slug = (value) => typeof value === 'string' && /^[a-z0-9_.-]{1,40}$/i.test(value) ? value : null;
            const items = Array.isArray(event.payload?.detail) ? event.payload.detail : Array.isArray(event.detail) ? event.detail : [];
            const reasons = items.slice(0, 3).map((item) => [slug(Array.isArray(item?.loc) ? item.loc[item.loc.length - 1] : null), slug(item?.type)].filter(Boolean).join(':')).filter(Boolean);
            console.error('[speech-webhook] provider failure', jobId, reasons.join(',') || 'no_detail');
        }
        const url = new URL('/rest/v1/webhook_events', cfg.supabaseUrl);
        url.searchParams.set('on_conflict', 'source,external_id');
        const insert = await fetchCall(url, { method: 'POST', headers: { ...headers, Prefer: 'return=representation,resolution=ignore-duplicates' },
            body: JSON.stringify({ source: 'fal', external_id: requestId, payload: { request_id: requestId, status, byte_size: byteSize } }) });
        if (!insert.ok) return unavailable('callback_unavailable');
        const rows = await insert.json();
        const filter = `/rest/v1/webhook_events?source=eq.fal&external_id=eq.${encodeURIComponent(requestId)}`;
        if (Array.isArray(rows) && !rows.length) {
            const previous = await fetchCall(new URL(`${filter}&select=processed_at`, cfg.supabaseUrl), { headers });
            if (!previous.ok) return unavailable('callback_unavailable');
            const records = await previous.json();
            if (records?.[0]?.processed_at) return json({ ok: true, duplicate: true });
        }
        if (!context.closed) {
            let parsed;
            if (status === 'completed') {
                const normalized = normaliseScribeResult({ assetId: context.assetId, duration: Number(context.duration), result: event.payload || event.output });
                parsed = normalized.ok ? parseSmartCutAnalysis(normalized.analysis, { assetId: context.assetId, duration: Number(context.duration) }) : normalized;
            }
            // A completed result we refuse settles as analysis_invalid and kept no reason. Log only the typed slug
            // (never fal's text or the transcript) so the next production run says which check fell.
            if (status === 'completed' && !parsed?.ok) console.error('[speech-webhook] result rejected', jobId, /^[a-z0-9_]{1,40}$/.test(parsed?.error || '') ? parsed.error : 'unknown');
            const result = parsed?.ok
                ? await call('speech_analysis_complete', { p_job_id: jobId, p_analysis: storedAnalysis(parsed.analysis) })
                : await call('speech_analysis_fail', { p_job_id: jobId, p_code: status === 'failed' ? 'provider_failed' : parsed?.error === 'analysis_no_speech' ? 'analysis_no_speech' : 'analysis_invalid' });
            if (result?.ok !== true) return unavailable('settlement_unavailable');
        }
        const marked = await fetchCall(new URL(filter, cfg.supabaseUrl), { method: 'PATCH', headers, body: JSON.stringify({ processed_at: new Date().toISOString() }) });
        return marked.ok ? json({ ok: true }) : unavailable('callback_unavailable');
    } catch { return unavailable('callback_unavailable'); }
}
