import {
    SIGNUP_DRAFT_SLOT,
    SIGNUP_DRAFT_TTL_MS,
    firstRunEnabled,
    forgetSignupDraft,
    markSignupArrivalOpened,
    readSignupDraft,
    resetSignupArrival,
    signupArrival,
    signupArrived,
    writeSignupDraft,
} from '../src/lib/signupDraft';
import { claimSignupDraft } from '../src/lib/signupClaim';
import { GENERATION_PROMPT_MAX } from '../src/lib/promptLimits';

import * as cacheModule from '../src/lib/appCache';
import { captureSignupDecision, retireSignupDraft, settleSignupDecision } from '../src/lib/signupDraft';
import { createMemoryStorage } from '../src/lib/cache';
import { bindCacheUser, createFileStorage, resetCacheUser, wipeCache } from '../src/lib/appCache';
import { claimSignupRecord, pendingSignupDraft, resolveSignupRecord, signupDraftDirectory } from '../src/lib/signupDraft';
import { Paths } from 'expo-file-system';
const store = createFileStorage(signupDraftDirectory);

const draft = { kind: 'image', modelId: 'flux-schnell', prompt: 'A red kite over the sea' } as const;
const current = () => true;
const previous = process.env.EXPO_PUBLIC_FIRST_RUN_ENABLED;

beforeEach(async () => {
    await forgetSignupDraft();
    resetCacheUser();
    jest.clearAllMocks();
    resetSignupArrival();
    process.env.EXPO_PUBLIC_FIRST_RUN_ENABLED = 'true';
});
afterAll(() => { process.env.EXPO_PUBLIC_FIRST_RUN_ENABLED = previous; });

test('development stays opt-in, while release defaults the owner-accepted first run on', () => {
    for (const value of ['', '1', 'TRUE', 'false']) expect(firstRunEnabled(value)).toBe(false);
    delete process.env.EXPO_PUBLIC_FIRST_RUN_ENABLED;
    const prior = (globalThis as { __DEV__?: boolean }).__DEV__;
    try {
        (globalThis as { __DEV__?: boolean }).__DEV__ = true;
        expect(firstRunEnabled()).toBe(false);
        (globalThis as { __DEV__?: boolean }).__DEV__ = false;
        expect(firstRunEnabled()).toBe(true);
        expect(firstRunEnabled('false')).toBe(false);
        expect(firstRunEnabled('true')).toBe(true);
    } finally {
        (globalThis as { __DEV__?: boolean }).__DEV__ = prior;
    }
});

test('keeps only the kind, model id, prompt and the time it was written', async () => {
    await expect(writeSignupDraft({ ...draft, seed: '7', sources: ['key'] } as never, undefined, 1000)).resolves.toBe(true);
    expect(JSON.parse((await store.get(SIGNUP_DRAFT_SLOT))!)).toEqual({ version: 1, ...draft, at: 1000 });
    await expect(readSignupDraft(undefined, 1000)).resolves.toEqual(draft);
});

test('is read outside the cache prefix, so signing in does not wipe it', () => {
    expect(SIGNUP_DRAFT_SLOT.startsWith('veyrnox.cache.')).toBe(false);
});

test.each([
    { ...draft, kind: 'audio' },
    { ...draft, modelId: 'a b' },
    { ...draft, modelId: '' },
    { ...draft, prompt: '   ' },
    { ...draft, prompt: 'x'.repeat(GENERATION_PROMPT_MAX + 1) },
])('refuses to write an unusable draft', async (bad) => {
    await expect(writeSignupDraft(bad as never)).resolves.toBe(false);
    expect(await store.get(SIGNUP_DRAFT_SLOT)).toBeNull();
});

test.each(['{bad', '[]', 'null', '{"version":2}', JSON.stringify({ version: 1, ...draft }), JSON.stringify({ version: 1, ...draft, prompt: 'x'.repeat(GENERATION_PROMPT_MAX + 1), at: 0 })])('removes a malformed record: %s', async (raw) => {
    await store.set(SIGNUP_DRAFT_SLOT, raw);
    await expect(readSignupDraft(undefined, 0)).resolves.toBeNull();
    expect(await store.get(SIGNUP_DRAFT_SLOT)).toBeNull();
});

test('expires after 24 hours', async () => {
    expect(SIGNUP_DRAFT_TTL_MS).toBe(24 * 60 * 60 * 1000);
    await writeSignupDraft(draft, undefined, 1000);
    await expect(readSignupDraft(undefined, 1000 + SIGNUP_DRAFT_TTL_MS)).resolves.toEqual(draft);
    await expect(readSignupDraft(undefined, 1001 + SIGNUP_DRAFT_TTL_MS)).resolves.toBeNull();
    expect(await store.get(SIGNUP_DRAFT_SLOT)).toBeNull();
});

test('claim survives restart for its owner only and never exposes owned words signed out', async () => {
    await writeSignupDraft(draft);
    await claimSignupDraft('account-a', current);
    expect(JSON.parse((await store.get(SIGNUP_DRAFT_SLOT))!).owner).toBe('account-a');
    expect(await readSignupDraft()).toBeNull();
    resetSignupArrival();
    await claimSignupDraft('account-a', current);
    expect(signupArrival('account-a')).toEqual({ modelId: draft.modelId });
    expect(await pendingSignupDraft('account-a', draft.modelId, current)).toBeNull();
    await resolveSignupRecord('account-a', true, current);
    expect(await pendingSignupDraft('account-a', draft.modelId, current)).toEqual(draft);
    expect(await pendingSignupDraft('account-b', draft.modelId, current)).toBeNull();
    await claimSignupDraft('account-b', current);
    expect(await store.get(SIGNUP_DRAFT_SLOT)).toBeNull();
    expect(signupArrival('account-b')).toBeNull();
});

test('concurrent claims and route re-renders do not reopen an arrival', async () => {
    await writeSignupDraft(draft);
    await Promise.all([claimSignupDraft('account-a', current), claimSignupDraft('account-a', current)]);
    markSignupArrivalOpened('account-a');
    await claimSignupDraft('account-a', current);
    expect(signupArrival('account-a')).toBeNull();
    expect(signupArrived('account-a')).toBe(true);
});

test('failed or unconfirmed claim writes do not hand over', async () => {
    const memory = createMemoryStorage();
    await writeSignupDraft(draft, memory);
    jest.spyOn(memory, 'set').mockResolvedValue();
    expect(await claimSignupRecord('account-a', current, memory)).toBeUndefined();
    jest.spyOn(memory, 'set').mockRejectedValue(new Error('disk'));
    expect(await claimSignupRecord('account-a', current, memory)).toBeUndefined();
});

test('stale session neither claims nor deletes words', async () => {
    await writeSignupDraft(draft);
    await claimSignupDraft('account-a', () => false);
    expect(await readSignupDraft()).toEqual(draft);
    expect(signupArrival('account-a')).toBeNull();
});

test('with the switch off no claim occurs', async () => {
    await writeSignupDraft(draft);
    process.env.EXPO_PUBLIC_FIRST_RUN_ENABLED = 'false';
    await claimSignupDraft('account-a', current);
    expect(await readSignupDraft()).toEqual(draft);
    expect(signupArrival('account-a')).toBeNull();
});

test('record lives in documents and survives new-account binding and cache wipes', async () => {
    expect(signupDraftDirectory().uri).toBe(`${Paths.document.uri}veyrnox-signup-draft`);
    await writeSignupDraft(draft);
    await bindCacheUser('new-account');
    await wipeCache();
    expect(await readSignupDraft()).toEqual(draft);
});

test('stale cleanup cannot erase a newer session record', async () => {
    await writeSignupDraft(draft);
    await claimSignupDraft('account-b', current);
    await resolveSignupRecord('account-b', true, current);
    await forgetSignupDraft(undefined, () => false);
    expect(await pendingSignupDraft('account-b', draft.modelId, current)).toEqual(draft);
    await forgetSignupDraft();
    expect(await store.get(SIGNUP_DRAFT_SLOT)).toBeNull();
    expect(signupArrived('account-b')).toBe(false);
});

test('all signup store operations fail safely when constructing storage throws', async () => {
    const factory = jest.spyOn(cacheModule, 'createFileStorage').mockImplementation(() => { throw new Error('storage unavailable'); });
    try {
        await expect(readSignupDraft()).resolves.toBeNull();
        await expect(pendingSignupDraft('account-a', draft.modelId, current)).resolves.toBeNull();
        await expect(claimSignupRecord('account-a', current)).resolves.toBeUndefined();
        await expect(claimSignupDraft('account-a', current)).resolves.toBeUndefined();
        await expect(retireSignupDraft('account-a', current)).resolves.toBeUndefined();
        await expect(forgetSignupDraft()).resolves.toBeUndefined();
        await expect(writeSignupDraft(draft)).resolves.toBe(false);
    } finally { factory.mockRestore(); }
});

test('sign-out deletes immediately while an earlier claim read is stalled, and late claim cannot resurrect it', async () => {
    const memory = createMemoryStorage();
    await writeSignupDraft(draft, memory);
    const raw = await memory.get(SIGNUP_DRAFT_SLOT);
    let release!: (value: string | null) => void;
    let entered!: () => void;
    const started = new Promise<void>(resolve => { entered = resolve; });
    const slow = { ...memory, get: jest.fn(memory.get).mockImplementationOnce(() => { entered(); return new Promise<string | null>(resolve => { release = resolve; }); }) };
    const claim = claimSignupDraft('A', current, { store: slow });
    await started;
    const removal = forgetSignupDraft(memory);
    try {
        expect(await memory.get(SIGNUP_DRAFT_SLOT)).toBeNull();
    } finally { release(raw); await claim; await removal; }
    expect(await memory.get(SIGNUP_DRAFT_SLOT)).toBeNull();
    expect(signupArrival('A')).toBeNull();
    await writeSignupDraft({ ...draft, prompt: 'New session words' }, memory);
    expect((await readSignupDraft(memory))?.prompt).toBe('New session words');
});

test('a delayed injected claim write is cleaned before a newer signup write can run', async () => {
    const memory = createMemoryStorage();
    await writeSignupDraft(draft, memory);
    let release!: () => void;
    let entered!: () => void;
    const started = new Promise<void>(resolve => { entered = resolve; });
    const slow = { ...memory, set: async (key: string, value: string) => {
        entered(); await new Promise<void>(resolve => { release = resolve; }); await memory.set(key, value);
    } };
    const claim = claimSignupDraft('A', current, { store: slow });
    await started;
    const removal = forgetSignupDraft(memory);
    const next = writeSignupDraft({ ...draft, prompt: 'New session words' }, memory);
    try { expect(await memory.get(SIGNUP_DRAFT_SLOT)).toBeNull(); }
    finally { release(); await claim; await removal; await next; }
    expect(signupArrival('A')).toBeNull();
    expect((await readSignupDraft(memory))?.prompt).toBe('New session words');
});


test('retirement discovers an approved record on a fresh launch', async () => {
    await writeSignupDraft(draft); await claimSignupDraft('A', current);
    await resolveSignupRecord('A', true, current);
    resetSignupArrival();
    await retireSignupDraft('A', current);
    expect(await store.get(SIGNUP_DRAFT_SLOT)).toBeNull();
});

test('retirement of a known record does not delete a newer arrival', async () => {
    await writeSignupDraft(draft); await claimSignupDraft('A', current);
    await resolveSignupRecord('A', true, current);
    const newer = { version: 1, ...draft, prompt: 'New arrival', owner: 'A', approved: true, at: Date.now() + 1 };
    await store.set(SIGNUP_DRAFT_SLOT, JSON.stringify(newer));
    await retireSignupDraft('A', current);
    expect(JSON.parse((await store.get(SIGNUP_DRAFT_SLOT))!)).toEqual(newer);
});

test.each(['get', 'remove'] as const)('retirement retries a failed %s on the next serial operation', async failure => {
    await writeSignupDraft(draft); await claimSignupDraft('A', current);
    await resolveSignupRecord('A', true, current);
    const faulty = { ...store, get: jest.fn(store.get), remove: jest.fn(store.remove) };
    faulty[failure].mockRejectedValueOnce(new Error('disk'));
    await retireSignupDraft('A', current, faulty);
    expect(await store.get(SIGNUP_DRAFT_SLOT)).not.toBeNull();
    expect(await pendingSignupDraft('A', draft.modelId, current)).toBeNull();
    resetSignupArrival(); // the removal, not just the launch tombstone, must survive restart
    expect(await pendingSignupDraft('A', draft.modelId, current)).toBeNull();
    expect(await store.get(SIGNUP_DRAFT_SLOT)).toBeNull();
});

test('queued retirement survives a settled decision but cannot remove a new session record', async () => {
    await writeSignupDraft(draft); await claimSignupDraft('A', current);
    await resolveSignupRecord('A', true, current);
    let release!: (value: null) => void;
    let entered!: () => void;
    const started = new Promise<void>(resolve => { entered = resolve; });
    const stalled = { ...store, get: () => { entered(); return new Promise<null>(resolve => { release = resolve; }); } };
    const reading = readSignupDraft(stalled);
    await started;
    const removal = retireSignupDraft('A', captureSignupDecision());
    settleSignupDecision('A');
    release(null); await reading; await removal;
    expect(await store.get(SIGNUP_DRAFT_SLOT)).toBeNull();

    await writeSignupDraft(draft); await claimSignupDraft('A', current);
    await resolveSignupRecord('A', true, current);
    const faulty = { ...store, remove: jest.fn().mockRejectedValue(new Error('disk')) };
    await retireSignupDraft('A', current, faulty);
    await forgetSignupDraft();
    await writeSignupDraft({ ...draft, prompt: 'New session words' });
    expect((await readSignupDraft())?.prompt).toBe('New session words');
});

test('a fresh-launch failed retirement remembers its discovered identity on another request', async () => {
    await writeSignupDraft(draft); await claimSignupDraft('A', current);
    await resolveSignupRecord('A', true, current);
    resetSignupArrival();
    const faulty = { ...store, remove: jest.fn().mockRejectedValue(new Error('disk')) };
    await retireSignupDraft('A', current, faulty);
    const newer = { version: 1, ...draft, prompt: 'Replacement arrival', owner: 'A', approved: true, at: Date.now() + 1 };
    await store.set(SIGNUP_DRAFT_SLOT, JSON.stringify(newer));
    await retireSignupDraft('A', current);
    expect(JSON.parse((await store.get(SIGNUP_DRAFT_SLOT))!)).toEqual(newer);
});
