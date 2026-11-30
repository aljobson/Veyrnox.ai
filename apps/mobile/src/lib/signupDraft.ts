import { Directory, Paths } from 'expo-file-system';
import { createFileStorage } from './appCache';
import type { CacheStorage } from './cache';
import { GENERATION_PROMPT_MAX } from './promptLimits';

// ADR-0380: the words a signed-out person had when they pressed Generate, kept on the phone until they have signed in.
// Kind, model id and prompt only: no file, source key or seed. Never put in a route, a log or an analytics event.
// Kept for 24 hours, taken once by the first account that signs in (signupClaim.ts), removed on sign-out.
// Kept light on purpose: AuthProvider imports this to forget the record.

// Separate from both reclaimable cache and account documents swept on sign-in.
export const signupDraftDirectory = () => new Directory(Paths.document, 'veyrnox-signup-draft');
const storage = (): CacheStorage => createFileStorage(signupDraftDirectory, { synchronousWrites: true });

// Sign-out invalidates queued work and deletes immediately. Native writes are synchronous so
// no in-flight native commit can recreate the record after deletion.
let revision = 0;
export const captureSignupDraftRevision = (): (() => boolean) => {
    const started = revision;
    return () => started === revision;
};
// Ordinary operations stay ordered; even injected asynchronous stores finish stale-write cleanup
// before a newer write can run.
let tail: Promise<unknown> = Promise.resolve();
function serial<T>(work: (valid: () => boolean) => Promise<T>): Promise<T> {
    const valid = captureSignupDraftRevision();
    const run = tail.then(() => work(valid));
    tail = run.catch(() => undefined);
    return run;
}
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

type RecordValue = SignupDraft & { version: 1; at: number; owner?: string; approved?: boolean };

function parse(raw: string, now: number): RecordValue | null {
    try {
        const value = JSON.parse(raw) as Record<string, unknown> | null;
        if (!value || Array.isArray(value) || value.version !== 1) return null;
        const at = value.at;
        if (typeof at !== 'number' || !(now - at <= SIGNUP_DRAFT_TTL_MS) || !(at <= now + SIGNUP_DRAFT_TTL_MS)) return null;
        if (value.owner !== undefined && (typeof value.owner !== 'string' || !value.owner)) return null;
        const draft = usable(value);
        return draft ? { version: 1, ...draft, at, ...(value.approved === true ? { approved: true } : {}), ...(typeof value.owner === 'string' ? { owner: value.owner } : {}) } : null;
    } catch {
        return null;
    }
}

async function readRecord(store: CacheStorage, now: number, current: () => boolean): Promise<RecordValue | null> {
    const raw = await store.get(SIGNUP_DRAFT_SLOT).catch(() => null);
    if (!raw || !current()) return null;
    const record = parse(raw, now);
    if (!record) await store.remove(SIGNUP_DRAFT_SLOT).catch(() => undefined);
    return record;
}

export async function writeSignupDraft(draft: SignupDraft, store?: CacheStorage, now = Date.now()): Promise<boolean> {
    const kept = usable(draft);
    if (!kept) return false;
    return serial(async valid => {
        try {
            if (!valid()) return false;
            const target = store ?? storage();
            const raw = JSON.stringify({ version: 1, ...kept, at: now });
            await target.set(SIGNUP_DRAFT_SLOT, raw);
            if (!valid()) { await target.remove(SIGNUP_DRAFT_SLOT); return false; }
            return await target.get(SIGNUP_DRAFT_SLOT) === raw && valid();
        } catch { return false; }
    });
}

// Signed-out screens never reveal a claimed record.
export async function readSignupDraft(store?: CacheStorage, now = Date.now()): Promise<SignupDraft | null> {
    return serial(async valid => {
        if (!valid()) return null;
        const record = await readRecord(store ?? storage(), now, valid);
        return record && valid() && !record.owner ? { kind: record.kind, modelId: record.modelId, prompt: record.prompt } : null;
    }).catch(() => null);
}

export async function claimSignupRecord(userId: string, current: () => boolean, store?: CacheStorage, now = Date.now()): Promise<SignupDraft | null> {
    return serial(async valid => {
        const active = () => valid() && current();
        if (!active()) return null;
        const target = store ?? storage();
        const record = await readRecord(target, now, active);
        if (!record || !active()) return null;
        if (record.owner && record.owner !== userId) {
            await target.remove(SIGNUP_DRAFT_SLOT);
            return null;
        }
        if (!record.owner) {
            const raw = JSON.stringify({ ...record, owner: userId });
            await target.set(SIGNUP_DRAFT_SLOT, raw);
            // A sign-out may interrupt an injected asynchronous store; newer writes are still queued.
            if (!valid()) { await target.remove(SIGNUP_DRAFT_SLOT); return null; }
            if (await target.get(SIGNUP_DRAFT_SLOT) !== raw) return null;
        }
        if (active() && !record.approved && !settledAccounts.has(userId)) knownHolds.add(userId);
        return active() ? { kind: record.kind, modelId: record.modelId, prompt: record.prompt } : null;
    }).catch(() => null);
}

export async function pendingSignupDraft(userId: string, modelId: string, current: () => boolean, store?: CacheStorage): Promise<SignupDraft | null> {
    if (!firstRunEnabled()) return null;
    return serial(async valid => {
        const active = () => valid() && current();
        if (!active()) return null;
        const record = await readRecord(store ?? storage(), Date.now(), active);
        return record?.approved === true && record.owner === userId && record.modelId === modelId && active()
            ? { kind: record.kind, modelId: record.modelId, prompt: record.prompt } : null;
    }).catch(() => null);
}

// A durable edit, discard or successful send supersedes an approved arrival, even for another model.
export async function retireSignupDraft(userId: string, current: () => boolean, store?: CacheStorage): Promise<void> {
    if (!firstRunEnabled()) return;
    let live = true;
    await boundedSignupRead(serial(async valid => {
        const active = () => live && valid() && current();
        if (!active()) return;
        const target = store ?? storage();
        const record = await readRecord(target, Date.now(), active);
        if (record?.approved === true && record.owner === userId && active()) {
            await target.remove(SIGNUP_DRAFT_SLOT);
            if (active()) markSignupArrivalOpened(userId);
        }
    }).catch(() => undefined), undefined);
    live = false;
}

// What this launch owes the account that took the words: open Create once, and keep the first-run questions off it.
let arrival: { readonly userId: string; readonly modelId: string; readonly opened: boolean } | null = null;

export const signupArrival = (userId: string): { modelId: string } | null =>
    arrival && arrival.userId === userId && !arrival.opened ? { modelId: arrival.modelId } : null;
export const signupArrived = (userId: string): boolean => arrival?.userId === userId;
export function setSignupArrival(userId: string, modelId: string): void {
    if (arrival?.userId !== userId || arrival.modelId !== modelId) arrival = { userId, modelId, opened: false };
}
export function markSignupArrivalOpened(userId: string): void {
    if (arrival?.userId === userId) arrival = { ...arrival, opened: true };
}
// For tests.
export function resetSignupArrival(): void {
    arrival = null;
    knownHolds.clear(); settledAccounts.clear(); decisionGeneration++;
}

export async function forgetSignupDraft(store?: CacheStorage, current: () => boolean = () => true): Promise<void> {
    if (!current()) return;
    revision++;
    resetSignupArrival();
    // Start deletion outside the serial tail: a hung read must not retain signed-out words.
    const removal = (async () => { await (store ?? storage()).remove(SIGNUP_DRAFT_SLOT); })().catch(() => undefined);
    // Future writes must wait for this deletion as well as any stale operation's cleanup.
    tail = Promise.all([tail, removal]).catch(() => undefined);
    await removal;
}

// Launch-only holds survive storage failures once discovered. Settling invalidates every previously captured writer.
const knownHolds = new Set<string>();
const settledAccounts = new Set<string>();
let decisionGeneration = 0;
export const captureSignupDecision = (): (() => boolean) => {
    const generation = decisionGeneration;
    return () => generation === decisionGeneration;
};
export const signupDecisionSettled = (userId: string): boolean => settledAccounts.has(userId);
export function settleSignupDecision(userId: string): void {
    decisionGeneration++;
    settledAccounts.add(userId);
    knownHolds.delete(userId);
    markSignupArrivalOpened(userId);
}
export const SIGNUP_DISCOVERY_TIMEOUT_MS = 150;
export async function boundedSignupRead<T>(read: Promise<T>, fallback: T, ms = SIGNUP_DISCOVERY_TIMEOUT_MS): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try { return await Promise.race([read.catch(() => fallback), new Promise<T>(resolve => { timer = setTimeout(() => resolve(fallback), ms); })]); }
    finally { clearTimeout(timer); }
}

// Discovery deliberately bypasses the serial queue: a hung claim must not hang an ordinary save.
export async function signupDraftHeld(userId: string): Promise<boolean> {
    if (!firstRunEnabled() || settledAccounts.has(userId)) return false;
    if (knownHolds.has(userId)) return true;
    const unchanged = captureSignupDraftRevision();
    const decision = captureSignupDecision();
    let raw: string | null;
    try { raw = await boundedSignupRead(storage().get(SIGNUP_DRAFT_SLOT), null); }
    catch { raw = null; }
    if (!unchanged() || !decision() || !firstRunEnabled() || settledAccounts.has(userId)) return false;
    const record = raw ? parse(raw, Date.now()) : null;
    if (record && !record.approved && (!record.owner || record.owner === userId)) knownHolds.add(userId);
    return knownHolds.has(userId);
}

// Only the gate's explicit decision may approve or discard an unapproved record.
export async function resolveSignupRecord(userId: string, useNew: boolean, current: () => boolean): Promise<boolean> {
    return serial(async valid => {
        const active = () => valid() && current();
        if (!active()) return false;
        const target = storage();
        const record = await readRecord(target, Date.now(), active);
        if (!record || record.owner !== userId || !active()) return false;
        if (useNew) {
            const raw = JSON.stringify({ ...record, approved: true });
            await target.set(SIGNUP_DRAFT_SLOT, raw);
            if (!valid()) { await target.remove(SIGNUP_DRAFT_SLOT); return false; }
            return active() && await target.get(SIGNUP_DRAFT_SLOT) === raw && active();
        }
        await target.remove(SIGNUP_DRAFT_SLOT);
        return active();
    }).catch(() => false);
}
