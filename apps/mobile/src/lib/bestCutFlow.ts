import { ApiError, type ApiClient } from './api';
import { getCacheUser } from './appCache';
import { aiConsent } from './aiConsentStore';
import { bestCutSpeechGate } from './bestCutSpeechGate';
import type { SpeechAnalysis } from './speechCut';
import { pollSpeech, recoverSpeech, forgetSpeechKey, speechKeyFor, startSpeech, SPEECH_PATH, type SpeechQuote, type SpeechOutcome } from './speechAnalysis';
import { uploadSource, putFromDisk } from './uploads';
import type { Media } from './nativeEditorModel';
import type { DeviceFile } from './editorDeviceMedia';
import { BEST_CUT_SOURCE_MAX_SECONDS, type BestCutInput } from './bestCutPlan';
export type BestCutSource = { type: 'job'; jobId: string } | { type: 'upload'; key: string };
export type BestCutClip = { media: Media; duration: number; file?: DeviceFile; source?: BestCutSource };
export type BestCutPhase = 'ready' | 'uploading' | 'preflight' | 'transcribing' | 'no-speech' | 'complete';
export type BestCutPrice = { cached: boolean; credits: number; free?: boolean; paidCredits?: number };
export const BEST_CUT_MAX_SECONDS = BEST_CUT_SOURCE_MAX_SECONDS;
const TIMELINE_FPS = 30;
const MIB = 1024 * 1024, BEST_CUT_MAX_MB = 100;
const SPEECH_SOURCE_MAX_BYTES_PER_SECOND = 8 * 1024 * 1024;
type SpeechStage = 'queued' | 'transcribing' | 'retrying';
export type BestCutProgress = { stage?: SpeechStage; checkStatus?: () => void; phase: BestCutPhase; index: number; fraction: number; refunded: number; prices?: BestCutPrice[] };

/**
 * Server upload sniffing allows `declared === 'video/mp4'` for both MP4 (`isom`/`mp42`)
 * and QuickTime (`qt  `) containers, whereas `declared === 'video/quicktime'` rejects
 * `.mov` files carrying MP4-family `ftyp` brands. Normalizing QuickTime/MP4 video uploads
 * to `video/mp4` keeps real iPhone Camera Roll `.mov` clips accepted cleanly.
 */
export function speechUploadContentType(type: string | null | undefined): string {
    const normalized = String(type || '').split(';')[0].trim().toLowerCase();
    if (normalized === 'video/quicktime' || normalized === 'video/x-quicktime' || normalized === 'video/x-m4v' || normalized === 'video/m4v' || normalized === 'video/mp4') {
        return 'video/mp4';
    }
    return normalized || 'video/mp4';
}

export function bestCutProgressFraction(clipCount: number, index: number, phase: BestCutPhase, subFraction = 0, pollStep = 0): number {
    const count = Math.max(1, clipCount);
    const clampedIndex = Math.max(0, Math.min(count - 1, index));
    if (phase === 'ready') return 0;
    if (phase === 'complete' || phase === 'no-speech') return 1;
    if (phase === 'uploading') {
        const sub = Number.isFinite(subFraction) ? Math.max(0, Math.min(1, subFraction)) : 0;
        return 0.02 + ((clampedIndex + sub) / count) * 0.28;
    }
    if (phase === 'preflight') {
        return 0.30 + ((clampedIndex + 0.12) / count) * 0.06;
    }
    // Transcribing advances across clips and poll ticks asymptotically without hitting 100% prematurely.
    const slotStart = 0.36 + (clampedIndex / count) * 0.58;
    const slotSpan = (0.58 / count) * 0.92;
    const creep = pollStep <= 0 ? 0.08 : Math.min(0.92, 0.08 + (1 - Math.exp(-pollStep * 0.22)) * 0.84);
    return Math.min(0.95, slotStart + slotSpan * creep);
}

/** The server may measure a clip a few frames longer than the phone can play. A cut that used them would not compile. */
export function fitToClip(analysis: SpeechAnalysis, frames: number | undefined): SpeechAnalysis {
    if (!frames || Math.floor(analysis.duration * TIMELINE_FPS) <= frames) return analysis;
    const duration = (frames + .5) / TIMELINE_FPS;
    return { ...analysis, duration, chunks: analysis.chunks.filter(word => word.start < duration).map(word => ({ ...word, end: Math.min(word.end, duration) })) };
}
/** The refusal the server gives a file over its upload limit, known before anything is uploaded. Library clips are never uploaded. */
export function bestCutSizeProblem(size: number | null | undefined): ApiError | null {
    return size && size > BEST_CUT_MAX_MB * MIB ? new ApiError(400, 'source_too_large', { size_mb: Math.round(size / MIB * 10) / 10, max_mb: BEST_CUT_MAX_MB }) : null;
}
export const bestCutOversized = (clips: readonly BestCutClip[]) => clips.find(clip => !clip.source && bestCutSizeProblem(clip.file?.size));
/** What the server charges for: every started minute of each clip (one per clip when the quote has no minute rate). */
export function bestCutBlocks(quote: SpeechQuote, clips: readonly { duration: number }[]) {
    const seconds = quote.billing_block_seconds;
    return clips.reduce((n, clip) => n + (seconds ? Math.max(1, Math.ceil(clip.duration / seconds)) : 1), 0);
}
export function bestCutPrice(quote: SpeechQuote, count: number, balance: number, prices?: BestCutPrice[]) {
    const total = prices ? prices.reduce((n, p) => n + p.credits, 0) : quote.credits * count;
    return { total, remaining: balance - total, maximum: !prices };
}
/** One instance per sheet/account. Keeps localMediaId -> upload -> receipt -> analysis across retries. */
export function createBestCutFlow(api: ApiClient, account: string, makeKey: () => string) {
    const identities = new Map<string, { source: BestCutSource; key?: string; outcome?: SpeechOutcome; paid?: number }>();
    const sources = new Map<string, BestCutSource>();
    const refunds = new Map<string, number>();
    const live = (signal: AbortSignal) => { if (signal.aborted || getCacheUser() !== account) throw new ApiError(0, 'cancelled'); };
    async function run(clips: BestCutClip[], quote: SpeechQuote, signal: AbortSignal, report: (value: BestCutProgress) => void, language = 'auto', askConsent?: () => Promise<boolean>): Promise<{ inputs: BestCutInput[]; silent: string[]; refunded: number }> {
        if (!clips.length || clips.length > 10 || clips.some(c => c.duration < .5 || c.duration > BEST_CUT_MAX_SECONDS)
            || clips.reduce((total, clip) => total + clip.duration, 0) > BEST_CUT_MAX_SECONDS) throw new ApiError(400, 'source_too_long');
        const oversized = bestCutOversized(clips);
        if (oversized) throw bestCutSizeProblem(oversized.file?.size)!;
        live(signal); await aiConsent.ensure(SPEECH_PATH, 'POST', askConsent); live(signal);
        const control: { wake?: () => void } = {};
        const checkStatus = () => control.wake?.();
        let highest = 0;
        const notify = (phase: BestCutPhase, index = 0, fraction = 0, prices?: BestCutPrice[], stage?: SpeechStage) => {
            const bounded = phase === 'ready' ? 0 : Math.max(highest, Math.max(0, Math.min(1, fraction)));
            highest = phase === 'ready' ? 0 : bounded;
            report({ phase, stage, checkStatus: stage ? checkStatus : undefined, index, fraction: bounded, prices, refunded: [...refunds.values()].reduce((a, b) => a + b, 0) });
        };
        const prices: BestCutPrice[] = [];
        const inputs: BestCutInput[] = [], silent: string[] = [];
        // Uploads are cheap and never billed, so they finish first: a failed upload can never come after a clip was charged.
        for (const [index, clip] of clips.entries()) {
            const id = language === 'auto' ? clip.media.id : `${clip.media.id}:language=${language}`;
            live(signal); if (identities.has(id)) continue;
            let source = clip.source || sources.get(clip.media.id);
            if (!source) {
                if (!clip.file) throw new ApiError(400, 'source_unsupported');
                // The default gate never claims local speech recognition happened.
                await bestCutSpeechGate().check(clip.file.file); live(signal);
                notify('uploading', index, bestCutProgressFraction(clips.length, index, 'uploading', 0));
                const key = await uploadSource(
                    api,
                    { uri: clip.file.file, size: clip.file.size },
                    speechUploadContentType(clip.file.type),
                    f => notify('uploading', index, bestCutProgressFraction(clips.length, index, 'uploading', f)),
                    signal,
                    putFromDisk,
                );
                live(signal); source = { type: 'upload', key };
            }
            sources.set(clip.media.id, source); identities.set(id, { source });
        }
        const quotes = new Map<string, BestCutPrice | 'no-sound'>();
        const quoteClip = async (clip: BestCutClip, index: number, source: BestCutSource): Promise<BestCutPrice | 'no-sound'> => {
            notify('preflight', index, bestCutProgressFraction(clips.length, index, 'preflight'), prices.length ? prices : undefined);
            let response: { clips: BestCutPrice[] };
            try {
                response = await api.request<{ clips: BestCutPrice[] }>(`${SPEECH_PATH}/preflight`, {
                    method: 'POST', signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sources: [source], durations: [clip.duration], ...(language === 'auto' ? {} : { language }) }),
                }, { owner: account, timeoutMs: 90000 });
            } catch (error) {
                if (!(error instanceof ApiError)) throw error;
                // No sound track means nobody speaks: the clip is kept like any other clip without speech.
                if (error.code === 'source_no_audio') { live(signal); return 'no-sound'; }
                if (error.code === 'source_unsupported' && clip.file && clip.duration > 0
                    && clip.file.size > clip.duration * SPEECH_SOURCE_MAX_BYTES_PER_SECOND) {
                    throw new ApiError(400, 'source_bitrate_too_high', {
                        size_mb: Math.round(clip.file.size / 104857.6) / 10,
                        seconds: Math.round(clip.duration * 10) / 10,
                        clip: clip.media.name,
                    });
                }
                // A Library video that was deleted since it was put on the timeline.
                if (error.code === 'not_found' && source.type === 'job') throw new ApiError(400, 'source_unsupported', { clip: clip.media.name });
                if (/^source_|^duration_mismatch$/.test(error.code)) throw new ApiError(error.status, error.code, { ...error.body, clip: clip.media.name });
                throw error;
            }
            live(signal);
            if (!Array.isArray(response.clips) || response.clips.length !== 1) throw new ApiError(200, 'bad_response');
            return response.clips[0];
        };
        // Every clip is checked before the first charge: one that cannot be used is named while the run is still free.
        for (const [index, clip] of clips.entries()) {
            const id = language === 'auto' ? clip.media.id : `${clip.media.id}:language=${language}`, identity = identities.get(id)!;
            if (!identity.key) { live(signal); quotes.set(id, await quoteClip(clip, index, identity.source)); }
        }
        // Then one clip at a time: analyse it before the next clip starts.
        for (const [index, clip] of clips.entries()) {
            const id = language === 'auto' ? clip.media.id : `${clip.media.id}:language=${language}`;
            live(signal);
            const identity = identities.get(id)!;
            let price: BestCutPrice | undefined;
            let pollTicks = 0;
            const reportTranscribing = (stage: SpeechStage) => {
                pollTicks += 1;
                notify('transcribing', index, bestCutProgressFraction(clips.length, index, 'transcribing', 0, pollTicks), prices, stage);
            };
            if (identity.key) {
                try {
                    let recovered = await recoverSpeech(api, identity.key, account, signal);
                    if (recovered.status === 'queued') recovered = await pollSpeech(api, identity.key, account, signal, reportTranscribing, { control });
                    live(signal); identity.outcome = recovered;
                    // Shown price is what THIS tap still charges: an attempt already started was charged (and deducted from the live balance) earlier.
                    price = { cached: true, credits: 0 };
                } catch (error) {
                    if (!(error instanceof ApiError) || error.code !== 'request_not_found') throw error;
                }
            }
            if (!price) {
                const quoted = quotes.get(id) ?? await quoteClip(clip, index, identity.source);
                if (quoted === 'no-sound') { silent.push(clip.media.id); prices.push({ cached: false, credits: 0 }); continue; }
                // Preflights are intentionally non-reserving. If several uncached clips
                // all observe the same first-free entitlement, only the first consumes it;
                // the remainder use the paid fallback returned in the same quote.
                price = quoted.free && prices.some(p => p.free) ? { cached: false, credits: quoted.paidCredits ?? -1 } : quoted;
            }
            if (typeof price.cached !== 'boolean' || (price.free !== undefined && typeof price.free !== 'boolean')
                || (price.paidCredits !== undefined && (!Number.isSafeInteger(price.paidCredits) || price.paidCredits < 1))
                || !Number.isSafeInteger(price.credits) || price.credits < 0 || ((price.cached || price.free) && price.credits !== 0)) throw new ApiError(200, 'bad_response');
            prices.push(price);
            // The server probes the uploaded media and owns the final duration and
            // price. Binding each start to its returned preflight credits avoids a
            // false price change at billing boundaries (for example 60.1 seconds
            // reported by the device but 59.9 seconds measured by the server).
            identity.key ||= speechKeyFor(account, `best-cut:${clip.media.id}`, clip.duration, makeKey, language);
            notify('transcribing', index, bestCutProgressFraction(clips.length, index, 'transcribing', 0, 0), prices);
            let result = identity.outcome;
            try {
                if (!result) {
                    try {
                        result = await startSpeech(api, { account, source: identity.source, duration: clip.duration, key: identity.key, credits: price.credits, cacheOnly: price.cached, bestCut: true, language }, signal);
                    } catch (error) {
                        if (!(error instanceof ApiError) || error.code !== 'outcome_pending') throw error;
                        // The paid POST may time out while the server is still admitting a large upload. Keep checking the
                        // same idempotency key, including the brief not-found window, instead of sending the user back to retry.
                        result = await pollSpeech(api, identity.key, account, signal, reportTranscribing, { retryMissing: true, control });
                    }
                    identity.paid ??= result.credits ?? price.credits;
                    if (result.status === 'queued') result = await pollSpeech(api, identity.key, account, signal, reportTranscribing, { control });
                    live(signal); identity.outcome = result;
                }
                if (result.credits !== undefined) identity.paid = result.credits;
                if (result.refunded) refunds.set(id, identity.paid ?? price.credits);
                if (result.status === 'failed') throw new ApiError(409, 'request_failed_refunded', { refunded: result.refunded });
                if (result.speech === false) silent.push(clip.media.id);
                else if (result.analysis) {
                    const mismatch = identity.source.type === 'job' && identity.source.jobId !== result.analysis.assetId;
                    const analysis = fitToClip(result.analysis, clip.media.frames);
                    // The opening comparison is vetoed per analysis object, so a shortened copy is never offered one.
                    inputs.push({ mediaId: clip.media.id, analysis, ...(mismatch || analysis !== result.analysis ? { comparisonBlocked: true } : {}) });
                }
                else throw new ApiError(200, 'bad_response');
            } catch (error) {
                if (error instanceof ApiError && error.body.refunded === true) {
                    refunds.set(id, typeof error.body.credits === 'number' ? error.body.credits : identity.paid ?? price.credits);
                    // Only a definitive refund permits a new paid retry, on another explicit tap.
                    forgetSpeechKey(account, `best-cut:${clip.media.id}`, language);
                    // Keep the verified upload: re-uploading would count against the 200 MiB reservation budget. Only the receipt is reset.
                    identities.set(id, { source: identity.source });
                }
                notify('ready', index, 0, prices); throw error;
            }
        }
        live(signal);
        notify(inputs.length ? 'complete' : 'no-speech', clips.length, 1, prices);
        return { inputs, silent, refunded: [...refunds.values()].reduce((a, b) => a + b, 0) };
    }
    return { run, identities };
}
