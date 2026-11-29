import { appStorage } from './appCache';
import type { CacheStorage } from './cache';
import { GENERATION_PROMPT_MAX } from './promptLimits';

// ADR-0380: the words a signed-out person had when they pressed Generate, kept on the phone until they have signed in.
// Kind, model id and prompt only: no file, source key or seed. Never put in a route, a log or an analytics event.
// Kept for 24 hours, taken once by the first account that signs in (signupClaim.ts), removed on sign-out.
// Kept light on purpose: AuthProvider imports this to forget the record.

// Outside the cache prefix on purpose: signing in clears that prefix for a new account.
export const SIGNUP_DRAFT_SLOT = 'veyrnox.signupDraft.v1';
export const SIGNUP_DRAFT_TTL_MS = 24 * 60 * 60 * 1000;
const MODEL_ID = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,119}$/;

// Off unless EXPO_PUBLIC_FIRST_RUN_ENABLED is exactly "true". Off means no signed-out Create and no handover.
export const firstRunEnabled = (value: string | undefined = process.env.EXPO_PUBLIC_FIRST_RUN_ENABLED): boolean => value === 'true';

export type SignupKind = 'image' | 'video';
export interface SignupDraft {
    readonly kind: SignupKind;
    readonly modelId: string;
    readonly prompt: string;
}

function usable(value: Partial<Record<keyof SignupDraft, unknown>>): SignupDraft | null {
    const { kind, modelId, prompt } = value;
    if (kind !== 'image' && kind !== 'video') return null;
    if (typeof modelId !== 'string' || !MODEL_ID.test(modelId)) return null;
    if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > GENERATION_PROMPT_MAX) return null;
    return { kind, modelId, prompt };
}

function parse(raw: string, now: number): SignupDraft | null {
    try {
        const value = JSON.parse(raw) as Record<string, unknown> | null;
        if (!value || Array.isArray(value) || value.version !== 1) return null;
        const at = value.at;
        if (typeof at !== 'number' || !(now - at <= SIGNUP_DRAFT_TTL_MS) || !(at <= now + SIGNUP_DRAFT_TTL_MS)) return null;
        return usable(value);
    } catch {
        return null;
    }
}

export async function writeSignupDraft(draft: SignupDraft, store: CacheStorage = appStorage, now = Date.now()): Promise<boolean> {
    const kept = usable(draft);
    if (!kept) return false;
    try {
        await store.set(SIGNUP_DRAFT_SLOT, JSON.stringify({ version: 1, ...kept, at: now }));
        return true;
    } catch {
        return false;
    }
}

// Left in place, for the signed-out screen to show the words again. An expired or unreadable record is removed.
export async function readSignupDraft(store: CacheStorage = appStorage, now = Date.now()): Promise<SignupDraft | null> {
    const raw = await store.get(SIGNUP_DRAFT_SLOT).catch(() => null);
    if (!raw) return null;
    const draft = parse(raw, now);
    if (!draft) await store.remove(SIGNUP_DRAFT_SLOT).catch(() => undefined);
    return draft;
}

// What this launch owes the account that took the words: open Create once, and keep the first-run questions off it.
let arrival: { readonly userId: string; readonly modelId: string; readonly opened: boolean } | null = null;

export const signupArrival = (userId: string): { modelId: string } | null =>
    arrival && arrival.userId === userId && !arrival.opened ? { modelId: arrival.modelId } : null;
export const signupArrived = (userId: string): boolean => arrival?.userId === userId;
export function setSignupArrival(userId: string, modelId: string): void {
    arrival = { userId, modelId, opened: false };
}
export function markSignupArrivalOpened(userId: string): void {
    if (arrival?.userId === userId) arrival = { ...arrival, opened: true };
}
// For tests.
export function resetSignupArrival(): void {
    arrival = null;
}

export async function forgetSignupDraft(store: CacheStorage = appStorage): Promise<void> {
    arrival = null;
    try {
        await store.remove(SIGNUP_DRAFT_SLOT);
    } catch {
        // Storage blocked: the 24-hour limit still applies.
    }
}
