import { checkOpeningResponse } from './bestCutOpening';
import { uploadMessage } from './uploads';
import { ApiError, type ApiClient } from './api';
import { getCacheUser, subscribeCacheUser } from './appCache';
import { sendKeyFor, type PendingSend } from './chat';
import { requireOnline, OfflineError, OFFLINE_PAID_MESSAGE } from './network';
import { t } from './i18n';
import { parseSmartCutAnalysis, type SpeechAnalysis } from './speechCut';
export const SPEECH_PATH = '/api/v1/editor/speech-analyses';
export const SPEECH_START_TIMEOUT_MS = 45_000;
export const SPEECH_POLL_TIMEOUT_MS = 180_000;
export type SpeechQuote = { credits: number; max_seconds: number; billing_block_seconds?: number; languages: string[]; source_types?: string[] };
export type SpeechOutcome = { id: string; status: 'queued' | 'completed' | 'failed'; progress?: 'queued' | 'transcribing'; analysis?: SpeechAnalysis; refunded?: boolean; speech?: boolean; credits?: number; requested_language?: string };
// Memory only. appCache's identity subscription invalidates results, keys and active requests together.
const results = new Map<string, SpeechOutcome>(), keys = new Map<string, PendingSend>(), active = new Set<AbortController>();
subscribeCacheUser(() => { results.clear(); keys.clear(); for (const controller of active) controller.abort(); active.clear(); });
const scope = (account: string, job: string) => `${account}:${job}`;
export function speechKeyFor(account: string, source: string, duration: number, make: () => string, language = 'auto'): string {
    const id = scope(account, `${source}:language=${language}`), previous = keys.get(id) || null;
    const pending = sendKeyFor(previous, source, { thinking: false, web: false }, make, String(duration));
    keys.set(id, pending); return pending.key;
}
export function forgetSpeechKey(account: string, source: string, language = 'auto') { keys.delete(scope(account, `${source}:language=${language}`)); }
export async function fetchSpeechQuote(api: ApiClient, signal?: AbortSignal, bestCut = false): Promise<SpeechQuote | null> {
    try {
        const result = await api.request<SpeechQuote>(`${SPEECH_PATH}/quote${bestCut ? '?capability=best-cut' : ''}`, { signal });
        if (bestCut && (result.max_seconds !== 600 || result.billing_block_seconds !== 60)) return null;
        if (!Number.isSafeInteger(result.credits) || result.credits < 1 || result.max_seconds !== 60 && !bestCut
            || !Array.isArray(result.languages)) throw new ApiError(200, 'bad_response');
        return result;
    } catch (error) { if (error instanceof ApiError && error.status === 501) return null; throw error; }
}
function outcome(value: SpeechOutcome): SpeechOutcome {
    if (!value || !['queued', 'completed', 'failed'].includes(value.status)) throw new ApiError(200, 'bad_response');
    if (value.status === 'completed' && value.speech === false) return value;
    if (value.status === 'completed') {
        const parsed = parseSmartCutAnalysis(value.analysis); if (!parsed.ok) throw new ApiError(200, 'bad_response');
        if (value.analysis) checkOpeningResponse(value.analysis, parsed.analysis);
        return { ...value, analysis: parsed.analysis };
    }
    return value;
}
export async function recoverSpeech(api: ApiClient, key: string, account: string, signal?: AbortSignal) {
    return outcome(await api.request<SpeechOutcome>(`${SPEECH_PATH}/by-key/${encodeURIComponent(key)}`, { signal }, { owner: account }));
}
export async function startSpeech(api: ApiClient, input: { account: string; jobId?: string; source?: { type: 'job'; jobId: string } | { type: 'upload'; key: string }; bestCut?: boolean; cacheOnly?: boolean; language?: string; duration: number; key: string; credits: number }, signal?: AbortSignal) {
    requireOnline();
    try {
        return outcome(await api.request<SpeechOutcome>(SPEECH_PATH, { method: 'POST', signal, headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ source: input.source || { type: 'job', jobId: input.jobId }, duration: input.duration, idempotencyKey: input.key, expectedCredits: input.credits, ...(input.bestCut ? { accepts_no_speech: true, cacheOnly: input.cacheOnly === true } : {}), ...(input.language && input.language !== 'auto' ? { language: input.language } : {}) }) }, { owner: input.account, ...(input.bestCut ? { timeoutMs: SPEECH_START_TIMEOUT_MS } : {}) }));
    } catch (error) {
        if (signal?.aborted) throw error;
        if (error instanceof ApiError && (error.body.refunded === true || (error.status > 0 && error.status < 500 && error.code !== 'bad_response'))) throw error;
        // True transport uncertainty (network drop/timeout status 0, bad_response, or unstructured gateway 502/504
        // whose code is 'unknown') keeps outcome_pending recovery. An explicit structured server JSON 5xx (such as
        // 503 request_unavailable) still checks by-key once so any committed job recovers, but if the server confirms
        // 404 request_not_found it fails fast with the real error instead of looping 3+ minutes at 0%.
        const structuredServerError = error instanceof ApiError
            && error.status >= 500
            && error.code !== 'unknown'
            && error.code !== 'bad_response'
            && error.code !== 'network'
            && error.code !== 'outcome_pending';
        try {
            return await recoverSpeech(api, input.key, input.account, signal);
        } catch (recoveryError) {
            if (structuredServerError && recoveryError instanceof ApiError && recoveryError.code === 'request_not_found') {
                throw error;
            }
            throw new ApiError(503, 'outcome_pending');
        }
    }
}
export async function pollSpeech(api: ApiClient, key: string, account: string, signal: AbortSignal, progress: (value: 'queued' | 'transcribing' | 'retrying') => void,
    options: { retryMissing?: boolean; control?: { wake?: () => void } } = {}): Promise<SpeechOutcome> {
    const controller = new AbortController(), combined = AbortSignal.any([signal, controller.signal]);
    active.add(controller);
    let timer: ReturnType<typeof setTimeout>;
    const stopped = new Promise<never>((_, reject) => {
        timer = setTimeout(() => { reject(new ApiError(408, 'poll_timeout')); controller.abort(); }, SPEECH_POLL_TIMEOUT_MS);
    });
    const abort = new Promise<never>((_, reject) => combined.addEventListener('abort', () => reject(new ApiError(0, 'cancelled')), { once: true }));
    void abort.catch(() => {}); // Account changes may stop before the first awaited iteration.
    // A manual check can only shorten the sleep before the next owner-only GET.
    // Never overlap reads or reset the deadline.
    const pause = async (ms: number) => {
        let timerId: ReturnType<typeof setTimeout> | undefined;
        const wait = new Promise<void>(resolve => {
            timerId = setTimeout(resolve, ms);
            if (options.control) options.control.wake = resolve;
        });
        try { await Promise.race([wait, stopped, abort]); }
        finally {
            clearTimeout(timerId);
            if (options.control) delete options.control.wake;
        }
    };
    try {
        let delay = 1000;
        while (!combined.aborted && getCacheUser() === account) {
            let value: SpeechOutcome;
            try {
                value = await Promise.race([recoverSpeech(api, key, account, combined), stopped, abort]);
            } catch (error) {
                // The deadline aborts only this internal read controller. Preserve the timeout
                // before interpreting external/account aborts as an explicit cancellation.
                if (error instanceof ApiError && error.code === 'poll_timeout') throw error;
                if (combined.aborted || getCacheUser() !== account) throw new ApiError(0, 'cancelled');
                // Only retry the free owner-only status read. The paid POST is never repeated.
                const retryable = error instanceof ApiError
                    && (error.status === 0 || error.status >= 500 || (options.retryMissing === true && error.code === 'request_not_found'));
                if (!retryable) throw error;
                progress('retrying');
                await pause(delay);
                delay = Math.min(10000, delay * 1.6);
                continue;
            }
            // Never serve memory as an ownership/retention check; every preview follows a fresh owner-only read.
            results.set(scope(account, value.id), value);
            if (results.size > 50) results.delete(results.keys().next().value!);
            if (value.status !== 'queued') return value;
            progress(value.progress === 'transcribing' ? 'transcribing' : 'queued');
            await pause(delay);
            delay = Math.min(10000, delay * 1.6);
        }
        throw new ApiError(0, 'cancelled');
    } finally { clearTimeout(timer!); active.delete(controller); controller.abort(); }
}
const num = (value: unknown): string => typeof value === 'number' && Number.isFinite(value) ? String(value) : '?';
/** The refusal names its real reason; the generic text is only for a timeline the editor itself rejects. */
function sourceMessage(error: ApiError): string | null {
    if (error.code === 'source_too_large') return t('editorSpeech.sourceTooLarge', { size: num(error.body.size_mb), max: num(error.body.max_mb ?? 100) });
    if (error.code === 'source_bitrate_too_high') return t('editorSpeech.sourceDense', { size: num(error.body.size_mb), seconds: num(error.body.seconds) });
    if (error.code === 'source_no_audio') return t('editorSpeech.sourceNoAudio');
    if (error.code === 'source_unreadable') {
        const key = ({ fragmented: 'editorSpeech.sourceFragmented', no_hash: 'editorSpeech.sourceNoHash', unsupported_type: 'editorSpeech.sourceBadType' } as Record<string, string>)[String(error.body.reason)];
        return t(key || 'editorSpeech.sourceUnreadable');
    }
    return null;
}
export function speechMessage(error: unknown): string {
    if (error instanceof OfflineError) return OFFLINE_PAID_MESSAGE;
    const code = error instanceof ApiError ? error.code : '';
    const specific = error instanceof ApiError ? sourceMessage(error) : null; if (specific) return specific;
    if (/^upload_|^(too_many_pending_uploads|insufficient_credits)$/.test(code)) return uploadMessage(error);
    const messages: Record<string, string> = { source_too_long: 'editorSpeech.tooLong', source_unsupported: 'editorSpeech.sourceRejected', duration_mismatch: 'editorSpeech.durationChanged',
        result_expired: 'editorAi.expired', poll_timeout: 'editorSpeech.timeout', outcome_pending: 'editorSpeech.timeout', price_changed: 'editorSpeech.priceChanged', speech_cut_unavailable: 'editorSpeech.unavailable', provider_admission_paused: 'editorSpeech.unavailable',
        account_frozen: 'accountDeletion.youraccountisfrozenContactsupportto', insufficient_balance: 'editorAi.balance', subscription_required: 'editorAi.subscription',
        speech_gate_cooldown: 'bestCut.cooldown', source_not_admitted: 'editorSpeech.unavailable', consent_declined: 'editorAi.consent', rate_limited: 'editorAi.rateLimited', idempotency_conflict: 'editorAi.conflict', invalid_language: 'app.smartCut.error.languageOverrideInvalid' };
    return t(messages[code] || 'editorSpeech.failed');
}
