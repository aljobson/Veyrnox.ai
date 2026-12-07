import { getCacheUser } from './appCache';
import * as Crypto from 'expo-crypto';
import { CONSENT_DECLINED_MESSAGE } from './aiConsent';
import { ApiError, type ApiClient } from './api';
import { OFFLINE_PAID_MESSAGE, OfflineError } from './network';
import { inputsForIndex } from './createOptions';
import { mediaApi, type GenerationRequest } from './media';
import { plural, t } from './i18n';
import { createErrorMessage } from './failedJob';

export type SubmitRequest = Omit<GenerationRequest, 'idempotencyKey'> & {
    readonly inputsByIndex?: readonly NonNullable<GenerationRequest['extraInputs']>[];
};

// Price/allowance metadata never changes request identity or retry keys.
export function generationSignature(request: SubmitRequest, count: number) {
    const { modelId, prompt, textKey, durationSeconds, extraInputs, references, sources, assets, sourceRights, preset, templateId, swap, templateClip, template_swap } = request;
    return JSON.stringify({ modelId, prompt, textKey, durationSeconds, extraInputs, references, sources, assets, sourceRights, preset, templateId, swap, templateClip, ...(template_swap === undefined ? {} : { template_swap }), ...(request.inputsByIndex === undefined ? {} : { inputsByIndex: request.inputsByIndex }), count });
}
export const unknownGenerationOutcome = (err: unknown) => !(err instanceof ApiError)
    || ['network', 'internal', 'gateway_error', 'debit_failed', 'account_changed', 'dispatch_acceptance_unknown', 'admission_unknown', 'outcome_unknown', 'bad_response'].includes(err.code)
    // An untyped server error is not proof that nothing was charged.
    || (err.code === 'unknown' && err.status >= 500);
export const REFUNDED_REFUSALS = new Set(['provider_moderation', 'provider_input_rejected', 'provider_submit_failed']);
export const NO_JOB_REFUSALS = new Set(['price_changed', 'insufficient_balance', 'insufficient_credits']);
// Both answers mean the shown price is stale: `price_changed` (a charge ceiling was sent) and
// `credit_confirmation_mismatch` (the ceiling is off, so the confirmed figure was checked instead).
export const PRICE_REFUSALS = new Set(['price_changed', 'credit_confirmation_mismatch']);
export const isPriceRefusal = (err: unknown): err is ApiError => err instanceof ApiError && PRICE_REFUSALS.has(err.code);
/** The per-item price the server quoted in a refused price, or null when it named none. Never computed here. */
export function quotedUnit(err: unknown): number | null {
    if (!isPriceRefusal(err)) return null;
    const value = err.body.expected_credits;
    return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : null;
}
/** The request that goes out for a retry: it confirms the figure the person is now shown, never the first one. */
export const withConfirmedUnit = (request: SubmitRequest, unit: number): SubmitRequest => ({ ...request, confirmedCredits: unit });
export type ChargeSnapshot = { ceilings: (number | null)[]; total: number; payable: number };
export function createGenerationSubmit() {
    let pending: { signature: string; keys: string[]; accepted: (string | null)[]; unknown: Set<number> } | null = null;
    let running = false;
    let epoch = 0;
    return {
        reset() { pending = null; epoch++; },
        hasUnknownOutcome(request: SubmitRequest, count: number): boolean {
            return pending?.signature === generationSignature(request, count) && pending.unknown.size > 0;
        },
        snapshot(request: SubmitRequest, count: number, unit: number, freeNow: number): ChargeSnapshot {
            const same = pending?.signature === generationSignature(request, count) ? pending : null;
            let free = Math.max(0, Math.floor(freeNow));
            const ceilings = Array.from({ length: count }, (_, i) => {
                if (same?.accepted[i]) return null;
                // Reconcile with the existing key and paid ceiling, without reserving another free slot.
                if (same?.unknown.has(i)) return unit;
                if (free > 0) { free--; return 0; }
                return unit;
            });
            // total is the most this click may charge (shown to the person). payable leaves out unknown items:
            // their retained key replays, which debits nothing if the lost reply hid an accepted job, so they
            // never block the affordability check. Their ceiling still caps a fresh admission.
            return { ceilings, total: ceilings.reduce<number>((sum, value) => sum + (value ?? 0), 0),
                payable: ceilings.reduce<number>((sum, value, i) => sum + (same?.unknown.has(i) ? 0 : (value ?? 0)), 0) };
        },
        async run(api: ApiClient, request: SubmitRequest, count = 1, onStarted?: (count: number) => void, onJob?: (jobId: string, index: number) => void, quote?: ChargeSnapshot) {
            if (running) throw new ApiError(409, 'submission_in_progress');
            if (request.inputsByIndex && request.inputsByIndex.length !== count) throw new ApiError(400, 'invalid_inputs');
            const signature = generationSignature(request, count);
            if (pending?.signature !== signature) pending = { signature, keys: Array.from({ length: count }, () => Crypto.randomUUID()), accepted: Array(count).fill(null), unknown: new Set() };
            const run = pending;
            running = true;
            const generation = epoch;
            const owner = getCacheUser();
            try {
                for (let i = 0; i < count; i++) {
                    if (generation !== epoch || owner !== getCacheUser()) throw new ApiError(409, 'submission_reset');
                    if (run.accepted[i]) continue;
                    let result;
                    try {
                        const { inputsByIndex, ...itemRequest } = request;
                        result = await mediaApi(api).createGeneration({ ...itemRequest,
                            ...(quote ? { maxCharge: quote.ceilings[i] ?? 0 } : {}),
                            idempotencyKey: run.keys[i], extraInputs: inputsByIndex ? inputsByIndex[i] : inputsForIndex(request.extraInputs ?? {}, i, count) });
                    } catch (err) {
                        const wasUnknown = run.unknown.has(i);
                        if (unknownGenerationOutcome(err)) run.unknown.add(i);
                        else if (err instanceof ApiError && REFUNDED_REFUSALS.has(err.code)) {
                            // The provider refused after a job existed and was refunded: that key is dead, so retry with a fresh one.
                            run.unknown.delete(i);
                            run.keys[i] = Crypto.randomUUID();
                        } else if (err instanceof ApiError && err.code === 'price_changed') {
                            // A replay of an accepted key never returns price_changed, so this proves no job exists; the key is kept.
                            run.unknown.delete(i);
                        } else if (!wasUnknown) {
                            // Other refusals prove nothing about an earlier lost reply, so an unknown item keeps its key and state.
                            // Otherwise rotate unless the refusal creates no job (price_changed, insufficient balance).
                            if (!(err instanceof ApiError && NO_JOB_REFUSALS.has(err.code))) run.keys[i] = Crypto.randomUUID();
                        }
                        throw err;
                    }
                    if (generation !== epoch || owner !== getCacheUser()) throw new ApiError(409, 'submission_reset');
                    run.accepted[i] = result.job_id;
                    run.unknown.delete(i);
                    onStarted?.(run.accepted.filter(Boolean).length);
                    onJob?.(result.job_id, i);
                }
                pending = null;
                return run.accepted[0];
            } finally { running = false; }
        },
    };
}

// Ask for the AI agreement before a screen shows its spinner, so the sheet never opens over a press that already looks
// under way (QA 2026-12-06). False, with the message handed on, when the person says Not now: nothing sent or charged.
// The gate is passed in so this module stays free of the phone's secure storage (root tests load it).
export async function consentFirst(gate: { ensure(path: string, method: string): Promise<void> }, asking: { current: boolean }, onRefused: (message: string) => void): Promise<boolean> {
    if (asking.current) return false;
    asking.current = true;
    try { await gate.ensure('/api/v1/generations', 'POST'); return true; }
    catch (err) { onRefused(generationMessage(err)); return false; }
    finally { asking.current = false; }
}

export function generationMessage(err: unknown): string {
    if (err instanceof OfflineError) return OFFLINE_PAID_MESSAGE;
    if (!(err instanceof ApiError)) return t('common.error');
    switch (err.code) {
        case 'template_blocked': return t('app.create.error.template_blocked');
        case 'template_mismatch': return t('app.create.error.template_mismatch');
        case 'template_references_invalid': return t('app.create.error.template_references_invalid');
        case 'image_generation_unavailable':
        case 'price_changed':
        case 'admission_unknown':
        case 'admission_unavailable':
            return t(`app.create.error.${err.code}`);
        case 'subscription_required':
            return t('credits.hardPaywall.title');
        case 'source_too_short':
            return t('app.create.error.source_too_short');
        case 'source_resolution_out_of_range':
            return t('app.create.error.source_resolution_out_of_range');
        case 'source_count_exceeded':
            return t('app.create.error.source_count_exceeded');
        case 'sources_too_large':
            return t('app.create.error.sources_too_large');
        case 'source_size_unknown':
            return t('app.create.error.source_size_unknown');
        case 'references_invalid':
            return t('app.create.error.references_invalid');
        case 'references_ambiguous':
            return t('app.create.error.references_ambiguous');
        case 'body_too_large':
            return t('app.create.error.body_too_large');
        case 'idempotency_conflict':
            return t('app.create.error.idempotency_conflict');

        case 'insufficient_credits':
            return t('form.err.insufficient');
        case 'rate_limited':
            return (createErrorMessage(err.code) ?? t('form.err.rate'))
                + (err.retryAfterSeconds === undefined ? '' : t('app.create.retryIn', { seconds: err.retryAfterSeconds }));
        case 'credit_confirmation_mismatch':
            // The new figure is in the receipt; the message does not repeat it.
            return t('form.err.priceChangedUnknown');
        case 'network':
            return t('form.err.network');
        case 'source_not_found':
            return t('form.err.sourceExpired');
        case 'source_type_unsupported':
        case 'source_slot_invalid':
        case 'source_key_invalid':
            return t('form.err.sourceMismatch');
        case 'topic_refused':
            return createErrorMessage(err.code) ?? t('form.err.topicRefused');
        case 'consent_declined':
            return CONSENT_DECLINED_MESSAGE;
        case 'consent_required':
            return t('form.err.tryAgain');
        default:
            return createErrorMessage(err.code) ?? t('form.err.default');
    }
}
