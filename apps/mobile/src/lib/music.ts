import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import { CONSENT_DECLINED_MESSAGE } from './aiConsent';
import { ApiError, type ApiClient } from './api';
import { t } from './i18n';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const REQUEST_STATES = new Set(['debited', 'running', 'partial', 'succeeded', 'failed', 'refunded']);
const CANDIDATE_STATES = new Set(['queued', 'running', 'ready', 'failed', 'refunded']);
const TERMINAL_REQUEST_STATES = new Set(['partial', 'succeeded', 'failed', 'refunded']);
const USER_SUBMIT_LOCKS = new Map<string, Promise<unknown>>();

const FIRST_ATTEMPT_REFUSALS = new Set([
    'not_authenticated', 'unauthorized', 'auth_unavailable', 'gateway_not_configured', 'music_unavailable',
    'consent_declined', 'insufficient_balance', 'account_frozen', 'quote_expired', 'quote_stale',
    'quote_already_used', 'not_found', 'rate_limited', 'concurrency_limit', 'model_unavailable',
    'plan_unavailable', 'provider_admission_paused', 'prompt_not_allowed', 'instrumental_required',
    'invalid_request', 'prompt_invalid', 'duration_invalid', 'model_not_supported', 'idempotency_conflict',
    'quote_id_invalid', 'idempotency_key_invalid', 'body_too_large', 'user_not_found',
]);

// These are returned inside the pair RPC only after it checks the same idempotency key.
// A gate, auth, config, consent or transport failure on replay proves nothing about an
// earlier attempt and must leave the recovery record locked.
const REPLAY_RESOLVED_REFUSALS = new Set([
    'not_found', 'quote_expired', 'quote_stale', 'quote_already_used', 'insufficient_balance',
    'account_frozen', 'plan_unavailable', 'rate_limited', 'idempotency_conflict',
]);

type ObjectValue = Record<string, unknown>;
export type MusicRequestState = 'debited' | 'running' | 'partial' | 'succeeded' | 'failed' | 'refunded' | 'unknown';
export type MusicCandidateState = 'queued' | 'running' | 'ready' | 'failed' | 'refunded' | 'unknown';

export interface MusicModel {
    readonly id: string;
    readonly name: string;
    readonly creditsPerCandidate: number;
    readonly totalCredits: number;
    readonly available: boolean;
    readonly requiresPaidPlan: boolean;
    readonly duration: { readonly min: number; readonly max: number; readonly default: number };
}

export interface MusicEntitlements {
    readonly available: boolean;
    readonly balance: number;
    readonly outputCount: 2;
    readonly models: readonly MusicModel[];
}

export interface MusicQuote {
    readonly id: string;
    readonly modelId: string;
    readonly outputCount: 2;
    readonly creditsPerCandidate: number;
    readonly totalCredits: number;
    readonly balance: number;
    readonly balanceAfter: number;
    readonly affordable: boolean;
    readonly expiresAt: string;
}

export interface MusicCandidate {
    readonly ordinal: 1 | 2;
    readonly label: 'A' | 'B';
    readonly jobId: string;
    readonly state: MusicCandidateState;
    readonly rawState: string;
    readonly errorCode: string | null;
}

export interface MusicGeneration {
    readonly id: string;
    readonly state: MusicRequestState;
    readonly rawState: string;
    readonly candidates: readonly MusicCandidate[];
    readonly balanceAfter?: number;
}

export interface PendingMusicSubmit {
    readonly quoteId: string;
    readonly idempotencyKey: string;
}

export interface MusicQuoteInput {
    readonly prompt: string;
    readonly title: string;
    readonly modelId: string;
    readonly durationSeconds: number;
}

export class MusicAcceptanceUnknownError extends Error {
    readonly code = 'acceptance_unknown';
    constructor(readonly cause: unknown) {
        super('music_acceptance_unknown');
        this.name = 'MusicAcceptanceUnknownError';
    }
}

function object(value: unknown): ObjectValue | null {
    return value && typeof value === 'object' && !Array.isArray(value) ? value as ObjectValue : null;
}

function finite(value: unknown): number | null {
    return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function integer(value: unknown): number | null {
    return typeof value === 'number' && Number.isSafeInteger(value) ? value : null;
}

function contract(): never {
    throw new ApiError(502, 'music_contract_invalid');
}

function parseModel(value: unknown): MusicModel {
    const row = object(value);
    const controls = object(row?.controls);
    const duration = object(controls?.duration_seconds);
    const min = integer(duration?.min);
    const max = integer(duration?.max);
    const fallback = integer(duration?.default);
    const credits = finite(row?.credits_per_candidate);
    const total = finite(row?.total_credits);
    if (!row || typeof row.id !== 'string' || !row.id || typeof row.name !== 'string' || !row.name
        || credits === null || credits <= 0 || total === null || total <= 0
        || typeof row.available !== 'boolean' || typeof row.requires_paid_plan !== 'boolean'
        || min === null || max === null || fallback === null || min < 1 || max < min
        || fallback < min || fallback > max) contract();
    return {
        id: row.id,
        name: row.name,
        creditsPerCandidate: credits,
        totalCredits: total,
        available: row.available,
        requiresPaidPlan: row.requires_paid_plan,
        duration: { min, max, default: fallback },
    };
}

export function parseMusicEntitlements(value: unknown): MusicEntitlements {
    const row = object(value);
    const balance = finite(row?.balance);
    if (!row || typeof row.available !== 'boolean' || balance === null || balance < 0
        || row.output_count !== 2 || !Array.isArray(row.models)) contract();
    return { available: row.available, balance, outputCount: 2, models: row.models.map(parseModel) };
}

export function parseMusicQuote(value: unknown): MusicQuote {
    const row = object(value);
    const perCandidate = finite(row?.credits_per_candidate);
    const total = finite(row?.total_credits);
    const balance = finite(row?.balance);
    const balanceAfter = finite(row?.balance_after);
    if (!row || typeof row.quote_id !== 'string' || !UUID.test(row.quote_id)
        || typeof row.model_id !== 'string' || !row.model_id || row.output_count !== 2
        || perCandidate === null || perCandidate <= 0 || total === null || total <= 0
        || balance === null || balanceAfter === null || typeof row.affordable !== 'boolean'
        || typeof row.expires_at !== 'string' || !Number.isFinite(Date.parse(row.expires_at))) contract();
    return {
        id: row.quote_id,
        modelId: row.model_id,
        outputCount: 2,
        creditsPerCandidate: perCandidate,
        totalCredits: total,
        balance,
        balanceAfter,
        affordable: row.affordable,
        expiresAt: row.expires_at,
    };
}

function parseCandidate(value: unknown): MusicCandidate {
    const row = object(value);
    const ordinal = integer(row?.ordinal);
    const rawState = typeof row?.state === 'string' ? row.state : '';
    if (!row || (ordinal !== 1 && ordinal !== 2) || typeof row.job_id !== 'string' || !UUID.test(row.job_id)) contract();
    return {
        ordinal,
        label: ordinal === 1 ? 'A' : 'B',
        jobId: row.job_id,
        state: CANDIDATE_STATES.has(rawState) ? rawState as MusicCandidateState : 'unknown',
        rawState,
        errorCode: typeof row.error_code === 'string' && row.error_code ? row.error_code : null,
    };
}

export function parseMusicGeneration(value: unknown): MusicGeneration {
    const row = object(value);
    const id = typeof row?.generation_id === 'string' ? row.generation_id : row?.id;
    const rawState = typeof row?.state === 'string' ? row.state : '';
    const balanceAfter = finite(row?.balance_after);
    if (!row || typeof id !== 'string' || !UUID.test(id) || !Array.isArray(row.candidates)) contract();
    const candidates = row.candidates.map(parseCandidate).sort((left, right) => left.ordinal - right.ordinal);
    if (candidates.length !== 2 || candidates[0].ordinal !== 1 || candidates[1].ordinal !== 2) contract();
    return {
        id,
        state: REQUEST_STATES.has(rawState) ? rawState as MusicRequestState : 'unknown',
        rawState,
        candidates,
        ...(balanceAfter === null ? {} : { balanceAfter }),
    };
}

export function isMusicGenerationTerminal(generation: MusicGeneration): boolean {
    return TERMINAL_REQUEST_STATES.has(generation.state)
        && generation.candidates.every((candidate) => candidate.state === 'ready'
            || candidate.state === 'failed' || candidate.state === 'refunded');
}

export async function fetchMusicEntitlements(api: Pick<ApiClient, 'request'>): Promise<MusicEntitlements> {
    return parseMusicEntitlements(await api.request('/api/v1/music/entitlements'));
}

export async function createMusicQuote(api: Pick<ApiClient, 'request'>, input: MusicQuoteInput): Promise<MusicQuote> {
    const prompt = input.prompt.trim();
    const title = input.title.trim();
    if (!prompt || prompt.length > 500) throw new ApiError(400, 'prompt_invalid');
    if (title.length > 80) throw new ApiError(400, 'title_invalid');
    return parseMusicQuote(await api.request('/api/v1/music/generation-quotes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            mode: 'simple',
            prompt,
            title,
            model_id: input.modelId,
            duration_seconds: input.durationSeconds,
        }),
    }));
}

export async function fetchMusicGeneration(api: Pick<ApiClient, 'request'>, id: string): Promise<MusicGeneration> {
    if (!UUID.test(id)) throw new ApiError(400, 'generation_id_invalid');
    return parseMusicGeneration(await api.request(`/api/v1/music/generations/${encodeURIComponent(id)}`));
}

function recoveryKey(sessionSubject: string): string {
    // The subject is decoded locally only to scope device storage. Middleware verifies
    // the Bearer before any server operation; a missing/malformed UUID blocks spending.
    if (!UUID.test(sessionSubject)) throw new ApiError(401, 'not_authenticated');
    return `music.pendingSubmit.${sessionSubject.toLowerCase()}`;
}

function parsePending(value: string): PendingMusicSubmit {
    try {
        const row = object(JSON.parse(value));
        if (!row || typeof row.quoteId !== 'string' || !UUID.test(row.quoteId)
            || typeof row.idempotencyKey !== 'string' || !/^vx-[0-9a-f-]{36}$/i.test(row.idempotencyKey)) {
            throw new Error('invalid');
        }
        return { quoteId: row.quoteId, idempotencyKey: row.idempotencyKey };
    } catch {
        throw new ApiError(503, 'music_recovery_invalid');
    }
}

export async function readPendingMusicSubmit(sessionSubject: string): Promise<PendingMusicSubmit | null> {
    const value = await SecureStore.getItemAsync(recoveryKey(sessionSubject)).catch(() => {
        throw new ApiError(503, 'music_recovery_unavailable');
    });
    return value ? parsePending(value) : null;
}

async function writePendingMusicSubmit(sessionSubject: string, pending: PendingMusicSubmit): Promise<void> {
    await SecureStore.setItemAsync(recoveryKey(sessionSubject), JSON.stringify(pending)).catch(() => {
        throw new ApiError(503, 'music_recovery_unavailable');
    });
}

async function clearPendingMusicSubmit(sessionSubject: string, resolved: PendingMusicSubmit): Promise<void> {
    const key = recoveryKey(sessionSubject);
    const currentValue = await SecureStore.getItemAsync(key).catch(() => {
        throw new ApiError(503, 'music_recovery_unavailable');
    });
    if (!currentValue) return;
    const current = parsePending(currentValue);
    if (current.quoteId !== resolved.quoteId || current.idempotencyKey !== resolved.idempotencyKey) {
        throw new ApiError(409, 'music_recovery_conflict');
    }
    await SecureStore.deleteItemAsync(key).catch(() => {
        throw new ApiError(503, 'music_recovery_unavailable');
    });
}

async function serializeMusicSubmit<T>(sessionSubject: string, run: () => Promise<T>): Promise<T> {
    const key = recoveryKey(sessionSubject);
    const previous = USER_SUBMIT_LOCKS.get(key) ?? Promise.resolve();
    const current = previous.catch(() => undefined).then(run);
    USER_SUBMIT_LOCKS.set(key, current);
    try {
        return await current;
    } finally {
        if (USER_SUBMIT_LOCKS.get(key) === current) USER_SUBMIT_LOCKS.delete(key);
    }
}

function refusalCode(reason: unknown): string | null {
    return reason instanceof ApiError ? reason.code : null;
}

async function submitStoredPair(
    api: Pick<ApiClient, 'request'>,
    sessionSubject: string,
    pending: PendingMusicSubmit,
    attempt: 'fresh' | 'replay',
): Promise<MusicGeneration> {
    let response: unknown;
    try {
        response = await api.request('/api/v1/music/generations', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ quote_id: pending.quoteId, idempotency_key: pending.idempotencyKey }),
        });
    } catch (reason) {
        const code = refusalCode(reason);
        const resolved = code !== null && (attempt === 'fresh'
            ? FIRST_ATTEMPT_REFUSALS.has(code)
            : REPLAY_RESOLVED_REFUSALS.has(code));
        if (resolved) {
            await clearPendingMusicSubmit(sessionSubject, pending);
            throw reason;
        }
        throw new MusicAcceptanceUnknownError(reason);
    }
    const generation = parseMusicGeneration(response);
    await clearPendingMusicSubmit(sessionSubject, pending);
    return generation;
}

export async function submitNewMusicPair(
    api: Pick<ApiClient, 'request'>,
    sessionSubject: string,
    quoteId: string,
): Promise<MusicGeneration> {
    return serializeMusicSubmit(sessionSubject, async () => {
        if (!UUID.test(quoteId)) throw new ApiError(400, 'quote_id_invalid');
        const existing = await readPendingMusicSubmit(sessionSubject);
        if (existing) throw new MusicAcceptanceUnknownError(new ApiError(409, 'music_recovery_pending'));
        const pending = { quoteId, idempotencyKey: `vx-${Crypto.randomUUID()}` };
        await writePendingMusicSubmit(sessionSubject, pending);
        return submitStoredPair(api, sessionSubject, pending, 'fresh');
    });
}

export async function retryPendingMusicPair(
    api: Pick<ApiClient, 'request'>,
    sessionSubject: string,
    pending: PendingMusicSubmit,
): Promise<MusicGeneration> {
    return serializeMusicSubmit(sessionSubject, async () => submitStoredPair(api, sessionSubject, pending, 'replay'));
}

export function musicErrorMessage(reason: unknown, submitUnknown = false): string {
    if (reason instanceof MusicAcceptanceUnknownError || submitUnknown) {
        const cause = reason instanceof MusicAcceptanceUnknownError ? reason.cause : null;
        if (cause instanceof ApiError && ['quote_id_invalid', 'idempotency_key_invalid', 'body_too_large', 'user_not_found', 'invalid_request'].includes(cause.code)) {
            return t('music.error.recoverySupport');
        }
        return t('music.error.acceptanceUnknown');
    }
    if (!(reason instanceof ApiError)) return t('music.error.temporary');
    const messages: Record<string, string> = {
        not_authenticated: t('music.error.session'),
        unauthorized: t('music.error.session'),
        consent_declined: CONSENT_DECLINED_MESSAGE,
        music_unavailable: t('music.error.unavailable'),
        gateway_not_configured: t('music.error.notConfigured'),
        auth_unavailable: t('music.error.authUnavailable'),
        insufficient_balance: t('music.error.balance'),
        account_frozen: t('music.error.frozen'),
        quote_expired: t('music.error.quoteExpired'),
        quote_stale: t('music.error.quoteStale'),
        quote_already_used: t('music.error.quoteUsed'),
        not_found: t('music.error.quoteMissing'),
        rate_limited: t('music.error.rate'),
        concurrency_limit: t('music.error.concurrency'),
        model_unavailable: t('music.error.model'),
        plan_unavailable: t('music.error.plan'),
        provider_admission_paused: t('music.error.providerPaused'),
        prompt_not_allowed: t('music.error.promptPolicy'),
        instrumental_required: t('music.error.instrumental'),
        prompt_invalid: t('music.error.prompt'),
        title_invalid: t('music.error.title'),
        duration_invalid: t('music.error.duration'),
        model_not_supported: t('music.error.modelUnsupported'),
        idempotency_conflict: t('music.error.idempotency'),
        music_contract_invalid: t('music.error.contract'),
        music_recovery_invalid: t('music.error.recoveryInvalid'),
        music_recovery_conflict: t('music.error.recoveryConflict'),
        music_recovery_unavailable: t('music.error.recoveryUnavailable'),
        network: t('music.error.network'),
    };
    return messages[reason.code] ?? t('music.error.temporary');
}
